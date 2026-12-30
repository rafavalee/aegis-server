# Engineering review

## 30 December 2026

Three trial installations on the server. Read-only audit after the third: 104 checks passed, 7 missing, 11 waiting for use or time, no errors. Three of the 7 were wrong readings by the audit itself and were corrected in the code: private files behind a closed folder, the server's own private name and the backup retention log.

| Item | State |
| --- | --- |
| Assisted diagnosis on labelled trials | Four faults were provoked on 29 December: traffic filter, public site, network and two overlapping causes. The proposal matched the known cause in 4 of 4, with no extra proposals. A small sample, not an accuracy rate. |
| Daily report and Telegram summary | Both ran on schedule on the morning of 30 December. |
| Atmosphere restore drill | First run on the server: six checks passed in 3 s, from the encrypted backup to a temporary folder. |
| Night backups | Chérie, infrastructure and Nextcloud ended with success. Retention ran after the infrastructure backup. |
| Controlled recovery, end to end | One trial. The portfolio was stopped on purpose, the incident opened after about 6 min, the proposal came at 1005 s, a person approved it and the site was confirmed at 1044 s. The incident closed 281 s later. [Record](../experiments/autonomy/README.md) |
| Nextcloud apps | Calendar, Contacts and Notes installed. Calendar sync confirmed on a phone. |
| Telegram without room data | The message of 08:00 was read by the operator and has no temperature, humidity or light. |
| Image updates | Redis updated and checked. The gateway already had the latest published image, which still lists five critical findings, all with a package fix. `atualizar.sh corrigir` applies them. Exposure was not assessed one by one. |
| Certificates and link | First readings: public sites valid for 66 and 73 days, private access 57, MQTT 728. No loss to the router, 1 ms from the DNS filter. |
| Dependencies, uptime and extensions | Installed as the fifth trial of the day: 201 Node tests passed on the server, 1 skipped, and 21 checks with no failures. |
| Review in the browser | The nine pages were used against the server. Search, filters, order, device details, periods, reports, maintenance, quiet hours, silence per service, rules, file search and versions behaved as expected. Eight defects were found and fixed in the sixth trial: 204 Node tests on the server, 21 checks without failures, fixes seen in the browser. |
| Tunnel connector | Updated with `atualizar.sh`. The public site answered 200 before and after. |
| CLI 1.5.0 | Installed. `aegis verify` reported keep, with 21 checks and no failures in 5 minutes. |
| Nexus analysis, periods, capacity, portal and maintenance | Installed. 195 Node tests passed on the server, 1 skipped. `aegis verify` reported keep, with 21 checks and no failures. The pages have not all been reviewed in the browser yet. |
| Server address | Assigned by DHCP. A reservation on the router is pending. Pi-hole waits for this exact address on the Wi-Fi interface at boot, so moving to cable needs that unit changed first. |
| Private name on the server itself | The server does not resolve its own tailnet name. Nextcloud answers 200 on its tailnet address. Fixed in the ninth trial with `nome-privado.sh`. |
| Account names in the access log and readable Telegram messages | Installed as the seventh trial and seen in the browser and in Telegram. |
| PDF preview and login after the session ends | Installed as the eighth trial: 206 Node tests on the server, 21 checks with no failures. A three-page PDF opened in the browser. |
| Nextcloud and MariaDB update | Nextcloud 35.0.3 to 35.0.4 and MariaDB 12.3.3 to 12.3.4, after a verified copy. Both answered afterwards. |
| State backup check | Until the ninth trial it could pass with empty files. The earlier passes prove that the files were in the copy, not that their content was usable. |
| Sessions, notices per service, Vault upload and chart style | Installed as the third trial of the day. 196 Node tests passed on the server, 1 skipped. `aegis verify` reported keep, with 21 checks and no failures. Not yet reviewed in the browser. |
| Immich 4.0.1 | Installed, reachable only on the tailnet. The first encrypted copy was restored into a container without network and the photo matched byte for byte. The operator confirmed the phone upload. The copy is on the same disk as the photos. |
| Nextcloud restore drill | Run on the server in 22 s, on the copy made 40 minutes earlier: 146 tables, every known file present with the same size. The instance has only a few files, so this does not measure a large restore. |
| Portainer | Updated after a copy of its data. |
| Memory ceilings | Applied to 10 containers without a restart. The others already had one. |
| Gateway image | System packages updated on top of the published image. The shared address answered 404 before and after, as expected. Not scanned again yet. |
| MariaDB administrator | Locked for connections from other containers. The application and the local administrator still enter. |
| State backup, strict check | The last copy passed: 139 files, 5 databases and 19 Nexus devices. |
| Restore drill of every backup | Run on the server by its own service: Nextcloud, Chérie, Immich and Atmosphere restored in isolation in 64.7 s, all passed. Same host and same disk, so it does not prove recovery after losing the machine. |
| Usual traffic by hour and requests for help | Installed as the tenth trial: 208 Node tests on the server, 21 checks with no failures. Traffic needs three days of records. No request for help has been needed yet. |
| Accounts, change log, own health, tags and folders | Installed as the eleventh trial: 214 Node tests on the server, 1 skipped, 21 checks with no failures. The pages were seen in the browser with real data, 15 collectors on time. No read-only account exists yet: the form refused the attempts, and the cause was not established. In development the same check accepts the right password and a new code. Creating a folder or a tag has not been confirmed. |
| Recovery executor in isolation | Run on the server with real Docker and disposable containers: 10 of 10. It stopped after one approval, refused the third action in 24 hours and never accepted a database. |
| Isolation between containers | 17 containers tested from inside. One finding: `aegis-share-gateway-1` can reach the database and Redis of Nextcloud, because they share a network. Both asked for a password. Separated at the end of the day with `partilhas.sh`: the shared file opens identically and no container reaches a database of another project. The first attempt failed its own check and restored the networks by itself, because the new network left the gateway without its local port. |
| Passwords and Music | Installed in Nextcloud 35. The operator reports that both open. |
| Copies of Nextcloud and Immich for the PC | Prepared and encrypted on the server, 345 MiB. The first transfers were cut. After the Wi-Fi change one arrived whole in about 4 minutes, matched the receipt and was read again on the PC. A daily copy is scheduled. Restoring from the PC copy has not been tried. |
| Loss of the server's Wi-Fi | Real incident. At 20:37:58 the card (`rtl8723be`) dropped the router, tried three times within a second and stopped. The host kept running and measuring. The three public sites were unreachable until a manual reboot at 20:49. It coincided with a large transfer, which does not prove the cause. The diagnosis pointed to the Internet link as the probable cause. |
| Wi-Fi watchdog | Installed after the incident. Power saving is off and the link is checked every minute. Rehearsed on the real card: the driver was reloaded and the link came back without a reboot. One run. A failure like the one of 20:37 has not happened again, so the watchdog has not been seen acting on its own. Cable is the lasting fix. |
| Final audit | Run at 21:19: 123 checks passed, 2 missing, 7 waiting for use or time, no errors. Missing: the address reserved on the router, and 11 installed files that were not in Git. Three of those were published afterwards. The other eight are written by an installer that is in Git, which the audit did not recognise and now does. |
| Controls in the browser | A module was switched off and on, the rules suspended and resumed, and a priority changed and restored. Each change appeared in the log. The configuration was exported and imported by the operator. |
| Guided installer | Written and tested against a simulated server. Not yet run on a new machine. |
| Prepared, not installed | The agent for other machines. |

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
| Clean rebuild | On a new Debian virtual machine, GitHub and the backup copy on the PC were enough to bring the dashboard back with its history and original password in 5 min 13 s. The backup was 7 hours old. Other services were not restored. [Record](../infrastructure/platform/ENSAIO.md) |
| Backups of the day | Four backup services ended with success. The Chérie and infrastructure copies reached the PC at 20:00 and 20:15. The infrastructure copy was made at 15:35, before Nexus was installed. |
| Nextcloud backup and restore drill | Both run on the server. The backup code entered this repository on 30 December, in `infrastructure/host`. |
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

Limits: only the dashboard was rebuilt on a clean host, in a virtual machine. Restoring the other services is untested.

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
