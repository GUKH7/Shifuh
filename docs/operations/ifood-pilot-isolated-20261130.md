# Official Villa Costa pilot — isolated branch, not release authorization

Base: PR #207 merge 22c191d. Do not overwrite or cherry-pick into the inaccessible Windows worktree until its uncommitted changes are inventoried. Vercel branch deploy disabled at first commit. No new production scheduler, migration or webhook.

Official mode uses the existing resilient route, scoped to a server-side restaurant+merchant pair and an enabled database binding. Legacy scheduled and manual polling routes reject official mode. The low-level polling method checks the official merchant as defense in depth. Legacy test configuration is preserved outside official mode; never unset official mode in production.

Set only in an isolated environment:
- IFOOD_ORDERS_ONLY=true
- IFOOD_CUTOVER_PAUSED=true (until explicitly exercising mocks)
- IFOOD_PILOT_RESTAURANT_ID, IFOOD_PILOT_MERCHANT_ID: fixture values, never credentials or real IDs
- IFOOD_PILOT_RECEIVE_ENABLED, IFOOD_PILOT_ACCEPT_ENABLED, IFOOD_PILOT_DISPATCH_ENABLED: all false by default. Receive is a prerequisite for mutations; accept and dispatch independent.
- CRON_SECRET required in official mode, even locally. No production secrets.
 
Phase 1: Gestor accepts; official receiver mirrors events. Dispatch flag may later be granted independently. The action route intentionally refuses the old optimistic confirm/ready/dispatch code even with permission: reconcile local pilot and implement persistent per-order command journal (unique merchant/order/action, atomic claim, explicit provider-event confirmation, unknown outcome reconciled without automatic retry). Validate own-delivery only and RTP before DSP. Phase 2: future Shifuh manual/automatic acceptance with separate permission and exclusive ownership. No store presence or catalogue changes. Cancellation implementation unchanged; official pilot scope applies.

Cron draft is intentionally non-executable. Before testing actual pg_cron+pg_net, add durable single-flight and persisted upstream Retry-After (async HTTP enqueue is not serialization). Prove no other worker and old deployment routes cannot reach provider. Check current Vercel commercial plan before production. No credentials, production operations or paid services authorized.

Targeted tests: node --test tests/ifood-official-pilot-policy.test.cjs (requires existing locked TypeScript dependency). Existing CI is validation-only; full build and end-to-end gates still required. Do not claim these tests validate the Windows pilot.
