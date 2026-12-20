# AEGIS · Development roadmap

**20 December 2026** · V11.5.5 deployed · [CLI 1.1.0](docs/DEPLOYMENT.md) · [Evidence and limitations](docs/STATUS.md)

The academic submission is due **30 December 2026**. The demonstration and defence follow in January 2027. This plan separates the submission from longer-term work. A checked item records a completed action within its stated scope.

## Submission priorities

| Priority | Deliverable | Acceptance evidence |
| --- | --- | --- |
| P0 | Verify scheduled backups after the changes | Both systemd results, retained snapshot IDs, protected milestones, repository checks and matching PC receipts |
| P1 | Close the service review | Test Wi-Fi delay on a planned reboot, review elevated export steps and decide whether to retain the six-hour legacy job |
| P2 | Complete Shield browser acceptance | Run tests and build, then verify both themes, stale sources, DNS pause and recovery warnings on an isolated instance |
| Research | Measure incorrect grouping | Replay the overlapping HTTP 500 trial, label causes from the intervention log and report counted errors |
| Submission | Freeze evidence | Record revision, reproducible commands, test date, limitations and a private copy of the demo data |

## 01 · Foundation
- [x] Debian 13, Docker, Compose, Nextcloud, Pi-hole, Portainer and private Tailscale access.
- [x] Deploy V10 with separate writable history and read-only reports.
- [ ] Record disk health, persistent storage and a full cold-start check after hardening.

## 02 · Recovery and data protection · P0
- [x] Schedule encrypted Chérie and infrastructure backups and independent Windows transfers.
- [x] Restore Studio and catalogue from PC data. Test V3 roles and database from one server snapshot separately.
- [x] Verify Pi-hole configuration import, manual Portainer restore and V10 rebuild on the original host.
- [x] Install retention with protected milestones. See [policy](docs/RECOVERY.md).
- [ ] Verify first live cleanup and V3 off-host restoration, including application login.
- [ ] Rebuild on a clean host and measure recovery time and data age.
- [ ] Automate complete Nextcloud backup and restore after external storage is available.
- [ ] Evaluate six-hour encrypted V4 before retiring legacy copies. Test credential recreation and global settings.

## 03 · Security hardening · P1
- [x] Review eight host services and record individual outcomes in [SECURITY.md](SECURITY.md).
- [x] Test rollback and deploy sharp 0.35.6 in Studio and catalogue.
- [ ] Triage remaining image findings, check dashboard dependencies and verify patch automation.
- [ ] Review application database privileges, rotation procedures and limited service accounts.

## 04 · Shield · P2
- [x] Deliver Pi-hole analytics in production.
- [x] Prepare read-only DNS and recovery findings with regression tests in this candidate.
- [x] Deploy V11.5.5 and exercise both directions of manual rollback.
- [x] Validate Docker inventory, shared tunnel mapping, individual HTTP probes and sampled security events on the host.
- [ ] Verify both themes, stale sources, DNS pause and recovery in isolation. Test automated failure recovery separately.
- [x] Add persistent incident state, deduplication, acknowledgement and resolution history.
- [ ] Review privacy before enabling opt-in notifications.
- [ ] Proposed V11.6 work includes status code breakdowns, availability and latency history, alert correlation and daily summaries.

## Longer-term programme

| Phase | Existing foundation | Next acceptance gate |
| --- | --- | --- |
| 05 · Hosting | Portfolio, Studio and public catalogue behind Cloudflare Tunnel | Read-only health, version and deployment history |
| 06 · Portfolio | Public site | Preview changes and generate a consistent CV from reviewed content |
| 07 · Nexus | DNS filtering and tailnet inventory | Distinguish observed devices from configured topology |
| 08 · Pulse | Standalone SmartMail prototype paused | Evaluate an indoor temperature and humidity sensor before authenticated MQTT enrolment |
| 09 · Private ecosystem | Nextcloud and single-password dashboard | Evaluate Immich, per-user access, recovery and second factors |
| 10 · Observability | Host history, probes and offline replay | Track coverage gaps and quantify false grouping in repeated trials |
| 11 · Automation | systemd jobs, CLI deployment and manual rollback history | Rehearse interrupted deployment and review opt-in automation |

## January demonstration

Use synthetic events and redacted screenshots. Show an authenticated dashboard, a restored service, a missed or stale signal and an overlapping incident. Keep live customer records, credentials and network identifiers outside the presentation.
