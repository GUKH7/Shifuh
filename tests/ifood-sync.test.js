const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const fs = require("node:fs");

const routePath = path.join(__dirname, "..", "src", "lib", "ifood", "order-sync.ts");

function compileTs(filePath) {
  const source = fs.readFileSync(filePath, "utf8");

  return ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

class QueryBuilder {
  constructor(table, state) {
    this.table = table;
    this.state = state;
    this.operation = null;
    this.payload = null;
    this.filters = {};
  }

  select() {
    this.operation = this.operation || "select";
    return this;
  }

  insert(payload) {
    this.operation = "insert";
    this.payload = payload;
    return this;
  }

  update(payload) {
    this.operation = "update";
    this.payload = payload;
    return this;
  }

  eq(field, value) { this.filters[field] = value; return this; }
  not() { return this; }
  or() { return this; }
  gt() { return this; }

  in(field, ids) {
    if (field === "ifood_event_id") this.eventIds = ids;
    return this;
  }

  is() { return this; }
  abortSignal(signal) {
    this.signal = signal;
    return this;
  }

  maybeSingle() {
    return Promise.resolve({ data: null, error: null });
  }

  single() {
    if (this.table === "ifood_sync_runs") {
      this.state.syncRunInserts?.push(this.payload);
      if (this.state.failLogStart) return Promise.resolve({ data: null, error: { message: "log unavailable" } });
      return Promise.resolve({ data: { id: "sync-run-1" }, error: null });
    }

    return Promise.resolve({ data: null, error: null });
  }

  then(resolve, reject) {
    return this.resolve().then(resolve, reject);
  }

  resolve() {
    if (this.table === "ifood_order_events" && this.operation === "select") {
      return Promise.resolve({ data: this.state.existingEvents, error: null });
    }

    if (this.table === "ifood_order_events" && this.operation === "insert") {
      this.state.insertedEvents.push(...this.payload);
    }

    if (this.table === "ifood_order_events" && this.operation === "update") {
      this.state.eventUpdates.push(this.payload);
      if (this.state.failProcessedUpdate && this.payload?.processed_at) {
        return Promise.resolve({ data: null, error: { message: "database error" } });
      }
      const all = [...this.state.existingEvents, ...this.state.insertedEvents];
      if (this.payload?.processed_at) {
        for (const row of all.filter(x => x.ifood_event_id === this.filters.ifood_event_id))
          row.processed_at = this.payload.processed_at;
      }
      if (this.payload?.processing_lease_token) {
        const rows = all.filter(x => this.eventIds?.includes(x.ifood_event_id) &&
          x.processed_at && !x.acknowledged_at &&
          (!x.processing_lease_until || Date.parse(x.processing_lease_until) <= Date.now()));
        rows.forEach(x => Object.assign(x, this.payload));
        return Promise.resolve({ data: rows.map(x => ({
          ifood_event_id:x.ifood_event_id, processing_lease_token:x.processing_lease_token
        })), error:null });
      }
      if (this.payload?.acknowledged_at) {
        const selected = all.filter(x => this.eventIds?.includes(x.ifood_event_id) &&
          !x.acknowledged_at && x.processing_lease_token === this.filters.processing_lease_token);
        const rows = this.state.zeroAckRows ? [] :
          this.state.partialAckRows ? selected.slice(0, 1) : selected;
        if (!this.state.failAckUpdate) rows.forEach(x => Object.assign(x, this.payload));
        return Promise.resolve({ data: this.state.failAckUpdate ? null :
          rows.map(x => ({ ifood_event_id:x.ifood_event_id })),
          error:this.state.failAckUpdate ? {message:"lost database response"} : null });
      }
    }

    if (this.table === "orders" && this.operation === "insert") {
      this.state.insertedOrders.push(this.payload);
    }

    if (this.table === "order_items" && this.operation === "insert") {
      this.state.insertedItems.push(...this.payload);
    }

    if (this.table === "ifood_sync_runs" && this.operation === "insert") {
      this.state.syncRunInserts?.push(this.payload);
    }
    if (this.table === "ifood_integrations" && this.operation === "update") {
      this.state.heartbeatUpdates?.push({ payload: this.payload, filters: this.filters });
    }
    if (this.table === "ifood_sync_runs" && this.operation === "update") {
      this.state.syncRunUpdates.push(this.payload);
    }

    return Promise.resolve({ data: null, error: null });
  }
}

function createAdminMock(state) {
  return {
    from: (table) => new QueryBuilder(table, state),
    rpc: async (name, args) => {
      assert.equal(name, "create_order_transaction");
      const orderId = `local-${state.insertedOrders.length + 1}`;
      state.insertedOrders.push({
        id: orderId,
        restaurant_id: args.p_restaurant_id,
        customer_name: args.p_customer_name,
        customer_phone: args.p_customer_phone,
        subtotal: args.p_subtotal,
        delivery_fee: args.p_delivery_fee,
        discount: args.p_discount,
        total: args.p_total,
        status: args.p_status,
        payment_method: args.p_payment_method,
        change_for: args.p_change_for,
        address: args.p_address,
        display_number: state.insertedOrders.length + 1,
        external_source: args.p_external_source,
        external_order_id: args.p_external_order_id,
        external_display_id: args.p_external_display_id,
        is_test: args.p_is_test,
        external_payload: args.p_external_payload,
      });
      state.insertedItems.push(
        ...args.p_items.map((item) => ({
          order_id: orderId,
          ...item,
        })),
      );

      return { data: [{ order_id: orderId, display_number: state.insertedOrders.length }], error: null };
    },
  };
}

function loadOrderSync(state, ifoodMock) {
  const originalLoad = Module._load;
  const compiled = compileTs(routePath);

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "@/lib/supabase/server") {
      return { createAdminClient: () => createAdminMock(state) };
    }

    if (request === "@/lib/ifood/orders") return ifoodMock;
    if (request === "@/lib/ifood/legacy-ack-lease") {
      const file = path.join(__dirname,"..","src","lib","ifood","legacy-ack-lease.ts");
      const child = new Module(file, module.parent);
      child.filename = file;
      child.paths = Module._nodeModulePaths(path.dirname(file));
      child._compile(compileTs(file), file);
      return child.exports;
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const mod = new Module(routePath, module.parent);
    mod.filename = routePath;
    mod.paths = Module._nodeModulePaths(path.dirname(routePath));
    mod._compile(compiled, routePath);
    return mod.exports;
  } finally {
    Module._load = originalLoad;
  }
}

