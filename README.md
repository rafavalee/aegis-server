![AEGIS Server Sovereign banner with the original AEGIS mark and a violet topographic field](docs/assets/hero.svg)

# AEGIS Server

**Private infrastructure, in view.** A self-hosted dashboard for observing a private server, accessing its services and investigating how failures propagate across them.

**V10 · Active development** &nbsp; / &nbsp; **Validated on Debian 13** &nbsp; / &nbsp; **Research prototype**

[Overview](#project-overview) · [Capabilities](#platform-capabilities) · [Showcase](#dashboard-showcase) · [Architecture](#system-architecture) · [Research](#research-and-experimental-validation) · [Getting started](#getting-started)

## Project Overview

A browser can tell you that a cloud service is unavailable. AEGIS brings together the evidence needed to ask a more useful question. **What failed first, and which symptoms belong to the same incident?**

The project runs on a repurposed ASUS laptop with an Intel Core i5, 8 GB of RAM and a 480 GB SSD. Nextcloud, Pi-hole and Tailscale provide the underlying services. AEGIS supplies the application layer that measures them, presents their data in one interface and replays controlled failures against two detection strategies. A separate Windows observer records loss of reachability when the host itself is offline.

## Platform Capabilities

| Domain | Current capability |
| --- | --- |
| **Infrastructure management** | Core displays Docker container state and Nextcloud backup archive metadata from a host-side inventory. Link displays the local Tailscale node and visible peers from the same collection workflow. These are timestamped snapshots. |
| **System observability** | Live CPU, RAM, storage, uptime and CPU temperature when supported. SQLite retains rolling host history. The dashboard exposes one-hour, 24-hour and seven-day views and leaves gaps visible when measurements stop. |
| **Network security** | Shield combines Pi-hole DNS statistics, query history and rankings. Local blocks present in the 50 most recent queries also appear in the Core chronology. |
| **Private cloud** | Vault lists Nextcloud directories via WebDAV and requests recent activity through the Activity API. Files are opened in Nextcloud. Directory browsing has been verified in V9. |
| **Incident detection and correlation** | Ensaios replays stored laboratory observations using independent detection and dependency-based correlation. It shows incident counts, evidence and recovery observations. |
| **Access control** | V9 uses a password-protected dashboard, authenticated API and WebSocket, and private HTTPS access through Tailscale Serve. |
| **Infrastructure automation** | systemd schedules host-side service probes. Docker restart policies and a host-specific Pi-hole startup unit support recovery after reboot. Inventory collection currently runs on demand. |
| **IoT and SmartMail** | Planned ESP32 mailbox sensor and Mosquitto MQTT integration. |

## Dashboard Showcase

![Real capture of the AEGIS V9 Vault view with the Sovereign sidebar and navigation](docs/assets/screenshots/vault-v9.webp)

*AEGIS V9 in Obsidian mode. This crop of the live Vault view excludes browser chrome, hostnames and file data.*

Sovereign uses the original contour mark, an obsidian palette with restrained violet accents and editorial typography supported by monospaced telemetry. The interface also offers a Porcelain theme and system appearance. The animated relief in Overview and Core uses React Bits.

## System Architecture

![System architecture showing Tailscale HTTPS access, the Debian Docker host, probes, SQLite, incident replay, an independent observer and the planned ESP32 path](docs/assets/architecture.svg)

Tailscale Serve forwards private HTTPS traffic to Express on the ASUS loopback interface. The React client reads authenticated REST endpoints and receives live updates over WebSocket. Host-side probes record observations in SQLite. The dashboard collects host telemetry separately and reads the Docker and tailnet inventories from exported files.

The laboratory runs a restored Nextcloud stack separately from the primary installation. The analysis engine takes its recorded observations and action log as input. On the Windows PC, the observer writes a separate UTC-stamped CSV containing LAN TCP checks and an HTTPS check of the AEGIS login page.

## Custom Engineering

| AEGIS code | Responsibility |
| --- | --- |
| Sovereign React interface | Module navigation, theme persistence, command palette, status and history views, and side-by-side incident replay. |
| Express API and live channel | Authenticated data endpoints, WebSocket snapshots, cached Pi-hole queries, and Nextcloud WebDAV and activity reads. |
| Authentication | Password hashing with scrypt, login attempt throttling, bounded sessions and server-side logout. |
| Probes and collection | Nextcloud HTTP probe, MariaDB SQL probe, Pi-hole DNS check, Debian telemetry, and host-side snapshots of Docker, backups and the tailnet. |
| Experimental tooling | Replay engine, SQLite trial adapter, controlled MariaDB and Nextcloud fault scripts, regression tests and an independent PowerShell observer. |

Debian, Docker Compose, Nextcloud, MariaDB, Redis, Pi-hole, Portainer and Tailscale are third-party systems configured or integrated by the project. React Bits provides the topography component. AEGIS implements the surrounding interface, instrumentation, integration and analysis.

## Research and Experimental Validation

**Research question.** Can dependency-aware correlation reduce redundant incidents while preserving independently caused failures?

Both strategies replay the same observations. The live-trial analyser confirms changes after two consecutive readings and uses a five-second correlation window. The independent strategy reports per-service incidents. The correlated strategy can attach a symptom to a failing dependency within that window. The recorded interventions provide the reference for interpreting each result.

| Observed scenario | Independent | Correlated | Evidence |
| --- | ---: | ---: | --- |
| MariaDB stopped in the restored laboratory stack | 2 | 1 | Nextcloud returned HTTP 500 while MariaDB was unavailable. Both recovered after MariaDB restarted. |
| Nextcloud and MariaDB stopped separately in the laboratory stack | 2 | 2 | The Nextcloud probe observed a request failure and the analyser preserved separate incidents. |
| Controlled ASUS reboot | n/a | n/a | The independent Windows observer recorded 38.18 s from first failed to first successful LAN SSH probe and 33.14 s for HTTPS. A separate DNS query confirmed that Pi-hole recovered. |

The reboot durations are measured between completed probes. The observer samples sequentially at roughly five-second intervals, so the timings describe when recovery was observed. AEGIS has also verified Nextcloud backup extraction and an isolated restore with an accessible Nextcloud instance.

**Current limitation.** The trial adapter treats a Nextcloud HTTP 500 as a possible dependency symptom. HTTP 500 alone cannot establish cause. A live trial with an unrelated Nextcloud HTTP 500 overlapping a MariaDB outage is still pending. The unit suite covers an explicitly labelled local failure in a synthetic trace. Precision, false-grouping rates and analysis effort still require repeated trials.

## Security Architecture

| Boundary | Implemented measures |
| --- | --- |
| **Host and transport** | Debian administration through SSH with key authentication. The dashboard binds to host loopback and is reached via private Tailscale Serve HTTPS. |
| **Application** | A salted scrypt hash, a throttled login endpoint, 12-hour in-memory sessions and `Secure`, `HttpOnly`, `SameSite=Strict` cookies. API requests and WebSocket handshakes require a session. |
| **Service integrations** | Nextcloud and Pi-hole credentials are mounted read-only from private host files. The dashboard container runs as a non-root UID with dropped capabilities and reads exported Docker inventory. |
| **Recovery** | A Nextcloud archive was restored into a separate test stack. The Windows observer logs independently of the server. Automatic Pi-hole recovery was verified after reboot. |

The current application is a private, single-password prototype. Per-user permissions and an off-host backup workflow are planned.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Interface | React, TypeScript, Vite, CSS, React Bits |
| Application and data | Node.js 24, Express, WebSocket, SQLite, Node test runner |
| Host and services | Debian 13, systemd, Docker, Docker Compose, Nextcloud, MariaDB, Redis, Pi-hole, Portainer |
| Connectivity and observation | Tailscale Serve, SSH, PowerShell |
| Planned integration | ESP32, MQTT, Mosquitto |

## Repository Structure

| Path or pattern | Role |
| --- | --- |
| `dashboard/` | React frontend, Express backend, integration modules and original brand asset. |
| `Dockerfile.dashboard`, `package.json`, `tsconfig.json` | Dashboard build and runtime configuration. |
| `start-v9.sh`, `start-v*.sh` | V9 deployment and earlier dashboard launch scripts. |
| `probe-nextcloud.mjs`, `probe-mariadb.sh`, `aegis-mariadb-probe.*` | Probes and MariaDB systemd unit definitions. |
| `snapshot-core.sh`, `observador-externo.ps1` | Host inventory export and independent Windows observer. |
| `experiment.mjs`, `experiment.test.mjs`, `analisar-ensaio.mjs`, `ensaio-mariadb.sh` | Experiment engine, tests, trace analyser and laboratory workflow. |
| `SOVEREIGN.md`, `V8.md`, `V9.md`, `AI-LOG.md` | Design notes, release notes and the record of AI-assisted work. |
| `docs/assets/` | Publication assets and privacy-cropped capture. |

Live databases, logs, archives and deployment secrets belong to the host environment.

## Getting Started

### Run the reproducible experiment

Run this from the repository root with **Node.js 24**. No running services are required.

```bash
node --test experiment.test.mjs
node experiment.mjs
```

The second command replays a synthetic trace. For a recorded laboratory run with `observations.sqlite` and `actions.tsv` in the same directory, pass that directory to the analyser.

```bash
node analisar-ensaio.mjs /path/to/trial-directory
```

### Deploy the dashboard on a prepared host

The V9 launcher expects the Debian and Docker host layout used by AEGIS. It consumes the existing experiment directory and live probe data under `$HOME/aegis`. It also expects Nextcloud on host loopback port `8080` and the Pi-hole web API on loopback port `8082` for those integrations. It can prompt for the Pi-hole application password and the dashboard password. Vault credentials are optional.

Before running the script, check its host-specific paths and network defaults. Replace the example origin with your own tailnet URL and the example IP with the LAN address where Pi-hole listens.

```bash
AEGIS_ORIGIN='https://your-host.example.ts.net:8443' \
AEGIS_PIHOLE='192.0.2.10' \
bash start-v9.sh
```

With HTTPS enabled in your tailnet, forward the dashboard's loopback listener and verify the resulting private URL.

```bash
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8100
tailscale serve status
```

Open that URL from a device on the same tailnet and sign in. The Docker build retrieves npm dependencies and React Bits source. Docker inventory, backup archives and tailnet peers can be refreshed from the prepared host with `bash snapshot-core.sh`.

## Development Roadmap

| Status | Scope |
| --- | --- |
| **Implemented** | Sovereign V9 UI, authenticated dashboard and live channel, Core history, Shield DNS analytics, Vault file and activity endpoints, Link inventory and experiment replay. |
| **Validated** | Private V9 login and live data, Vault directory listing, Docker and tailnet inventory, Pi-hole filtering and reboot recovery, isolated Nextcloud restore, two controlled laboratory trials and the reboot observer. |
| **In development** | Repeated fault trials, independently caused HTTP 500 overlap, reproducible evidence package and clearer attribution metrics. |
| **Planned** | SmartMail via ESP32 and authenticated MQTT, multi-user access controls, automated inventory collection and off-host backup validation. |

## Academic and Professional Context

AEGIS is being developed for **Advanced Topics in Computing** (*Tópicos Avançados de Computação*) in the Informatics degree at the **University of Maia (UMAIA)**, with a specialisation in Cybersecurity. It is also an independent engineering project intended to evolve as a long-term platform and portfolio beyond the course.

---

<img src="docs/assets/aegis-logo.svg" width="40" alt="Original AEGIS contour mark">

**AEGIS Server · Sovereign**

*Own the infrastructure. Keep the evidence.*

---

## Infrastructure Evolution

AEGIS now supports real-world application hosting
alongside its private cloud and infrastructure dashboard.

### Hosted Applications

| Application | Purpose | Status |
|---|---|---|
| Rafaelvale.dev | Professional portfolio | Operational |
| Cherie Studio | Private business management | Operational |
| Nextcloud | Private cloud | Operational |

The hosting infrastructure combines Docker, Caddy,
Cloudflare Tunnel and layered security controls.

Private application data and production credentials
are intentionally excluded from this public repository.

### Next Development Milestone

The immediate priority is automated data protection
and validated disaster recovery, followed by advanced
security monitoring and centralized application management.

- [Web Hosting Infrastructure](infrastructure/web-hosting/README.md)
- [Development Roadmap](ROADMAP.md)

---

## V10 — Recovery & Infrastructure Resilience

AEGIS V10 expands the platform beyond infrastructure
monitoring into automated data protection and recovery.

### Recovery Control Center

- Dedicated RECOVERY dashboard module.
- Recovery status collection and publication.
- Backup freshness validation.
- Archive integrity status.
- External backup receipt validation.
- Failed backup detection.
- Privacy-aware recovery reports.

### Automated Data Protection

| Component | Schedule |
|---|---|
| Cherie Studio backup | Daily at 03:00 |
| Infrastructure backup | Daily at 04:00 |
| Recovery status publication | Every 15 minutes |

The recovery infrastructure includes Restic repositories,
systemd automation and backup mechanisms for:

- Application databases
- Infrastructure configurations
- Portainer
- Pi-hole
- Debian configuration

### Security and Isolation

V10 introduces an experimental dashboard isolation
implementation maintained separately from the main release.

Production credentials, backup archives, Restic repositories
and private application data are excluded from this repository.

### Validation

- Recovery unit tests: 4/4 passed.
- Gitleaks source scan: no leaks detected.
- Automated backup service results: successful.
- Dashboard V10: running on Debian 13.

Validation performed on December 16, 2026.

Complete disaster recovery coverage, independent storage
and periodic restore verification remain development priorities.
