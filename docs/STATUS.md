# Engineering review

## 29 December 2026

| Item | State |
| --- | --- |
| V14 Nexus dashboard | A trial build was deployed at 19:38 with CLI 1.3.0: 124 Node tests passed on the server, 1 skipped, and `aegis doctor` reported no warnings. `62d64b6` was kept as reserve. |
| Nexus collector and scan | Installed. The passive collector alone knew 5 devices, and the scan got answers from 10. Browser check: 12 devices, all five sources current and names supplied by the router. |
| V15 to V17 dashboard | Deployed in three steps on the evening of 29 December. The last trial build passed 151 Node tests on the server, 1 skipped. `aegis verify` reported keep, with 9 checks and no failures. |
| V15 diagnosis on real incidents | The first browser check showed a wrong hypothesis: a dashboard update offered as the cause of a traffic peak on a public site. The rule was corrected and a regression test added. Several incidents had no identified cause. Accuracy is not measured. |
| V16 viewer account | A test account saw only the three areas granted. After removal, its open session was sent to the login page on the next request. |
| V16 Nextcloud state | Vault read version, shares and public links on the server. |
| V17 autonomy | The rules loaded and had nothing to decide. No simulated decision has been observed yet. |
| Backups of the day | Four backup services ended with success. The Chérie and infrastructure copies reached the PC at 20:00 and 20:15. The infrastructure copy was made at 15:35, before Nexus was installed. |
| Nexus features still to observe | Manual names and joined identities after a deploy, Shield notices, the timeline and the 24-hour analysis need more use or more hours of data. |
| CLI 1.2.0 and state backup | Installed from `feat/v13.9-stability`. `aegis doctor` reported no warnings. |
| V13.9 collector | Installed. The previous collector is kept privately on the host. |
| V14 Nexus presence history | Installed as experimental. It listed the tailnet peers on the server. Availability needs more hours of observation. |
| ESP32 disconnect and reconnect | Observed on V13.8: no signal while unplugged, automatic recovery, gap in the chart, settings confirmed. |
| MQTT refusal checks | 6 of 6 passed on the server: no clear-text port, TLS with the private CA, anonymous and wrong credentials refused. |
| Broker restart | Collector resubscribed after 2 s, first ESP32 reading after 16 s. One run. |
| Server Wi-Fi loss | Collector lost the broker, then recovered without intervention. Recovery time not captured. |
| Daily report extras | `notify.py preview` on the server showed no unusual metrics, 1 of 3 tailnet devices online and all five maintenance checks with nothing to do. First scheduled message with these lines not yet observed. |
| Second factor | Enabled on the server with `mfa.py ligar` on `41ebb0e`, with a reserve that also supports it. |
| Network map | Browser check on the server: 14 services for 14 running containers, readable labels, no entry for the server itself as a LAN device. |
| Application portal | Both administration panels opened through the SSH tunnel. |
| Intelligence page | Browser check on the server: CPU, memory and CPU temperature compared with usual values. Room metrics still collecting. Detection quality is not evaluated. |
| Overlapping failure trial | Independent 2, correlated 1 for two known causes. One trial, simulated HTTP fault. |

The state backup has run once. A read-only restore from the encrypted repository on the same host verified 124 files and 5 SQLite databases (`infrastructure/recovery/state/verify-state.py`).

Limits: restoring that state into running services is untested. The server has not been rebuilt on a clean host.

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
| Overlapping independent HTTP 500 and database outage | 2 | 1 | False merge: two known causes reported as one incident (trial of 3 December, replayed on 29 December) |

The five-second window and two-reading confirmation are properties of the trial analysis workflow. A response code alone cannot establish cause. Preserve raw timestamps privately, repeat each condition, report false merges and missed merges separately, and avoid extrapolating a percentage from a single trial.

The Windows observer measured 38.18 seconds for LAN SSH and 33.14 seconds for dashboard HTTPS between first failure and first success during one reboot. The roughly five-second sampling interval limits precision. These are reachability intervals, not a full disaster recovery time.

## Release boundary of the 16 December baseline

The 16 December candidate added Shield checks, a public build lockfile and deployment examples. Production then still ran the previously validated V10 image. The candidate resolved ws 8.23.3 versus 8.23.1 in the recorded image. The Windows build and automated tests are separate from Debian deployment, Docker rebuild and visual acceptance.