function createIfoodDetails(orderId) {
  return {
    id: orderId,
    displayId: "1234",
    orderType: "DELIVERY",
    orderTiming: "IMMEDIATE",
    customer: {
      name: "Cliente iFood",
      phone: { number: "11999999999" },
      documentNumber: "12345678900",
    },
    delivery: {
      deliveryAddress: {
        streetName: "Rua Teste",
        streetNumber: "10",
        neighborhood: "Centro",
        city: "Sao Paulo",
        state: "SP",
        postalCode: "01001000",
      },
    },
    items: [{ name: "Produto iFood", quantity: 1, unitPrice: 20 }],
    total: { subTotal: 20, deliveryFee: 5, orderAmount: 25, benefits: 0 },
    payments: { methods: [{ method: "CREDIT", type: "ONLINE" }] },
  };
}

test("envia ACK apenas para eventos iFood processados com sucesso", async () => {
  const originalConsoleError = console.error;
  const state = {
    existingEvents: [],
    insertedEvents: [],
    eventUpdates: [],
    insertedOrders: [],
    insertedItems: [],
    syncRunUpdates: [],
  };
  const acknowledged = [];
  const events = [
    {
      id: "event-ok",
      code: "PLC",
      fullCode: "PLACED",
      orderId: "order-ok",
      merchantId: "merchant-1",
      createdAt: "2026-06-22T10:00:00.000Z",
      metadata: { group: "ORDER_STATUS" },
    },
    {
      id: "event-fail",
      code: "PLC",
      fullCode: "PLACED",
      orderId: "order-fail",
      merchantId: "merchant-1",
      createdAt: "2026-06-22T10:01:00.000Z",
      metadata: { group: "ORDER_STATUS" },
    },
  ];
  const ifoodMock = {
    pollIfoodOrderEvents: async () => events,
    acknowledgeIfoodOrderEvents: async (eventIds) => {
      acknowledged.push(...eventIds);
    },
    getIfoodOrderDetails: async (orderId) => {
      if (orderId === "order-fail") {
        throw new Error("detalhes indisponiveis");
      }

      return createIfoodDetails(orderId);
    },
    mapIfoodEventCodeToStatus: () => "pending",
  };
  const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, ifoodMock);

  console.error = () => {};

  try {
    const result = await syncIfoodOrdersForRestaurant({
      restaurantId: "restaurant-1",
      merchantId: "merchant-1",
      source: "cron",
    });

    assert.deepEqual(acknowledged, ["event-ok"]);
    assert.equal(result.eventsReceived, 2);
    assert.equal(result.eventsProcessed, 1);
    assert.equal(result.eventsAcknowledged, 1);
    assert.equal(result.pendingEvents, 1);
    assert.equal(state.insertedEvents.length, 2);
    assert.equal(state.insertedOrders.length, 1);
    assert.equal(state.syncRunUpdates.at(-1).events_acknowledged, 1);
  } finally {
    console.error = originalConsoleError;
  }
});


