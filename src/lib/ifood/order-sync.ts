import { createAdminClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import { deliverLegacyIfoodAcks } from "@/lib/ifood/legacy-ack-lease";
// PostgREST can abort its HTTP request, but an already committed write is
// still ambiguous and must never be counted without reconciliation.
function withIfoodSqlSignal<T>(
  query: T, signal?: AbortSignal,
): T {
  signal?.throwIfAborted();
  // PostgREST abortSignal mutates the query builder but returns a less specific
  // base type. Preserve T so .single(), .select() and typed data stay intact.
  if (signal) (query as T & { abortSignal(signal: AbortSignal): unknown }).abortSignal(signal);
  return query;
}
import {
  acknowledgeIfoodOrderEvents,
  getIfoodOrderDetails,
  mapIfoodEventCodeToStatus,
  pollIfoodOrderEvents,
  type IfoodOrderEvent,
} from "@/lib/ifood/orders";

type AdminClient = ReturnType<typeof createAdminClient>;

type SyncIfoodOrdersParams = {
  restaurantId: string;
  merchantId: string;
  source: "manual" | "cron";
  signal?: AbortSignal;
  attempt?: number;
};

type LocalOrderStatus = "pending" | "preparing" | "delivering" | "done" | "canceled";

type ExistingIfoodEventState = {
  ifood_event_id: string;
  merchant_id?: string;
  ifood_order_id?: string;
  processed_at: string | null;
  acknowledged_at: string | null;
  processing_lease_until?: string | null;
};

function roundMoney(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function pickAmount(details: Record<string, unknown>, pathCandidates: string[][]) {
  for (const candidate of pathCandidates) {
    let current: unknown = details;
    for (const segment of candidate) {
      if (!current || typeof current !== "object") {
        current = null;
        break;
      }
      current = (current as Record<string, unknown>)[segment];
    }
    const value = roundMoney(current);
    if (value > 0) return value;
  }
  return 0;
}

function pickText(details: Record<string, unknown>, pathCandidates: string[][]) {
  for (const candidate of pathCandidates) {
    let current: unknown = details;
    for (const segment of candidate) {
      if (!current || typeof current !== "object") {
        current = null;
        break;
      }
      current = (current as Record<string, unknown>)[segment];
    }

    if (typeof current === "string" && current.trim()) return current.trim();
  }

  return null;
}

function getOrderCustomer(details: Record<string, unknown>) {
  const customer =
    (details.customer as Record<string, unknown> | undefined) ||
    (details.orderer as Record<string, unknown> | undefined) ||
    {};
  const phone =
    customer.phone && typeof customer.phone === "object"
      ? (customer.phone as Record<string, unknown>)
      : null;

  const name =
    String(customer.name || customer.fullName || details.customerName || "Cliente iFood").trim();
  const phoneNumber = String(
    phone?.number || customer.phoneNumber || customer.phone || details.customerPhone || "",
  ).trim();

  return {
    name: name || "Cliente iFood",
    phone: phoneNumber || "Não informado",
  };
}

function getOrderAddress(details: Record<string, unknown>) {
  const delivery = (details.delivery as Record<string, unknown> | undefined) || {};
  const address = (delivery.deliveryAddress as Record<string, unknown> | undefined) || {};
  const takeout = (details.takeout as Record<string, unknown> | undefined) || {};
  const indoor = (details.indoor as Record<string, unknown> | undefined) || {};
  const coordinates = (address.coordinates as Record<string, unknown> | undefined) || {};

  return {
    cep: String(address.postalCode || ""),
    street: String(address.streetName || address.street || ""),
    number: String(address.streetNumber || address.number || ""),
    neighborhood: String(address.neighborhood || ""),
    city: String(address.city || ""),
    state: String(address.state || ""),
    complement: String(address.complement || address.reference || ""),
    reference: String(address.reference || ""),
    latitude: Number(coordinates.latitude || 0) || null,
    longitude: Number(coordinates.longitude || 0) || null,
    orderType: String(details.orderType || delivery.mode || ""),
    takeoutMode: String(takeout.mode || indoor.mode || ""),
    indoorTable: String(indoor.table || ""),
    indoorObservations: String(indoor.observations || ""),
  };
}

function buildItemAddons(item: Record<string, unknown>) {
  const options = Array.isArray(item.options) ? item.options : [];
  const customizations = options.flatMap((option) => {
    const entry = option as Record<string, unknown>;
    return Array.isArray(entry.customization) ? entry.customization : [];
  });
  const garnishes = Array.isArray(item.garnishItems) ? item.garnishItems : [];
  const additions = [...options, ...customizations, ...garnishes];

  return additions
    .map((option) => {
      const entry = option as Record<string, unknown>;
      const name = String(entry.name || entry.description || "").trim();
      const quantity = Number(entry.quantity || 1) || 1;
      const priceValue =
        entry.price && typeof entry.price === "object"
          ? (entry.price as Record<string, unknown>).value
          : entry.price;
      const price = roundMoney(entry.unitPrice || priceValue || entry.price || 0);

      if (!name) return null;

      return {
        groupId: String(entry.id || entry.groupId || `ifood-${name}`),
        title: name,
        quantity,
        price,
      };
    })
    .filter(Boolean);
}

function buildOrderItems(details: Record<string, unknown>) {
  const items = Array.isArray(details.items) ? details.items : [];

  return items.map((rawItem) => {
    const item = rawItem as Record<string, unknown>;
    const quantity = Number(item.quantity || 1) || 1;
    const unitPrice = roundMoney(
      item.unitPrice ||
        (item.price as Record<string, unknown> | undefined)?.value ||
        item.totalPrice ||
        item.total ||
        0,
    );

    return {
      product_name: String(item.name || item.description || "Item iFood"),
      quantity,
      price: unitPrice,
      observation: String(item.observations || item.observation || item.notes || "").trim() || null,
      addons: buildItemAddons(item),
    };
  });
}

function buildPaymentSummary(details: Record<string, unknown>) {
  const payments = (details.payments as Record<string, unknown> | undefined) || {};
  const methods = Array.isArray(payments.methods)
    ? (payments.methods as Record<string, unknown>[])
    : [];
  const firstMethod = methods[0] || {};
  const cash = (firstMethod.cash as Record<string, unknown> | undefined) || {};
  const card = (firstMethod.card as Record<string, unknown> | undefined) || {};

  return {
    prepaid: roundMoney(payments.prepaid || 0),
    pending: roundMoney(payments.pending || 0),
    methods,
    firstMethod: String(firstMethod.method || firstMethod.type || "ifood").toLowerCase(),
    methodType: String(firstMethod.type || ""),
    methodName: String(firstMethod.method || ""),
    cardBrand: String(card.brand || ""),
    changeFor: cash.changeFor ? roundMoney(cash.changeFor) : null,
  };
}

function buildBenefitsSummary(details: Record<string, unknown>) {
  const benefits = (details.benefits as Record<string, unknown> | undefined) || {};
  const items = Array.isArray(benefits.items) ? benefits.items : [];

  return {
    items,
    totalValue: roundMoney((details.total as Record<string, unknown> | undefined)?.benefits || 0),
  };
}

function buildScheduleSummary(details: Record<string, unknown>) {
  const schedule = (details.schedule as Record<string, unknown> | undefined) || {};
  return {
    deliveryDateTimeStart: schedule.deliveryDateTimeStart || null,
    deliveryDateTimeEnd: schedule.deliveryDateTimeEnd || null,
  };
}

function buildIfoodOrderMetadata(details: Record<string, unknown>) {
  const payment = buildPaymentSummary(details);
  const benefits = buildBenefitsSummary(details);
  const schedule = buildScheduleSummary(details);

  return {
    orderId: String(details.id || ""),
    displayId: String(details.displayId || ""),
    orderType: String(details.orderType || ""),
    orderTiming: String(details.orderTiming || ""),
    salesChannel: String(details.salesChannel || ""),
    preparationStartDateTime:
      pickText(details, [["preparationStartDateTime"], ["preparation", "startDateTime"]]) || null,
    schedule,
    payment,
    benefits,
    customerDocument: pickText(details, [["customer", "documentNumber"], ["customer", "document"]]),
    observations:
      pickText(details, [["observations"], ["delivery", "observations"], ["takeout", "observations"]]) ||
      null,
  };
}

function buildEventMetadata(event: IfoodOrderEvent) {
  return {
    id: event.id,
    code: event.code,
    fullCode: event.fullCode || event.code,
    group: String((event.metadata as Record<string, unknown> | undefined)?.group || "ORDER_STATUS"),
    createdAt: event.createdAt || null,
    metadata: event.metadata || null,
  };
}

function buildCancellationMetadata(event: IfoodOrderEvent) {
  const code = String(event.code || "").toUpperCase();
  const fullCode = String(event.fullCode || "").toUpperCase();
  const metadata = (event.metadata as Record<string, unknown> | undefined) || {};
  const isRequested = code === "CAR" || fullCode === "CANCELLATION_REQUESTED";
  const isFailed = code === "CARF" || fullCode === "CANCELLATION_REQUEST_FAILED";
  const isConsumerRequested = code === "CCR" || fullCode === "CONSUMER_CANCELLATION_REQUESTED";
  const isConsumerAccepted = code === "CCA" || fullCode === "CONSUMER_CANCELLATION_ACCEPTED";
  const isConsumerDenied = code === "CCD" || fullCode === "CONSUMER_CANCELLATION_DENIED";
  const isCanceled = code === "CAN" || fullCode === "CANCELLED";

  if (!isRequested && !isFailed && !isConsumerRequested && !isConsumerAccepted && !isConsumerDenied && !isCanceled) {
    return null;
  }

  const reason =
    metadata.reasonDescription ||
    metadata.reason ||
    metadata.details ||
    metadata.attemptedReason ||
    null;

  return {
    status: isCanceled
      ? "approved"
      : isFailed || isConsumerDenied
        ? "failed"
        : isRequested || isConsumerRequested
          ? "requested"
          : "accepted",
    reason: reason ? String(reason) : null,
    eventCode: event.code,
    eventFullCode: event.fullCode || event.code,
    eventCreatedAt: event.createdAt || null,
    metadata,
  };
}


export async function upsertLocalOrderFromIfood(
  admin: AdminClient,
  restaurantId: string,
  event: IfoodOrderEvent,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const details = await getIfoodOrderDetails(event.orderId, signal);
  signal?.throwIfAborted();
  if (!details) {
    throw new Error(`Não foi possível obter os detalhes do pedido ${event.orderId} no iFood.`);
  }

  const detailsMerchant = details.merchant as { id?: unknown } | undefined;
  const ordersOnly = process.env.IFOOD_ORDERS_ONLY === "true";
  if (ordersOnly && (typeof detailsMerchant?.id !== "string" || typeof details.id !== "string")) {
    throw new Error("Detalhes do pedido sem identidade oficial verificável.");
  }
  if (typeof detailsMerchant?.id === "string" &&
      detailsMerchant.id.trim().toLowerCase() !== event.merchantId.trim().toLowerCase()) {
    throw new Error("Detalhes do pedido iFood pertencem a outro merchant.");
  }
  if (typeof details.id === "string" && details.id !== event.orderId) {
    throw new Error("Detalhes do pedido iFood não correspondem ao evento.");
  }

  const customer = getOrderCustomer(details);
  const address = getOrderAddress(details);
  const items = buildOrderItems(details);
  const metadata = buildIfoodOrderMetadata(details);
  const subtotal = pickAmount(details, [
    ["total", "subTotal"],
    ["total", "subTotalAmount"],
    ["totals", "subTotal"],
    ["totals", "itemsPrice"],
  ]);
  const deliveryFee = pickAmount(details, [
    ["total", "deliveryFee"],
    ["total", "deliveryCost"],
    ["totals", "deliveryFee"],
  ]);
  const total = pickAmount(details, [
    ["total", "orderAmount"],
    ["total", "total"],
    ["totals", "total"],
  ]);
  const discount =
    pickAmount(details, [
      ["total", "benefits"],
      ["total", "discount"],
      ["totals", "benefits"],
      ["totals", "discount"],
    ]) || Math.max(0, roundMoney(subtotal + deliveryFee - total));
  const paymentMethod = String(
    ((details.payments as Record<string, unknown> | undefined)?.methods as
      | Record<string, unknown>[]
      | undefined)?.[0]?.["method"] ||
      ((details.payments as Record<string, unknown> | undefined)?.methods as
        | Record<string, unknown>[]
        | undefined)?.[0]?.["type"] ||
      "ifood",
  ).toLowerCase();
  const displayNumberText = String(details.displayId || "").trim();
  const mappedStatus =
    mapIfoodEventCodeToStatus(event.code) ||
    (event.fullCode ? mapIfoodEventCodeToStatus(event.fullCode) : null);
  const lastIfoodEvent = buildEventMetadata(event);
  const cancellation = buildCancellationMetadata(event);
  const existingOrderQuery = await withIfoodSqlSignal(admin
    .from("orders")
    .select("id, display_number, status, external_source, external_payload, cancellation_reason")
    .eq("restaurant_id", restaurantId)
    .eq("external_order_id", event.orderId)
    .maybeSingle(), signal);

  if (existingOrderQuery.error) throw new Error("Falha ao localizar pedido iFood existente.");
  if (ordersOnly && existingOrderQuery.data) {
    const saved = existingOrderQuery.data;
    const payload = saved.external_payload as Record<string, unknown> | null;
    const savedMerchant = (payload?.merchant as { id?: unknown } | undefined)?.id;
    if (saved.external_source !== "ifood" || typeof savedMerchant !== "string" ||
        savedMerchant.trim().toLowerCase() !== event.merchantId.trim().toLowerCase()) {
      throw new Error("Pedido histórico pertence a outra integração; atualização bloqueada.");
    }
  }
  let localOrderId = existingOrderQuery.data?.id || null;
  const existingStatus = (existingOrderQuery.data?.status as LocalOrderStatus | null) || null;
  const nextStatus: LocalOrderStatus = mappedStatus || existingStatus || "pending";
  // PostgreSQL preserves terminal states when older iFood events arrive.
  // Keep cancellation metadata consistent with that persisted status too:
  // a late DONE must not erase a cancellation, and a late CAN must not
  // mark an already DONE order as canceled in its auxiliary fields.
  const previousCancellationReason = existingOrderQuery.data?.cancellation_reason || null;
  const cancellationReason = existingStatus === "done"
    ? null
    : existingStatus === "canceled"
      ? (nextStatus === "canceled" && cancellation?.reason)
        || previousCancellationReason || "Cancelado pelo iFood"
      : nextStatus === "canceled"
        ? cancellation?.reason || "Cancelado pelo iFood"
        : null;
  const existingPayload =
    existingOrderQuery.data?.external_payload && typeof existingOrderQuery.data.external_payload === "object"
      ? (existingOrderQuery.data.external_payload as Record<string, unknown>)
      : {};
  const existingGestorDelivery =
    existingPayload.gestorDelivery && typeof existingPayload.gestorDelivery === "object"
      ? (existingPayload.gestorDelivery as Record<string, unknown>)
      : {};
  const gestorDelivery = {
    ...existingGestorDelivery,
    ...metadata,
    lastIfoodEvent,
    ...(cancellation ? { cancellation } : {}),
  };

  if (!localOrderId) {
    const { data: createdOrderData, error: createOrderError } = await withIfoodSqlSignal(admin.rpc(
      "create_order_transaction",
      {
        p_restaurant_id: restaurantId,
        p_customer_name: customer.name,
        p_customer_phone: customer.phone,
        p_address: address,
        p_items: items.map((item) => ({
          product_name: item.product_name,
          quantity: item.quantity,
          price: item.price,
          observation: item.observation,
          addons: item.addons,
        })),
        p_subtotal: subtotal,
        p_delivery_fee: deliveryFee,
        p_discount: discount,
        p_total: total || subtotal + deliveryFee - discount,
        p_payment_method: paymentMethod,
        p_change_for: metadata.payment.changeFor ? String(metadata.payment.changeFor) : null,
        p_coupon_code: null,
        p_user_id: null,
        p_status: nextStatus,
        p_external_source: "ifood",
        p_external_order_id: event.orderId,
        p_external_display_id: displayNumberText || null,
        p_is_test: Boolean(details.isTest),
        p_external_payload: {
          ...(details as Json as Record<string, unknown>),
          gestorDelivery,
        } as Json,
        p_save_customer: true,
      },
    ), signal);
    const createdOrder = Array.isArray(createdOrderData) ? createdOrderData[0] : createdOrderData;

    if (createOrderError || !createdOrder?.order_id) {
      throw new Error(createOrderError?.message || "Não foi possível criar o pedido iFood.");
    }

    localOrderId = createdOrder.order_id;
    if (ordersOnly) {
      const persisted = await withIfoodSqlSignal(admin.from("orders")
        .select("external_source, external_payload").eq("id", localOrderId)
        .eq("restaurant_id", restaurantId).single(), signal);
      const payload = persisted.data?.external_payload as Record<string, unknown> | null | undefined;
      const merchant = (payload?.merchant as { id?: unknown } | undefined)?.id;
      if (persisted.error || persisted.data?.external_source !== "ifood" ||
          typeof merchant !== "string" || merchant.trim().toLowerCase() !== event.merchantId.trim().toLowerCase()) {
        throw new Error("Identidade do pedido persistido não corresponde ao merchant oficial.");
      }
    }
    if (nextStatus === "canceled") {
      // The shared order-creation RPC has no cancellation_reason argument.
      // Persist it explicitly for orders whose first iFood event is CAN.
      // If this write fails the event is not completed/ACKed, and retry
      // reuses the existing order via external_order_id.
      const { error: cancellationError } = await withIfoodSqlSignal(admin
        .from("orders")
        .update({ cancellation_reason: cancellationReason })
        .eq("id", localOrderId), signal);
      if (cancellationError) {
        throw new Error("Pedido salvo, mas o motivo do cancelamento não pôde ser persistido.");
      }
    }
  } else {
    const { error: updateOrderError } = await withIfoodSqlSignal(admin
      .from("orders")
      .update({
        customer_name: customer.name,
        customer_phone: customer.phone,
        subtotal,
        delivery_fee: deliveryFee,
        discount,
        total: total || subtotal + deliveryFee - discount,
        status: nextStatus,
        payment_method: paymentMethod,
        change_for: metadata.payment.changeFor ? String(metadata.payment.changeFor) : null,
        address,
        external_source: "ifood",
        external_order_id: event.orderId,
        external_display_id: displayNumberText || null,
        is_test: Boolean(details.isTest),
        cancellation_reason: cancellationReason,
        external_payload: {
          ...existingPayload,
          ...(details as Json as Record<string, unknown>),
          gestorDelivery,
        } as Json,
      })
      .eq("id", localOrderId), signal);

    if (updateOrderError) {
      throw new Error(updateOrderError.message || "Não foi possível atualizar o pedido iFood.");
    }
  }

  return {
    localOrderId,
    displayId: displayNumberText || null,
    status: nextStatus,
    total: total || subtotal + deliveryFee - discount,
  };
}

export async function syncIfoodOrdersForRestaurant({
  restaurantId,
  merchantId,
  source,
  signal,
  attempt = 1,
}: SyncIfoodOrdersParams) {
  signal?.throwIfAborted();
  const admin = createAdminClient();
  const startedAt = Date.now();
  let syncRunId: string | undefined;

  // Routine polling must not grow the technical audit table or make order
  // delivery depend on that table. Operational event/ACK writes remain strict.
  async function writeSyncLog(
    fields: Omit<import("@/lib/supabase/database.types").Database["public"]["Tables"]["ifood_sync_runs"]["Insert"], "restaurant_id" | "sync_type">,
  ) {
    if (signal?.aborted) return;
    try {
      const query = syncRunId
        ? admin.from("ifood_sync_runs").update(fields).eq("id", syncRunId).eq("restaurant_id", restaurantId)
        : admin.from("ifood_sync_runs").insert({
            restaurant_id: restaurantId, sync_type: "orders_polling", ...fields,
          });
      const { error } = await withIfoodSqlSignal(query, signal);
      if (error) console.warn("Falha ao registrar diagnóstico de sincronização iFood.");
    } catch {
      console.warn("Falha ao registrar diagnóstico de sincronização iFood.");
    }
  }

  try {
    const polledEvents = await pollIfoodOrderEvents(merchantId, signal);
    signal?.throwIfAborted();
    if (polledEvents.length > 0) {
      // Keep an in-flight diagnostic only for nonempty batches.
      try {
        const { data, error } = await withIfoodSqlSignal(admin
          .from("ifood_sync_runs")
          .insert({
            restaurant_id: restaurantId,
            sync_type: "orders_polling",
            status: "running",
            attempts: attempt,
            payload: { merchantId, source },
          })
          .select("id")
          .single(), signal);
        if (!error && data) syncRunId = data.id;
        else console.warn("Falha ao iniciar diagnóstico de sincronização iFood.");
      } catch {
        console.warn("Falha ao iniciar diagnóstico de sincronização iFood.");
      }
      signal?.throwIfAborted();
    }
    if (polledEvents.some(event =>
      typeof event.merchantId !== "string" ||
      event.merchantId.trim().toLowerCase() !== merchantId.trim().toLowerCase()
    )) {
      throw new Error("Polling iFood retornou evento de merchant divergente; lote não processado nem reconhecido.");
    }
    const sortedEvents = [...polledEvents].sort((a, b) =>
      String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
    );

    const eventIds = Array.from(new Set(sortedEvents.map((event) => event.id)));
    // This is split into literal selects because the Supabase typed parser
    // cannot infer dynamic field lists. Keep pre-migration polling compatible.
    let existingEvents: ExistingIfoodEventState[] = [];
    if (eventIds.length > 0) {
      if (process.env.IFOOD_PERSISTED_REPLAY_ENABLED === "true") {
        const { data, error } = await withIfoodSqlSignal(admin
          .from("ifood_order_events")
          .select("ifood_event_id, merchant_id, ifood_order_id, processed_at, acknowledged_at, processing_lease_until")
          .eq("restaurant_id", restaurantId)
          .in("ifood_event_id", eventIds), signal);
        if (error) throw new Error("Falha ao consultar reservas iFood.");
        existingEvents = data || [];
      } else {
        const { data, error } = await withIfoodSqlSignal(admin
          .from("ifood_order_events")
          .select("ifood_event_id, merchant_id, ifood_order_id, processed_at, acknowledged_at")
          .eq("restaurant_id", restaurantId)
          .in("ifood_event_id", eventIds), signal);
        if (error) throw new Error("Falha ao consultar eventos iFood.");
        existingEvents = data || [];
      }
    }

    if (existingEvents.some(row =>
      (typeof row.merchant_id === "string" && row.merchant_id.toLowerCase() !== merchantId.toLowerCase()) ||
      (process.env.IFOOD_ORDERS_ONLY === "true" && typeof row.merchant_id !== "string") ||
      (typeof row.ifood_order_id === "string" &&
        sortedEvents.some(event => event.id === row.ifood_event_id && event.orderId !== row.ifood_order_id))
    )) {
      throw new Error("ID de evento já reservado a outro merchant ou pedido; lote bloqueado.");
    }
    const existingEventById = new Map(
      (existingEvents || []).map((event) => [event.ifood_event_id, event]),
    );
    const newEvents = sortedEvents.filter((event) => !existingEventById.has(event.id));

    const eventsToInsert = newEvents.map((event) => ({
      restaurant_id: restaurantId,
      ifood_event_id: event.id,
      ifood_order_id: event.orderId,
      merchant_id: event.merchantId,
      event_code: event.code,
      event_full_code: event.fullCode || null,
      event_group: String((event.metadata as Record<string, unknown> | undefined)?.group || "ORDER_STATUS"),
      event_created_at: event.createdAt || null,
      raw_payload: event as unknown as Json,
    }));

    if (eventsToInsert.length > 0) {
      const { error: insertEventsError } = await withIfoodSqlSignal(admin.from("ifood_order_events").insert(eventsToInsert), signal);
      if (insertEventsError) {
        throw new Error(insertEventsError.message || "Não foi possível armazenar os eventos do iFood.");
      }
    }

    let processedCount = 0;
    let failedCount = 0;
    let upstreamRetryAfterMs = 0;
    const failedEventIds: string[] = [];
    const touchedOrders: string[] = [];
    const processedEventIds = new Set<string>();
    const alreadyProcessedEventIds = new Set(
      sortedEvents
        .filter((event) => existingEventById.get(event.id)?.processed_at &&
          !existingEventById.get(event.id)?.acknowledged_at)
        .map((event) => event.id),
    );
    const eventsToProcess = sortedEvents.filter((event) => {
      const existingEvent = existingEventById.get(event.id);
      // A separate serverless instance may have leased this stored event.
      // Do not race its in-flight replay through the regular polling loop.
      const leased = process.env.IFOOD_PERSISTED_REPLAY_ENABLED === "true" &&
        existingEvent?.processing_lease_until &&
        Date.parse(existingEvent.processing_lease_until) > Date.now();
      return !leased && (!existingEvent || !existingEvent.processed_at);
    });

    for (const event of eventsToProcess) {
      signal?.throwIfAborted();
      try {
        const result = await upsertLocalOrderFromIfood(admin, restaurantId, event, signal);
        const { error: processedUpdateError } = await withIfoodSqlSignal(admin
          .from("ifood_order_events")
          .update({
            local_order_id: result.localOrderId,
            processed_at: new Date().toISOString(),
          })
          .eq("restaurant_id", restaurantId)
          .eq("merchant_id", merchantId)
          .eq("ifood_event_id", event.id), signal);
        if (processedUpdateError) {
          throw new Error("Pedido salvo, mas evento não pôde ser marcado como processado.");
        }
        processedCount += 1;
        touchedOrders.push(event.orderId);
        processedEventIds.add(event.id);
      } catch (eventError) {
        if (signal?.aborted) throw eventError;
        failedCount += 1;
        // Upstream outages are not processing attempts against a stored event.
        // Leave them pending without burning retry_count or dead-letter budget.
        const upstreamStatus =
          eventError && typeof eventError === "object" && "status" in eventError
            ? eventError.status
            : null;
        const transientStatus =
          typeof upstreamStatus === "number" &&
          ([408, 425, 429].includes(upstreamStatus) || upstreamStatus >= 500);
        const transientNetwork =
          eventError instanceof Error &&
          /timeout|timed out|network|fetch failed|abort/i.test(eventError.message);
        if (transientStatus || transientNetwork) {
          const cooldown = eventError && typeof eventError === "object" && "retryAfterMs" in eventError
            ? eventError.retryAfterMs : null;
          if (typeof cooldown === "number" && Number.isFinite(cooldown) && cooldown > 0) {
            upstreamRetryAfterMs = Math.max(upstreamRetryAfterMs, cooldown);
            // Official mode stops all further provider calls in this run on a cooldown.
            // Polled events were durably stored before processing; no ACK of unprocessed events.
            if (process.env.IFOOD_ORDERS_ONLY === "true") throw eventError;
          }
        } else {
          failedEventIds.push(event.id);
        }
        console.error(`Erro ao processar evento ${event.id} do iFood:`, eventError);
      }
    }

    const ackEventIds = Array.from(
      new Set([...processedEventIds, ...alreadyProcessedEventIds]),
    );
    let acknowledgedCount = 0;

    // With persisted replay enabled, only the resilient ACK lease recovery
    // may call iFood. Direct polling ACKs would bypass distributed leases
    // and allow independent workers to send duplicate acknowledgements.
    if (ackEventIds.length > 0 && process.env.IFOOD_PERSISTED_REPLAY_ENABLED !== "true") {
      acknowledgedCount = await deliverLegacyIfoodAcks(
        admin, restaurantId, merchantId, ackEventIds, acknowledgeIfoodOrderEvents, signal,
      );
    }

    await withIfoodSqlSignal(admin
      .from("ifood_integrations")
      .update({
        last_order_sync_at: new Date().toISOString(),
      })
      .eq("restaurant_id", restaurantId)
      .eq("merchant_id", merchantId), signal);

    const summary =
      sortedEvents.length > 0
        ? `${processedCount} evento(s) processado(s), ${alreadyProcessedEventIds.size} duplicado(s) ja processado(s), ${failedCount} falha(s) pendente(s) e ${acknowledgedCount} ACK enviado(s).`
        : "Nenhum evento novo encontrado no polling do iFood.";

    if (sortedEvents.length > 0) await writeSyncLog({
        status: failedCount > 0 ? "partial_success" : "success",
        attempts: attempt,
        duration_ms: Date.now() - startedAt,
        events_received: sortedEvents.length,
        events_processed: processedCount,
        events_acknowledged: acknowledgedCount,
        summary,
        payload: {
          merchantId,
          source,
          touchedOrders,
          duplicateEvents: sortedEvents.length - newEvents.length,
          pendingEvents: failedCount,
          ackEventIds,
        },
      });

    return {
      eventsReceived: sortedEvents.length,
      eventsProcessed: processedCount,
      eventsAcknowledged: acknowledgedCount,
      duplicateEvents: sortedEvents.length - newEvents.length,
      pendingEvents: failedCount,
      failedEventIds,
      upstreamRetryAfterMs,
      touchedOrders: Array.from(new Set(touchedOrders)),
    };
  } catch (error) {
    if (process.env.IFOOD_ORDERS_ONLY === "true" && signal?.aborted) throw error;
    await writeSyncLog({
        status: "error",
        attempts: attempt,
        duration_ms: Date.now() - startedAt,
        summary: error instanceof Error ? error.message : "Falha ao sincronizar pedidos do iFood.",
        payload: {
          merchantId,
          source,
        },
      });

    throw error;
  }
}
