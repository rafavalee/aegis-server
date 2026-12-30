# AEGIS · Development roadmap

**30 December 2026** · V14 to V18 features deployed, recovery with human approval tested once · [CLI](docs/DEPLOYMENT.md) 1.5.0 · [Evidence and limitations](docs/STATUS.md)

The academic submission is due **30 December 2026**. The demonstration and defence follow in January 2027. This plan separates the submission from longer-term work. A checked item records a completed action within its stated scope. The versions below are a plan and may change.

## Versions

### V13.9 · Stability
- [x] Back up dashboard, collector, Atmosphere and Mosquitto state.
- [x] Report Atmosphere and backup failures in `aegis doctor`.
- [x] Disconnect and reconnect the ESP32: the panel showed no signal and recovered on its own.
- [x] Fix collector settings handling and add Python tests to CI.
- [x] Install the collector and dashboard changes on the server.
- [x] Restore and verify the newly backed up state on the same host.
- [ ] Restore that state into services on a clean host. Done for the dashboard in a virtual machine, still open for the other services.
- [x] IoT device diagnostics and MQTT security validation.
- [x] Broker restart and server Wi-Fi loss: readings came back without intervention.

### V14 · Nexus
- [ ] Presence history and 24-hour availability for tailnet devices. First slice installed, experimental.
- [x] Visual map of tailnet devices, sensor and containers, connection history and Pi-hole device list. Experimental.
- [x] V14.0: CLI 1.3.0 with every Node suite, installed on the server.
- [x] V14.0: Atmosphere kept out of Telegram. The message of 30 December was read by the operator.
- [ ] V14.0: fixed address for the server, set in Debian with physical access.
- [x] V14.1: passive device inventory and optional scan, checked on the server. Experimental. The router import was not needed and is untested there.
- [x] V14.2: interactive map, checked in the browser on the server. Experimental.
- [ ] V14.3 to V14.6: device names and trust, timeline with export, analytics, Shield notices. Installed, still to be observed in use.
- [ ] V14 remaining: unusual presence patterns and link quality. Both need data the server does not have yet.

### V15 · Intelligence
- [ ] Anomaly detection and suggestions. Installed, experimental, needs days of data to judge.
- [x] Assisted diagnosis with evidence for and against. Four labelled trials, four correct causes. A small sample, not an accuracy rate.
- [x] Stored daily reports, seen on the server. The weekly one only runs on Mondays.

### V16 · Private Ecosystem
- [x] Read-only accounts by area, with permission and removal checked on the server.
- [x] Nextcloud version, shares and public links in Vault, checked on the server.
- [x] Optional second factor on the dashboard login, enabled on the server.
- [x] Application portal on the Link page, checked on the server.

### V17 · Autonomy
- [x] `aegis verify`, used after two deployments, and the notice centre. Experimental.
- [x] Rules engine in simulation. First decision observed on 30 December.
- [x] Service recovery with real execution and human approval. One trial. Execution without approval is not planned.
- [x] Preventive maintenance checks, verified with the server preview. Experimental.

### V18 · Sovereign Platform
- [x] `aegis init` and installation checker, used on a clean Debian virtual machine.
- [ ] Guided installer for a new server. Tested against a simulated one, still to be run on a clean machine.
- [x] Rebuild the dashboard and its history from the PC backup in a virtual machine: 5 min 13 s after Debian was installed.
- [ ] Rebuild the remaining services, and repeat on physical hardware.
- [x] Atmosphere units, broker configuration and first-time installer in Git. Tested with a real broker on loopback, not on a new server.

### 30 December · Installed as a trial
Installed on the server on 30 December. An item is ticked only after it is seen working there. Items marked as prepared are not installed.

- [x] Server posture report, isolated Atmosphere restore drill and simulated ESP32 firmware tests.
- [x] Global search and the image scan. The firewall script with automatic undo is not used, because the existing firewall already denies by default.
- [x] Accounts, change log and own health in the dashboard, seen on the server. Tags and folders in Vault are installed, still to be used.
- [x] Recovery executor in isolation with real Docker, 10 of 10, and an isolation check from inside each container.
- [x] Separate the sharing gateway from the network of the Nextcloud database.
- [x] Copies of Nextcloud and Immich confirmed on the PC. Restoring from them is still to be tried.
- [ ] Server on cable. A watchdog covers the Wi-Fi after the loss of 30 December.
- [ ] V14.7 and V14.8: duplicates, device types, filters, weekly routine, upright map for phones.
- [ ] V15: 7, 30 and 90 day comparison, availability, monthly report, disk and database forecast, disk ageing.
- [x] V16: application portal with favourites, Vault search, upload, preview with PDF, download and older versions. Calendar, Contacts, Notes and Immich.
- [x] V17: one approved recovery action at a time, from the terminal. One full trial with a real fault.
- [x] V17: planned maintenance, quiet hours, calendar, comparison after each deploy.
- [ ] V18: installable app, modules, extensions, demonstration, integration tests, guides, draft releases. Prepared: read-only agent for other machines.

### Planned
| Version | Theme | Scope |
| --- | --- | --- |
| V15 | Intelligence, remaining | Measured accuracy of the diagnosis against labelled trials, optional local models |
| V16 | Private Ecosystem, remaining | MFA for the other services, portal with single sign-on and users shared across services |
| V18 | Sovereign Platform | Multiple servers, configurable host name and user, central management, open source distribution |

## Submission priorities

| Priority | Deliverable | Acceptance evidence |
| --- | --- | --- |
| P0 | Verify scheduled backups after the changes | Both systemd results, retained snapshot IDs, protected milestones, repository checks and matching PC receipts |
| P1 | Close the service review | Test Wi-Fi delay on a planned reboot, review elevated export steps and decide whether to retain the six-hour legacy job |
| P2 | Complete Shield browser acceptance | Run tests and build, then verify both themes, stale sources, DNS pause and recovery warnings on an isolated instance |
| Research | Measure incorrect grouping | Replay the overlapping HTTP 500 trial, label causes from the intervention log and report counted errors |
| Submission | Freeze evidence | Record revision, reproducible commands, test date, limitations and a private copy of the demo data |

## Open items carried over
- [ ] Record disk health, persistent storage and a full cold-start check.
- [ ] Verify protected backup milestones and V3 off-host restoration, including application login.
- [ ] Rebuild on a clean host and measure recovery time and data age.
- [ ] Complete Nextcloud backup and restore once external storage is available.
- [x] Keep the collector units, broker configuration and certificates procedure of V13.4 in Git.
- [ ] Triage image findings. Database privileges and credential ages were reviewed on 30 December.
- [ ] Repeat the correlation trials and report false merges and missed merges.

## January demonstration

Use synthetic events and redacted screenshots. Show an authenticated dashboard, a restored service, a missed or stale signal and an overlapping incident. Keep live customer records, credentials and network identifiers outside the presentation.
