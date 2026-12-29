# AEGIS · Development roadmap

**29 December 2026** · V13.9 deployed, early V14 to V17 features · [CLI](docs/DEPLOYMENT.md) 1.2.1 · [Evidence and limitations](docs/STATUS.md)

The academic submission is due **30 December 2026**. The demonstration and defence follow in January 2027. This plan separates the submission from longer-term work. A checked item records a completed action within its stated scope. The versions below are a plan and may change.

## Versions

### V13.9 · Stability
- [x] Back up dashboard, collector, Atmosphere and Mosquitto state.
- [x] Report Atmosphere and backup failures in `aegis doctor`.
- [x] Disconnect and reconnect the ESP32: the panel showed no signal and recovered on its own.
- [x] Fix collector settings handling and add Python tests to CI.
- [x] Install the collector and dashboard changes on the server.
- [x] Restore and verify the newly backed up state on the same host.
- [ ] Restore that state into services on a clean host.
- [x] IoT device diagnostics and MQTT security validation.
- [x] Broker restart and server Wi-Fi loss: readings came back without intervention.

### V14 · Nexus
- [ ] Presence history and 24-hour availability for tailnet devices. First slice installed, experimental.
- [x] Visual map of tailnet devices, sensor and containers, connection history and Pi-hole device list. Experimental.
- [ ] Discovery of devices that do not use Pi-hole, and new device alerts for the local network.

### V15 · Intelligence, first slice
- [ ] Anomaly detection, incident grouping by time, suggestions and report. Experimental, needs days of data to judge.

### V16 · Private Ecosystem, first slice
- [x] Optional second factor on the dashboard login, enabled on the server.
- [x] Application portal on the Link page, checked on the server.

### V17 · Autonomy, first slice
- [x] Preventive maintenance checks, verified with the server preview. Experimental.

### Planned
| Version | Theme | Scope |
| --- | --- | --- |
| V15 | Intelligence, remaining | Causal correlation beyond dependency hypotheses, assisted diagnosis, scheduled reports, optional local models |
| V16 | Private Ecosystem, remaining | Deeper Nextcloud integration, Immich, central users, MFA for the other services, per-service permissions, portal with single sign-on |
| V17 | Autonomy, remaining | Service recovery, smart rollback, rules engine, central notifications |
| V18 | Sovereign Platform | Multiple servers, reproducible installation, modular configuration, central management, full documentation, open source distribution |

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
- [ ] Keep the collector units, broker configuration and certificates procedure of V13.4 in Git.
- [ ] Triage image findings and review database privileges and credential rotation.
- [ ] Repeat the correlation trials and report false merges and missed merges.

## January demonstration

Use synthetic events and redacted screenshots. Show an authenticated dashboard, a restored service, a missed or stale signal and an overlapping incident. Keep live customer records, credentials and network identifiers outside the presentation.
