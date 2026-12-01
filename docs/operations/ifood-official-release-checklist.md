# Villa Costa — isolated release candidate (NOT release authorization)

Source: approved PR #209, commit e1d0276b990d63dcbc74214316425b3f7af9e4a7. This branch descends from the approved pilot and the PR #207 production-line base 22c191d. Production CLI deployment has no commit metadata; its inspected vercel.json matches 22c191d. This is partial evidence, not proof of exact deployed code. Do not import the four newer main commits that change the consumer experience, or claim a production match until the source/deployment provenance is confirmed. Preserve the inaccessible Windows pilot intact. Do not merge into main or promote/deploy this branch.

## Isolated migration candidate
The canonical migration `supabase/migrations/20261201001947_ifood_official_pilot_persistence.sql` is incorporated byte for byte from approved CI #46543785322 artifact #15439000319 (SHA-256 dceabebbef44e6db208ceeac85587702364859a1028b7f6233762efa25ce4b12). CI runs `supabase db reset --local`, verifies exactly one migration-history entry, pg_cron/pg_net, RLS on both pilot tables and zero pilot cron jobs, then exercises the same real SQL/provider and commercial E2E suite against the installed schema. It re-exports the exact versioned SQL with the same digest, never generates another migration. Cleanup preserves the schema and removes only synthetic test data. No real Merchant, URL, credentials, or scheduler activation in the candidate. The scheduler test uses unique synthetic Vault records and a local Docker bridge; it removes its own schedule and secrets, not production resources. Production TLS and reachability remain untested. Never put decrypted Vault values, tokens or service role keys in logs or artifacts.

## Release prerequisites (each separate approval)
- Formal GitHub Ruleset for this branch: require PR and Release gate, no deletion or force pushes; deploymentEnabled=false remains on all applicable branches. Do not change main ruleset. The current connector cannot administer Rulesets; verify protection in GitHub before considering the branch release-ready.
- Confirm actual deployed source, reconcile Windows changes, and compare storefront/settings files without importing consumer redesign.
- Confirm Vercel plan permits commercial use and agree cost limits. No purchases authorized.
- Authorize separately the additive schema and extensions only; inspect migration history, backup/recovery, RLS/advisors, verify zero scheduled jobs. Do not alter integration binding, old credentials, catalog, orders or historical events.
- Separately authorize deployment scoped to exact reviewed SHA with pause true and all pilot capabilities false, no domain assignment. The existing release-production workflow promotes directly and is NOT the protected staging procedure; do not invoke it for this candidate. Verify production flags on the built deployment, not just project values.
- Fence all older builds/URLs and workers, including Oracle/PM2; drain outstanding invocations and leases. No assumption that environment flags, paused database or domain changes revoke old deployment credentials. If no no-cost fence is available, STOP before enabling polling.
- Authorize domain promotion only after a paused staged build is verified and storefront regression checks pass.
- Authorize receiving only: exact Villa Costa restaurant/Merchant scope, IFOOD_PILOT_RECEIVE_ENABLED=true, accept/dispatch=false; verify no competing poller, Vault HTTPS URL and dedicated bearer, and create a single 30s schedule with explicit approval. Observe real PLC/CFM and compare Gestor status. Do not change store presence/cancel/catalog.
- Authorize dispatch separately after confirmed real receipts; own delivery only and provider RTP before DSP. Acceptance stays with Gestor during pilot; future auto acceptance is a separate implementation and authorization.

## Stop procedure
Disable admission/order sync, unschedule the named job, drain in-flight HTTP and leases, check no fresh polling, keep Gestor accepting, preserve events/commands and reconcile ambiguous outcomes. Never force-expire leases or delete histories; rollback of deployment only after quiescence and review. Do not restore an old build's ability to poll.

No production changes are authorized by this document.
