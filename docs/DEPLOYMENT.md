# AEGIS Sovereign · V11.5.5 and CLI 1.1.0

> The installed CLI is now 1.2.1. The sections below record the 1.1.0 release.

## Deployment record

On 20 December 2026 the operator deployed revision `31bd9c9` on the existing Debian server. The dashboard kept its private HTTPS address. The build passed 52 Node tests and five Python tests. The preview stopped with exit code 0 and both SQLite files passed the CLI integrity check.

| Operation | From | To | UTC start → finish | Elapsed | Outgoing exit code |
| --- | --- | --- | --- | ---: | ---: |
| Deploy | 6d606df | 31bd9c9 | 22:08:23 → 22:08:56 | 33 s | 137 |
| Manual rollback | 31bd9c9 | 6d606df | 22:09:40 → 22:09:43 | 3 s | 0 |
| Manual return | 6d606df | 31bd9c9 | 22:10:04 → 22:10:37 | 33 s | 137 |

The CLI timestamps span each switch, including the stop, database copy and readiness checks. Continuous external availability was not measured. Docker reported no OOM kill. Exit 137 occurred on the older revision. The evidence does not establish what sent the signal.

Both manual switches ended with HTTP 200 on the login page, HTTP 401 on an unauthenticated incidents request, recent DNS data and four active timers. Timer state alone cannot establish data freshness. Authenticated browser workflows and automatic recovery from an injected deployment failure still need separate acceptance tests.

## Operator guide

The [installer](../infrastructure/deployment/AEGIS-Install.sh) targets an existing host with a specific account, Docker mounts, local state and private route. Inspect those assumptions before adapting it. Keep the deployment state file and version directories together. The initial bootstrap expects the original preview container.

1. Check `aegis status`, `aegis doctor` and the target Git revision. Commit the dashboard changes first.
2. Run `aegis test <commit>` for an isolated build and shutdown check. It uses a separate history directory and reads live integrations. A preview is not a sandbox for untrusted code.
3. Run `aegis backup` before a planned change. Keep the returned directory private. This local copy covers the dashboard databases only.
4. During a maintenance window, run `aegis deploy <commit>`. The CLI runs tests, validates a preview, stops the active container, copies its databases and starts the candidate. A short interruption is expected.
5. Check `aegis status`, `aegis doctor` and `aegis history`. Confirm the revision, sign in again and check recent Shield readings and the incident list.

## Returning to the previous version

Before switching, pause incident edits and record the active and reserve revisions. Run `aegis backup`, then `aegis rollback --confirm` once. Check the active revision and service health before deciding whether to switch again. Each successful switch exchanges the roles.

**Each version resumes its own database.** Notes, acknowledgements and observations created while one version is active do not automatically appear in the other. Preserve the snapshots and reconcile any important differences. The CLI has no automatic history merge.

Use `aegis recover` only for an interrupted transition with a pending state. Check local diagnostics before cleanup. The CLI keeps the seven newest completed automatic snapshots and those younger than 14 days. Manual snapshots, older history directories and local logs require separate storage review.