test("não confirma evento ao iFood quando gravação de processed_at falha", async () => {
  const originalConsoleError = console.error;
  const state = {
    existingEvents: [],
    insertedEvents: [],
    eventUpdates: [],
    insertedOrders: [],
    insertedItems: [],
    syncRunUpdates: [],
    failProcessedUpdate: true,
  };
  const acknowledged = [];
  const ifoodMock = {
    pollIfoodOrderEvents: async () => [{
      id: "event-db-fail", code: "PLC", orderId: "order-db-fail",
      merchantId: "merchant-1", createdAt: "2026-10-24T08:00:00Z",
    }],
    getIfoodOrderDetails: async (id) => createIfoodDetails(id),
    acknowledgeIfoodOrderEvents: async (ids) => acknowledged.push(...ids),
    mapIfoodEventCodeToStatus: () => "pending",
  };
  console.error = () => {};
  try {
    const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, ifoodMock);
    const result = await syncIfoodOrdersForRestaurant({
      restaurantId: "restaurant-1", merchantId: "merchant-1", source: "cron",
    });
    assert.deepEqual(acknowledged, []);
    assert.equal(result.eventsProcessed, 0);
    assert.equal(result.pendingEvents, 1);
    assert.deepEqual(result.failedEventIds, ["event-db-fail"]);
    assert.equal(state.insertedOrders.length, 1, "pedido ainda pode ter sido persistido");
  } finally {
    console.error = originalConsoleError;
  }
});

test("não esgota retries de eventos por indisponibilidade HTTP 504 do iFood", async () => {
  const originalConsoleError = console.error;
  const state = {
    existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [],
  };
  const acknowledged = [];
  const upstreamError = Object.assign(new Error("upstream 504"), { status: 504, retryAfterMs: 120_000 });
  const ifoodMock = {
    pollIfoodOrderEvents: async () => [{
      id: "event-upstream-fail", code: "PLC", orderId: "order-upstream-fail",
      merchantId: "merchant-1", createdAt: "2026-10-24T08:00:00Z",
    }],
    getIfoodOrderDetails: async () => { throw upstreamError; },
    acknowledgeIfoodOrderEvents: async ids => acknowledged.push(...ids),
    mapIfoodEventCodeToStatus: () => "pending",
  };
  console.error = () => {};
  try {
    const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, ifoodMock);
    const result = await syncIfoodOrdersForRestaurant({
      restaurantId: "restaurant-1", merchantId: "merchant-1", source: "cron",
    });
    assert.equal(result.pendingEvents, 1);
    assert.deepEqual(result.failedEventIds, [], "sem tentativas cobradas à fila por 504 externo");
    assert.equal(result.upstreamRetryAfterMs, 120_000);
    assert.deepEqual(acknowledged, []);
  } finally {
    console.error = originalConsoleError;
  }
});

test("legacy ACK: update of zero rows fails closed after an accepted provider response", async () => {
  const state = { existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [], zeroAckRows: true };
  let sends = 0;
  const events = [{ id:"ack-zero", code:"PLC", orderId:"order-zero", merchantId:"merchant-1" }];
  const mock = { pollIfoodOrderEvents: async () => events,
    getIfoodOrderDetails: async (id) => createIfoodDetails(id),
    acknowledgeIfoodOrderEvents: async () => { sends++; },
    mapIfoodEventCodeToStatus: () => "pending" };
  const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, mock);
  await assert.rejects(syncIfoodOrdersForRestaurant({
    restaurantId:"restaurant-1",merchantId:"merchant-1",source:"manual"
  }), /confirmação local ambígua sob lease/);
  assert.equal(sends, 1);
  assert.equal(state.syncRunUpdates.at(-1).events_acknowledged, undefined);
});

test("legacy ACK: lost database response is never counted as successful", async () => {
  const state = { existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [], failAckUpdate: true };
  let sends = 0;
  const mock = { pollIfoodOrderEvents: async () =>
    [{ id:"ack-ambiguous", code:"PLC", orderId:"order-ambiguous", merchantId:"merchant-1" }],
    getIfoodOrderDetails: async (id) => createIfoodDetails(id),
    acknowledgeIfoodOrderEvents: async () => { sends++; },
    mapIfoodEventCodeToStatus: () => "pending" };
  await assert.rejects(loadOrderSync(state, mock).syncIfoodOrdersForRestaurant({
    restaurantId:"restaurant-1",merchantId:"merchant-1",source:"manual"
  }), /confirmação local ambígua sob lease/);
  assert.equal(sends, 1);
});

