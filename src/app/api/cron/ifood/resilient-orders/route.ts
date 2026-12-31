import { isIfoodCutoverPaused, isIfoodOrdersOnly, pilotAllows, pilotScope } from "@/lib/ifood/capabilities";
import { assertIfoodMerchantBinding } from "@/lib/ifood/merchant-isolation";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { syncIfoodOrdersWithResilience } from "@/lib/ifood/order-sync-resilience";
import { IfoodApiError, readyToPickupIfoodOrder, dispatchIfoodOrder, getIfoodOrderDetails } from "@/lib/ifood/orders";
import { randomUUID } from "node:crypto";
import { authorizeIfoodScheduler } from "@/lib/ifood/scheduler-auth";
import { claimPilotPolling, finishPilotPolling, advancePilotCommands, retryDelay } from "@/lib/ifood/pilot-persistence";
import { createIfoodCronBudget } from "@/lib/ifood/cron-budget";
import { withIfoodSqlSignal } from "@/lib/ifood/sql-abort";
import {
  summarizeIfoodCronResults,
  type IfoodCronResult,
} from "@/lib/ifood/cron-result";

export const runtime = "nodejs";
export const maxDuration = 60;

const CONCURRENCY = 2;

function isAuthorized(request: Request) {
  return authorizeIfoodScheduler(request.headers.get("authorization"), {
    official: isIfoodOrdersOnly(),
    officialSecret: process.env.IFOOD_PILOT_CRON_SECRET,
    legacySecret: process.env.CRON_SECRET,
    production: process.env.NODE_ENV === "production",
  });
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  if (isIfoodCutoverPaused()) return NextResponse.json({ paused: true }, { status: 503 });
  const official = isIfoodOrdersOnly();
  const scope = official ? pilotScope() : null;
  if (official && (!scope || !pilotAllows("receive", scope.restaurantId, scope.merchantId))) {
    return NextResponse.json({ paused: true }, { status: 503 });
  }
  const startedAt = Date.now();
  const budget = createIfoodCronBudget();
  try {
  const admin = createAdminClient() as any;
  const integrationsQuery = admin
    .from("ifood_integrations")
    .select("restaurant_id, merchant_id, order_sync_enabled")
    .eq("order_sync_enabled", true)
    .not("merchant_id", "is", null);
  const scopedQuery = scope ? integrationsQuery.eq("restaurant_id", scope.restaurantId).eq("merchant_id", scope.merchantId) : integrationsQuery;
  const { data: integrations, error } = await withIfoodSqlSignal(scopedQuery, budget.signal);

  if (error) {
    return NextResponse.json(
      { error: error.message || "Não foi possível listar as integrações iFood." },
      { status: 500 },
    );
  }

  const queue = (integrations || []).filter(
    (integration: { restaurant_id?: string; merchant_id?: string }) =>
      Boolean(integration.restaurant_id && integration.merchant_id) &&
      (!official || pilotAllows("receive", integration.restaurant_id ?? "", integration.merchant_id ?? "")),
  );
  if (official && queue.length !== 1) {
    return NextResponse.json({ error: "Vínculo oficial habilitado não encontrado." }, { status: 409 });
  }
  const results: Array<IfoodCronResult & Record<string, unknown>> = [];

  for (let index = 0; index < queue.length; index += CONCURRENCY) {
    const batch = queue.slice(index, index + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map(async (integration: { restaurant_id: string; merchant_id: string }) => {
        const integrationStartedAt = Date.now();
        if (!budget.canStart()) {
          return { restaurantId: integration.restaurant_id, ok: false,
            durationMs: 0, error: "Orçamento do cron insuficiente; integração adiada." };
        }
        const token = randomUUID();
        let claimed = false;
        let cooldown = 0;
        let keepLease = false;
        try {
          await assertIfoodMerchantBinding(admin, integration.restaurant_id, integration.merchant_id, "bound", budget.signal);
          if (official) {
            claimed = await claimPilotPolling(admin, { restaurantId: integration.restaurant_id, merchantId: integration.merchant_id }, token);
            if (!claimed) return { restaurantId: integration.restaurant_id, ok: true, skipped: "busy_or_cooldown", retryAfterSeconds: 30 };
          }
          const summary = await syncIfoodOrdersWithResilience({
            restaurantId: integration.restaurant_id,
            merchantId: integration.merchant_id,
            ...(official ? { maxAttempts: 1 } : {}),
            source: "cron",
            signal: budget.signal,
          });
          cooldown = Math.max(summary.upstreamRetryAfterMs || 0, summary.replay?.maxRetryAfterMs || 0);
          if (official && cooldown === 0 && summary.pendingEvents === 0 && (summary.queueHealth?.deadLettered ?? 0) === 0 && pilotAllows("dispatch", integration.restaurant_id, integration.merchant_id)) {
            // Never trust browser-editable order payload alone for fulfillment ownership.
            const verifyDelivery = async (orderId: string, signal: AbortSignal) => {
              const details = await getIfoodOrderDetails(orderId, signal);
              const merchant = details?.merchant as { id?: unknown } | undefined;
              const delivery = details?.delivery as { deliveredBy?: unknown } | undefined;
              if (details?.id !== orderId || merchant?.id !== integration.merchant_id ||
                  details?.orderType !== "DELIVERY" || delivery?.deliveredBy !== "MERCHANT") {
                throw new Error("Entrega própria não confirmada pelo iFood; envio bloqueado.");
              }
              if (!pilotAllows("dispatch", integration.restaurant_id, integration.merchant_id)) throw new Error("Despacho suspenso.");
            };
            await advancePilotCommands(admin, { restaurantId: integration.restaurant_id, merchantId: integration.merchant_id }, {
              ready: async (orderId, signal) => { await verifyDelivery(orderId, signal); return readyToPickupIfoodOrder(orderId, signal); },
              dispatch: async (orderId, signal) => { await verifyDelivery(orderId, signal); return dispatchIfoodOrder(orderId, signal); },
            }, budget.signal, () => budget.remainingMs() > 35_000 && budget.canStart(), randomUUID);
          }
          if (summary.queueHealth?.deadLettered ||
              (summary.queueHealth?.pending ?? 0) > 10) {
            console.warn(JSON.stringify({
              event: "ifood_reconciliation_backlog",
              restaurantId: integration.restaurant_id,
              ...summary.queueHealth,
            }));
          }
          return {
            restaurantId: integration.restaurant_id,
            ok: summary.pendingEvents === 0 && (summary.queueHealth?.deadLettered ?? 0) === 0,
            durationMs: Date.now() - integrationStartedAt,
            retryAfterSeconds: Math.max(
              summary.upstreamRetryAfterMs > 0 ? Math.ceil(summary.upstreamRetryAfterMs / 1_000) : 0,
              summary.replay?.maxRetryAfterMs ? Math.ceil(summary.replay.maxRetryAfterMs / 1_000) : 0,
            ) || null,
            summary,
          };
        } catch (syncError) {
          cooldown = Math.max(cooldown, retryDelay(syncError), 30_000);
          keepLease = true;
          console.error(
            `Falha isolada no cron resiliente da loja ${integration.restaurant_id}:`,
            syncError,
          );
          return {
            restaurantId: integration.restaurant_id,
            ok: false,
            durationMs: Date.now() - integrationStartedAt,
            error:
              syncError instanceof Error
                ? syncError.message
                : "Falha ao sincronizar a fila de pedidos.",
            retryAfterSeconds:
              syncError instanceof IfoodApiError && syncError.retryAfterMs !== null
                ? Math.ceil(syncError.retryAfterMs / 1_000)
                : null,
          };
        } finally {
          if (claimed) {
            // Finish outside the aborted provider signal; token fences stale workers.
            // On ambiguous DB response the reservation is not explicitly reclaimed.
            await finishPilotPolling(admin, { restaurantId: integration.restaurant_id, merchantId: integration.merchant_id }, token, cooldown, keepLease || budget.signal.aborted);
          }
        }
      }),
    );
    results.push(...batchResults);
  }

  const { httpStatus, ...summary } = summarizeIfoodCronResults(results);
  const retryAfterSeconds = Math.max(0, ...results.map((result) =>
    typeof result.retryAfterSeconds === "number" ? result.retryAfterSeconds : 0,
  ));

  return NextResponse.json(
    {
      ...summary,
      integrationsChecked: queue.length,
      durationMs: Date.now() - startedAt,
      results,
    },
    {
      status: httpStatus,
      headers: retryAfterSeconds > 0 ? { "Retry-After": String(retryAfterSeconds) } : {},
    },
  );
  } finally {
    budget.dispose();
  }
}
