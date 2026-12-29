![AEGIS Server Sovereign banner with the original AEGIS mark and a violet topographic field](docs/assets/hero.svg)

# AEGIS Server

**Private infrastructure, in view.** A self-hosted dashboard for observing a private server, accessing its services and investigating how failures propagate across them.

**V13.9 deployed with early V14 to V17 features · CLI 1.2.1** &nbsp; / &nbsp; **Validated on Debian 13** &nbsp; / &nbsp; **Research prototype**

[Overview](#project-overview) · [Capabilities](#platform-capabilities) · [Showcase](#dashboard-showcase) · [Architecture](#system-architecture) · [Research](#research-and-experimental-validation) · [Getting started](#getting-started)

[Engineering review](docs/STATUS.md) · [Roadmap](ROADMAP.md) · [Shield rules](docs/SHIELD.md) · [Recovery](docs/RECOVERY.md) · [Service audit](SECURITY.md)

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
| **Access control** | A password with an optional authenticator code protects the dashboard, its API and WebSocket. Access is private HTTPS through Tailscale Serve. See [the second factor guide](infrastructure/security/README.md). |
| **Infrastructure automation** | systemd schedules host-side service probes. Docker restart policies and a host-specific Pi-hole startup unit support recovery after reboot. Inventory collection currently runs on demand. |
| **Atmosphere (IoT)** | An ESP32 sends indoor temperature, humidity and relative light over MQTT with TLS. The dashboard keeps history, shows comfort analysis, exports CSV and changes device settings with confirmation from the firmware. |
| **Notifications** | Shield can send incident alerts and a daily digest through Telegram. The digest adds unusual metrics, tailnet presence and preventive maintenance checks. |
| **Network view (experimental)** | Link records tailnet presence history, lists devices seen by Pi-hole and draws a map with the sensor and running containers. Devices that bypass Pi-hole are not listed. |
| **Local analysis (experimental)** | Intelligence compares the last hour with usual values, estimates disk runway, groups incidents that start close together and exports a report. It uses statistics and rules, with no AI models. |
| **Application access (experimental)** | Link gathers the public sites and reaches Pi-hole and Portainer through an SSH tunnel, without exposing new ports. |

[Release status](docs/STATUS.md) separates what runs on the server from what exists only in the repository.

## Shield and Perimeter

Shield tracks DNS filtering, backup results, container configuration changes and Cloudflare tunnel status. A background collector records incidents in SQLite. Operators can acknowledge an incident and add investigation notes.

Perimeter checks each public service separately. The sharing gateway deliberately returns 404 at its root. A successful root check leaves document delivery untested. Cloudflare security events are sampled by zone and can include subdomains.

[Deployment and rollback evidence](docs/DEPLOYMENT.md) · [Shield history](docs/SHIELD.md)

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

**Current limitation.** The trial adapter treats a Nextcloud HTTP 500 as a possible dependency symptom. HTTP 500 alone cannot establish cause. An independent HTTP 500 overlapped a MariaDB outage in the 3 December lab trial. Replayed on 29 December, the correlated strategy reported one incident for two known causes, a false merge. The independent strategy reported two. This is one trial with a simulated HTTP fault. [Trace and scripts](experiments/overlap/README.md). Precision, false-grouping rates and analysis effort still require repeated trials.

## Security Architecture

| Boundary | Implemented measures |
| --- | --- |
| **Host and transport** | Debian administration through SSH with key authentication. The dashboard binds to host loopback and is reached via private Tailscale Serve HTTPS. |
| **Application** | A salted scrypt hash, an optional time-based second factor with code reuse refused, a throttled login endpoint, 12-hour in-memory sessions and `Secure`, `HttpOnly`, `SameSite=Strict` cookies. API requests and WebSocket handshakes require a session. |
| **Service integrations** | Nextcloud and Pi-hole credentials are mounted read-only from private host files. The dashboard container runs as a non-root UID with dropped capabilities and reads exported Docker inventory. |
| **Recovery** | A Nextcloud archive was restored into a separate test stack. The Windows observer logs independently of the server. Automatic Pi-hole recovery was verified after reboot. |

The current application is a private, single-user prototype. Encrypted backups reach a separate PC. Per-user access and off-site recovery remain open.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Interface | React, TypeScript, Vite, CSS, React Bits |
| Application and data | Node.js 24, Express, WebSocket, SQLite, Node test runner |
| Host and services | Debian 13, systemd, Docker, Docker Compose, Nextcloud, MariaDB, Redis, Pi-hole, Portainer |
| Connectivity and observation | Tailscale Serve, SSH, PowerShell |
| Indoor sensing | ESP32, MQTT over TLS, Mosquitto, Python |


## Getting Started

From the repository root, use Node.js 24 and npm. The tests and replay run locally with synthetic inputs.

```bash
cd dashboard
npm test
node experiment.mjs
# Python tests: run in each folder that holds a test_*.py file
python3 -m unittest discover -p "test_*.py"
npm ci --no-audit --no-fund
npm run build
```

The first build fetches React Bits Topography and its licence. SHA-256 checks cover all three inputs. Keep verified local copies to rebuild without fetching those files again. If upstream changes, review the source and licence before updating hashes. Node dependencies and the base image also need to be available.

For a recorded trial, run `node analisar-ensaio.mjs /path/to/trial-directory` from dashboard with the SQLite observations and action log together. Never commit live traces.

### Prepared host only

Read the [CLI operator guide](docs/DEPLOYMENT.md) before launching anything. See also the [V10 deployment notes](dashboard/V10.md). Production data, host credentials, deployment archives, the private Chérie application and the Windows observer logs are excluded. The build alone does not provision a server.

## Repository map

| Path | Purpose |
| --- | --- |
| dashboard/ | React and Express application, replay engine, lockfile and tests |
| infrastructure/ | Host-specific examples, unit definitions and recovery tools |
| scripts/monitoring/ | Host probes |
| experiments/ | Earlier isolation and controlled fault exercises |
| docs/ | Engineering evidence, operational limits and Shield specification |
| history/ | Archived dashboard versions, excluded from current release validation |

## Development roadmap

The [roadmap](ROADMAP.md) lists the stability work in V13.9, the first features of V14 to V17 and what remains up to V18. See the [changelog](CHANGELOG.md) for the release history.

**AEGIS Server · Sovereign**

*Own the infrastructure. Keep the evidence.*
