# Engineering review

## 20 December 2026

[Deployment and rollback record](DEPLOYMENT.md) · The host returned to revision `31bd9c9` after two manual switches. The following review describes the earlier baseline.

## Historical baseline · 16 December 2026

**Scope.** The operator supplied terminal results and browser checks from one Debian host and a Windows PC. This review distinguishes deployed behaviour from the candidate in this repository. Evidence is sample-based.

| Area | Observed result | Remaining uncertainty |
| --- | --- | --- |
| Core and Link | V10 read inventory, recovery and tailnet reports through authenticated endpoints. | Inventories are snapshots. Refresh and check timestamps before a demo. |
| Vault | Nextcloud files appeared after credential setup. A lab restore reached HTTP 200. | Complete scheduled off-host Nextcloud protection awaits external storage. |
| Hosting | Studio required a gateway PIN and application login. Catalogue opened publicly. Both displayed photos after a tested rollback and redeployment. | Public routing and credentials have not been rebuilt on a clean host. |
| Recovery | Chérie V3 matched 2,092 selected permission checks. Infrastructure rebuild reached the browser. | Same-host exercises and independent-copy tests covered different revisions. |
| Availability | Five observations per service were up and ready. The last two pairs were about 31 seconds apart. | Short samples cannot estimate long-term uptime. |
| Shield | Live DNS analytics exist. The candidate adds nine checks across two sources. | Candidate browser acceptance and incident persistence remain open. |
| IoT | SmartMail explored as a standalone prototype. Outdoor power remains unresolved. | Indoor sensing is a proposal. |

## Experimental record

| Intervention | Independent incidents | Correlated incidents | Interpretation |
| --- | ---: | ---: | --- |
| MariaDB outage with a dependent Nextcloud failure | 2 | 1 | One fewer incident in this trial |
| Separate service stops | 2 | 2 | Both failures were retained |
| Overlapping independent HTTP 500 and database outage | Pending replay | Pending replay | The intervention and recovery were recorded on 3 December. Score against two known causes. |

The five-second window and two-reading confirmation are properties of the trial analysis workflow. A response code alone cannot establish cause. Preserve raw timestamps privately, repeat each condition, report false merges and missed merges separately, and avoid extrapolating a percentage from a single trial.

The Windows observer measured 38.18 seconds for LAN SSH and 33.14 seconds for dashboard HTTPS between first failure and first success during one reboot. The roughly five-second sampling interval limits precision. These are reachability intervals, not a full disaster recovery time.

## Release boundary

This candidate adds Shield checks, a public build lockfile and deployment examples. Production still runs the previously validated V10 image. The candidate resolves ws 8.23.3 versus 8.23.1 in the recorded image. The Windows build and automated tests are separate from Debian deployment, Docker rebuild and visual acceptance.