test("legacy polling does not resend ACK for a durably acknowledged event", async () => {
  const state = { existingEvents: [{ ifood_event_id:"already-acknowledged",
    processed_at:"2026-10-26T10:00:00Z",acknowledged_at:"2026-10-26T10:01:00Z" }],
    insertedEvents: [],eventUpdates: [],insertedOrders: [],insertedItems: [],syncRunUpdates: [] };
  let sends=0;
  const mock = { pollIfoodOrderEvents: async () =>
    [{ id:"already-acknowledged",code:"PLC",orderId:"already-ordered",merchantId:"merchant-1" }],
    getIfoodOrderDetails: async () => { throw Error("unexpected details call"); },
    acknowledgeIfoodOrderEvents: async () => { sends++; },
    mapIfoodEventCodeToStatus: () => "pending" };
  const summary=await loadOrderSync(state,mock).syncIfoodOrdersForRestaurant({
    restaurantId:"restaurant-1",merchantId:"merchant-1",source:"manual"
  });
  assert.equal(summary.eventsAcknowledged,0);
  assert.equal(sends,0);
});

test("lote com merchant divergente não persiste eventos nem envia ACK", async () => {
  const state = { existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [] };
  let detailsCalls = 0;
  let ackCalls = 0;
  const mock = {
    pollIfoodOrderEvents: async () => [
      { id: "valid", code: "PLC", orderId: "valid-order", merchantId: "merchant-1" },
      { id: "foreign", code: "PLC", orderId: "foreign-order", merchantId: "merchant-2" },
    ],
    getIfoodOrderDetails: async () => { detailsCalls++; },
    acknowledgeIfoodOrderEvents: async () => { ackCalls++; },
    mapIfoodEventCodeToStatus: () => "pending",
  };
  await assert.rejects(loadOrderSync(state, mock).syncIfoodOrdersForRestaurant({
    restaurantId: "restaurant-1", merchantId: "merchant-1", source: "cron",
  }), /merchant divergente/);
  assert.equal(detailsCalls, 0);
  assert.equal(ackCalls, 0);
  assert.deepEqual(state.insertedEvents, []);
  assert.deepEqual(state.insertedOrders, []);
});

test("1,000 empty polls preserve heartbeat without inserting or updating sync logs", async () => {
  const state = { existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [], syncRunInserts: [], heartbeatUpdates: [] };
  const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, {
    pollIfoodOrderEvents: async () => [],
    acknowledgeIfoodOrderEvents: async () => assert.fail("empty poll cannot ACK"),
  });
  for (let i = 0; i < 1000; i += 1) {
    const restaurantId = i % 2 ? "restaurant-1" : "restaurant-2";
    const result = await syncIfoodOrdersForRestaurant({ restaurantId, merchantId: "merchant-" + restaurantId, source: "cron" });
    assert.equal(result.eventsReceived, 0);
    assert.equal(result.eventsAcknowledged, 0);
    assert.equal(state.heartbeatUpdates.at(-1).filters.restaurant_id, restaurantId);
  }
  assert.equal(state.syncRunInserts.length, 0);
  assert.equal(state.syncRunUpdates.length, 0);
  assert.equal(state.heartbeatUpdates.length, 1000);
});

test("poll failure before receiving events is logged with the correct attempt", async () => {
  const state = { syncRunInserts: [], syncRunUpdates: [], heartbeatUpdates: [] };
  const failure = new Error("upstream failure");
  const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, {
    pollIfoodOrderEvents: async () => { throw failure; },
  });
  await assert.rejects(syncIfoodOrdersForRestaurant({ restaurantId: "restaurant-1", merchantId: "merchant-1", source: "cron", attempt: 2 }), error => error === failure);
  assert.equal(state.syncRunInserts.length, 1);
  assert.equal(state.syncRunInserts[0].status, "error");
  assert.equal(state.syncRunInserts[0].restaurant_id, "restaurant-1");
  assert.equal(state.syncRunInserts[0].attempts, 2);
  assert.equal(state.heartbeatUpdates.length, 0);
});

test("failed technical log start does not block real event processing", async () => {
  const state = { existingEvents: [], insertedEvents: [], eventUpdates: [],
    insertedOrders: [], insertedItems: [], syncRunUpdates: [], syncRunInserts: [], failLogStart: true };
  const previous = console.warn;
  console.warn = () => {};
  try {
    const { syncIfoodOrdersForRestaurant } = loadOrderSync(state, {
      pollIfoodOrderEvents: async () => [{ id: "event-1", code: "PLC", orderId: "order-1", merchantId: "merchant-1" }],
      getIfoodOrderDetails: async () => createIfoodDetails("order-1"),
      mapIfoodEventCodeToStatus: () => "pending",
      acknowledgeIfoodOrderEvents: async () => {},
    });
    const result = await syncIfoodOrdersForRestaurant({ restaurantId: "restaurant-1", merchantId: "merchant-1", source: "cron" });
    assert.equal(result.eventsProcessed, 1);
    assert.equal(state.insertedOrders.length, 1);
    assert.equal(state.syncRunInserts.at(-1).status, "success");
  } finally { console.warn = previous; }
});
