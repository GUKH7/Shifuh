// Server-side only. Defaults preserve the existing test integration until an explicitly approved cutover.
export function isIfoodOrdersOnly() {
  return process.env.IFOOD_ORDERS_ONLY === "true";
}
export function isIfoodCutoverPaused() {
  return process.env.IFOOD_CUTOVER_PAUSED === "true";
}
export function assertIfoodOrdersAvailable() {
  if (isIfoodCutoverPaused()) throw new Error("Integração iFood temporariamente suspensa para manutenção.");
}
export function assertIfoodModuleAvailable() {
  assertIfoodOrdersAvailable();
  if (isIfoodOrdersOnly()) throw new Error("Módulo iFood não habilitado. Apenas Order e Events estão autorizados.");
}

// Server-only operational policy. Official mode is fail-closed; legacy fixtures are unchanged.
export type IfoodPilotOperation = "receive" | "accept" | "dispatch";
type PilotEnv = Record<string, string | undefined>;

export function pilotScope(env: PilotEnv = process.env) {
  const restaurantId = env.IFOOD_PILOT_RESTAURANT_ID?.trim();
  const merchantId = env.IFOOD_PILOT_MERCHANT_ID?.trim();
  if (!restaurantId || !merchantId) return null;
  return { restaurantId, merchantId };
}

export function pilotAllows(
  operation: IfoodPilotOperation,
  restaurantId: string,
  merchantId: string,
  env: PilotEnv = process.env,
): boolean {
  if (env.IFOOD_CUTOVER_PAUSED === "true") return false;
  if (env.IFOOD_ORDERS_ONLY !== "true") return true;
  const scope = pilotScope(env);
  if (!scope || scope.restaurantId !== restaurantId || scope.merchantId !== merchantId) return false;
  if (env.IFOOD_PILOT_RECEIVE_ENABLED !== "true") return false;
  if (operation === "receive") return true;
  if (operation === "accept") return env.IFOOD_PILOT_ACCEPT_ENABLED === "true";
  if (operation === "dispatch") return env.IFOOD_PILOT_DISPATCH_ENABLED === "true";
  return false;
}
