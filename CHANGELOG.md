# Changelog

## 2026-12-20 · Sovereign V11.5.5 and CLI 1.1.0

- Added persistent Shield incidents, acknowledgement, notes and post-reboot backup evidence.
- Added Docker inventory, Cloudflare tunnel mapping, HTTP checks, sampled security actions and traffic anomaly detection.
- Introduced isolated builds, SQLite snapshots, graceful shutdown, deployment history and manual rollback.
- Recorded [the two-way rollback trial and remaining limitations](docs/DEPLOYMENT.md).

## 2026-12-16 · V10 hardening and Shield preview · Unreleased

- Added a read-only Shield panel, nine rules and tests for missing, stale and failed signals.
- Aligned report isolation with the deployed server and separated candidate history.
- Added a new npm lockfile, verified visual inputs and explicit component imports for Windows.
- Updated recovery examples with Chérie V3, a same-snapshot rehearsal and active history capture.
- Recorded the eight-service audit, protected retention design, remaining verification and research milestones.
- Replaced deployment-specific addresses in tracked text with documentation examples.

## 2026-12-11 — Infrastructure Expansion

### Added

- Self-hosted web application infrastructure.
- Professional portfolio deployment.
- Cherie Studio production infrastructure.
- Cloudflare Tunnel and Caddy integration.
- Official development roadmap.
- Public web hosting documentation.

### Security

- HTTP security headers.
- Sensitive path protection.
- Cloudflare security policies.
- Additional Git exclusions for production data.

### Reliability

- Persistent application storage.
- Automatic restart policies for critical services.

### Pending

- Automated backups.
- Independent backup storage.
- Disaster recovery validation.
- Centralized security monitoring.

## V10 — Recovery & Infrastructure Resilience

Released: 2026-12-16

### Added

- RECOVERY dashboard module.
- Recovery status backend.
- Automated infrastructure backups.
- Automated Cherie Studio backup scheduling.
- Restic integration.
- Systemd backup and recovery automation.
- Portainer backup and recovery mechanisms.
- Pi-hole configuration exports.
- Debian configuration exports.
- Experimental dashboard isolation.
- Recovery unit tests.

### Security

- Privacy-aware recovery status reporting.
- External backup receipt validation.
- Archive integrity and freshness checks.
- Source code secret scanning.

### Validation

- Four recovery unit tests passed.
- Gitleaks reported no detected secrets.
- Backup services reported successful results.
- V10 dashboard container operational.

### Pending

- Complete disaster recovery validation.
- Recurring independent backup verification.
- Complete Nextcloud backup coverage verification.
- Production isolation validation.
- Retention policy verification.
