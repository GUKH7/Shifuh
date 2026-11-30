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

## Durable pilot commands and polling (follow-up)
The review-only SQL in `ifood-pilot-persistence-local.sql` defines service-role-only RPCs and RLS tables. No migration applied. The official cron acquires a 120s cross-instance lease (function cap 60s) and persists cooldown from returned Retry-After; a failed/ambiguous database claim does not call the provider. Dispatch requests persist both READY and DSP intents; cron sends READY at most once, waits for a processed RTP event, then sends DSP at most once. A submitted/uncertain/reserved command is never retried automatically, even after crash. This prioritizes avoiding duplicate mutations over liveness; ambiguous non-delivery requires manual reconciliation. Only MERCHANT DELIVERY with matching payload identity and provider events is eligible. The UI reports pending rather than optimistically updating status. Confirm remains disabled until explicit future transfer. Old deployments and local Windows pilot remain release blockers. SQL must be tested against disposable Postgres before conversion into a migration; no production activation.

Follow-up: failed/aborted runs retain the original 120s lease and persist the longer cooldown. Official mode propagates cooldowns from replay, early ACK recovery and event detail processing before further calls; the legacy 15-minute cap is preserved outside official mode; official Retry-After capped at 30 days. Unknown command outcomes stay reserved/uncertain indefinitely (manual reconciliation required if no provider event). SQL verification with real concurrent Postgres sessions remains required. No automatic scheduling, migration, or real provider calls performed.

## Actual scheduler validation
The existing local pilot suite now installs pg_cron and pg_net only on the disposable CI database after verifying Docker and loopback DB identity. It measures real 30-second jobs across four HTTP requests, checks exclusion of a separate Node worker, observes a real 180s Retry-After surviving a later tick, then advances the synthetic fixture cooldown solely for the shutdown case. It unschedules during an already admitted poll, blocks fresh admission, drains the in-flight HTTP and checks no new calls for at least 35s. The production SQL remains commented and outside migrations; Vault/HTTPS and actual cloud worker cutover are not validated by this loopback test. The suite emits PILOT_CRON_OK only on success.
