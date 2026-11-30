// Official pilot only. Persistent coordination is in the review SQL; no in-memory lock.
type RpcResult = { data: unknown; error: unknown };
type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<RpcResult> };
type Scope = { restaurantId: string; merchantId: string };
type Command = { local_order_id: string; ifood_order_id: string; operation: "ready" | "dispatch" };
type Providers = { ready: (orderId: string, signal: AbortSignal) => Promise<unknown>; dispatch: (orderId: string, signal: AbortSignal) => Promise<unknown> };

async function rpc(client: unknown, name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (client as RpcClient).rpc(name, args);
  if (error) throw new Error("Falha na persistência do piloto iFood: " + name);
  return data;
}
function scoped(scope: Scope) {
  return { p_restaurant: scope.restaurantId, p_merchant: scope.merchantId };
}
export function retryDelay(error: unknown): number {
  const ms = error && typeof error === "object" && "retryAfterMs" in error ? error.retryAfterMs : null;
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.ceil(ms) : 0;
}
export async function claimPilotPolling(client: unknown, scope: Scope, token: string) {
  return await rpc(client,"ifood_pilot_claim_poll",{...scoped(scope),p_token:token}) === true;
}
export async function finishPilotPolling(client: unknown, scope: Scope, token: string, retryMs: number, keepLease = false) {
  if (await rpc(client,"ifood_pilot_finish_poll",{...scoped(scope),p_token:token,p_retry_ms:Math.max(0,Math.ceil(retryMs)),p_keep_lease:keepLease}) !== true) {
    throw new Error("Reserva de polling perdida; execução não confirmada.");
  }
}
export async function requestPilotCommand(client: unknown, scope: Scope, localId: string, orderId: string, dispatch: boolean) {
  return rpc(client,"ifood_pilot_request_command",{...scoped(scope),p_local:localId,p_order:orderId,p_dispatch:dispatch});
}
export async function advancePilotCommands(client: unknown, scope: Scope, provider: Providers, signal: AbortSignal, canStart: () => boolean, tokenFactory: () => string) {
  const work = await rpc(client,"ifood_pilot_work",scoped(scope));
  if (!Array.isArray(work)) throw new Error("Fila de comandos inválida.");
  let submitted = 0;
  for (const cmd of work as Command[]) {
    if (!canStart() || signal.aborted) break;
    if (cmd.operation !== "ready" && cmd.operation !== "dispatch") throw new Error("Comando inválido.");
    const args = {...scoped(scope),p_local:cmd.local_order_id,p_order:cmd.ifood_order_id,p_operation:cmd.operation,p_token:tokenFactory()};
    if (await rpc(client,"ifood_pilot_claim_command",args) !== true) continue;
    // No retries even on timeout, lost RPC response or worker termination.
    let accepted = false;
    try {
      signal.throwIfAborted();
      await provider[cmd.operation](cmd.ifood_order_id,signal);
      accepted = true;
    } catch (error) {
      // Preserve Retry-After even if persisting the uncertain outcome fails.
      try { await rpc(client,"ifood_pilot_finish_command",{...args,p_submitted:false}); } catch { /* reservation remains permanent */ }
      throw error;
    }
    if (await rpc(client,"ifood_pilot_finish_command",{...args,p_submitted:accepted}) !== true) {
      throw new Error("Resposta do comando não reconciliada; não reenviar.");
    }
    submitted++;
  }
  return submitted;
}
