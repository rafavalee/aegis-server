# Shield · First increment

The existing Shield page shows Pi-hole statistics. The new panel evaluates aggregate DNS and Chérie recovery signals while the page is open. It adds no privileged endpoint, external notifications, Docker access or persistent event store.

| Rule | Trigger | Response |
| --- | --- | --- |
| dns.unknown | Missing or invalid filter state, over 90 seconds old or over 60 seconds ahead | Verify collection before interpreting traffic |
| dns.disabled | Fresh disabled state | Confirm an intentional pause |
| backup.unknown | Missing or invalid report, over one hour old or clock mismatch | Check Recovery Status |
| backup.hash | Archive verification failed | Verify the manifest before restoration |
| backup.failed | Last service run failed | Inspect the service journal |
| backup.result | Unknown service result | Obtain execution evidence |
| backup.timer | Timer inactive | Verify schedule |
| backup.age | Publication older than 30 hours | Check publication history |
| backup.coverage | Latest snapshot missing the full-deployment flag | Verify deployment files in Restic |

DNS uses the existing 15-second poll. Recovery uses the authenticated summary every minute. A 15-second clock refresh expires stale data. Missing inputs suppress current-state claims for that source. The full flag describes deployment coverage, not the presence of roles. The rules omit domains, client identifiers, raw logs and digests. A warning is an observation requiring review.

## Acceptance

Run the dashboard tests. On an isolated instance, verify both themes and narrow layouts. Use synthetic API responses to check disabled filtering, mismatched checksums, a missing source and recovery. Confirm urgent findings appear before review items and stale inputs do not display a healthy result. Do not pause household DNS for this demonstration.

## Next increment

Keep incident history separate from raw observations. Start with a stable source and rule key, first and last observation times, count, severity, state and resolution note. Deduplicate consecutive failures. A missing reading should remain unknown until a valid reading arrives. Require explicit evidence before linking independent events. Replay the overlapping-failure trial before enabling automatic grouping or notifications.

## V11.1 preview · session history

The panel now tracks active and uncertain findings plus the 20 most recent closures in memory. Counts use distinct source timestamps, not browser ticks. Source loss is displayed in the live summary. It cannot close an existing episode, and an unknown backup result cannot clear a failed execution. A closure records when the rule stopped firing, not proof of recovery. The timeline resets when the panel unmounts. No browser storage, new endpoint, socket access or automatic correlation. Persistent history remains pending.

Run npm test and npm run build in dashboard with Node 24. Test the preview before promoting it.

## V11.2 preview · server collector

Start with Node 24 and AEGIS_SHIELD_DB pointing at a private, persistent SQLite file distinct from the host samples. Use one process per directory. The supplied ASUS preview script reuses the 11 read-only inputs of V11.1, starts a separate container on loopback 8105 and sets restart unless-stopped. Configure private Tailscale Serve 8447 separately. Keep the others intact until acceptance. Disable this preview with docker stop aegis-dashboard-v11-2-preview. Keep the history folder outside Git.

The worker starts immediately and polls 30 seconds after each completed cycle, independent of browser sessions. It requests Pi-hole blocking state and reads the local Chérie report; the underlying report still updates separately. No DNS queries, client addresses, digests or credentials enter SQLite. The store is a bounded checkpoint of open and uncertain episodes plus 20 closures, not a forensic log. Source gaps appear in the live summary; they do not prove restoration. Unobserved intervals during downtime cannot be reconstructed. Duration uses source timestamps. Data survives container recreation with the same mount, not disk loss.

GET /api/shield/incidents requires dashboard authentication. Missing or stale collector state returns 503. The panel clearly marks session fallback. Verify the server label and timestamps, check both themes and test restarts using synthetic data. No change to production DNS or backup settings is required.
