![AEGIS Server Sovereign banner with the original AEGIS mark and a violet topographic field](docs/assets/hero.svg)

# AEGIS Server

**Private infrastructure, in view.** One self-hosted dashboard for a home server: its services, its network, its security and the evidence behind every failure.

**V18 in trial · CLI 1.5.0** &nbsp; / &nbsp; **Runs on Debian 13** &nbsp; / &nbsp; **Research prototype**

[Showcase](#dashboard-showcase) · [Capabilities](#platform-capabilities) · [Architecture](#system-architecture) · [Research](#research-and-experimental-validation) · [Security](#security-architecture) · [Getting started](#getting-started)

[Engineering review](docs/STATUS.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Shield rules](docs/SHIELD.md) · [Recovery](docs/RECOVERY.md) · [Demo](demo/README.md) · [Architecture](docs/ARCHITECTURE.md) · [Administration](docs/ADMIN.md) · [API](docs/API.md) · [Extensions](infrastructure/extensions/README.md) · [Other machines](infrastructure/fleet/README.md) · [Controlled recovery](infrastructure/autonomy/README.md) · [Immich](infrastructure/immich/README.md) · [Privacy](docs/PRIVACY.md) · [Security review](docs/SECURITY-REVIEW.md) · [Incident response](docs/INCIDENT-RESPONSE.md) · [Contributing](CONTRIBUTING.md) · [Recovery manual](docs/RECOVERY-MANUAL.md) · [Credentials](docs/CREDENTIALS.md) · [Lost access](docs/ACCESS-RECOVERY.md) · [Service audit](SECURITY.md)

![AEGIS Overview with the topographic relief, the module cards and live server telemetry](docs/assets/screenshots/overview-v14.webp)

## Project Overview

A browser can tell you that a cloud service is unavailable. AEGIS brings together the evidence needed to ask a more useful question. **What failed first, and which symptoms belong to the same incident?**

The project runs on a repurposed ASUS laptop with an Intel Core i5, 8 GB of RAM and a 480 GB SSD. Nextcloud, Pi-hole and Tailscale provide the underlying services. AEGIS measures them, presents their data in one interface and replays controlled failures against two detection strategies. A separate Windows observer records loss of reachability when the host itself is offline.

Three rules guide the design:

- **Say what is known.** Confirmed, estimated and missing data look different. A stopped collector never reads as good news.
- **Keep it private.** The dashboard is reached only over the private network, and network alerts never name a device.
- **Leave a way back.** Every deployment is tested in isolation first and keeps the previous version ready.

## Dashboard Showcase

### Nexus: the home network

![Nexus map with example devices around the router, the server, its services and a detail panel](docs/assets/screenshots/nexus-demo-v14.webp)

*Example data. The interface is real, the devices are invented.*

Nexus joins ARP, NDP, Pi-hole, Tailscale, MQTT and an optional presence scan into one inventory. Each device has a manual name, a trust level and a presence state. A timeline, presence analysis and Shield notices build on the same records. See [how discovery works and what it cannot see](infrastructure/nexus/README.md).

| Core: host telemetry and recovery | Atmosphere: indoor sensing |
| --- | --- |
| ![Core with CPU, memory, disk and temperature history](docs/assets/screenshots/core-v14.webp) | ![Atmosphere with temperature, humidity, light and comfort analysis](docs/assets/screenshots/atmosphere-v14.webp) |
| **Intelligence: unusual values and suggestions** | **Trials: what failed first?** |
| ![Intelligence comparing the last hour with usual values](docs/assets/screenshots/intelligence-v14.webp) | ![Incident replay comparing independent detection with dependency correlation](docs/assets/screenshots/trials-v14.webp) |

### Autonomy: decide before acting

![Autonomy page with five recovery rules, their waiting times and the record of simulated decisions](docs/assets/screenshots/autonomy-v17.webp)

The rules engine shows what AEGIS would do about a failure, and why it would hold back. The dashboard cannot execute anything. A separate terminal tool runs one approved action at a time. On 30 December it recovered a public site that had been stopped on purpose: [each stage was timed](experiments/autonomy/README.md).

### Shield: incidents and evidence

![Shield incident history and the time of the last valid reading from each source](docs/assets/screenshots/shield-v14.webp)

*Shield: seven days of incidents and the last valid reading from each source. Captures of the running server on 29 December 2026, cropped, with identifiers removed.*

Sovereign uses the original contour mark, an obsidian palette with restrained violet accents and editorial typography supported by monospaced telemetry. The interface is in Portuguese and also offers a Porcelain theme and system appearance. The animated relief uses React Bits.

## Platform Capabilities

| Module | What it does |
| --- | --- |
| **Overview and Core** | Live CPU, memory, storage, uptime and CPU temperature, with one-hour, 24-hour and seven-day history that leaves gaps visible. Service probes, Docker inventory and recovery exercises. |
| **Shield** | Follows DNS filtering, backups, container configuration, public sites, Cloudflare tunnels, SSH and web access. Records incidents that can be acknowledged and annotated. |
| **Link and Nexus** *(experimental)* | Interactive map and inventory of the home network, manual names and trust, timeline with export, and presence analysis. Also opens public sites, and Pi-hole and Portainer through an SSH tunnel. |
| **Atmosphere** | An ESP32 sends indoor temperature, humidity and relative light over MQTT with TLS. History, comfort analysis, CSV export and device settings confirmed by the firmware. |
| **Intelligence** *(experimental)* | Compares the last hour with usual values, shows which service depends on which and learns the usual traffic of each site by hour. Assisted diagnosis ranks possible causes with evidence for and against, and read-only commands to check them. Daily and weekly reports stay on the server. Statistics and rules, with no AI models. |
| **Autonomy** | Five recovery rules with waiting times, daily limits and reasons to hold back. The dashboard only proposes. A separate terminal tool runs one action at a time, after a person types the name of the target. [First real recovery: 17 min 24 s](experiments/autonomy/README.md). |
| **Vault** | Browses, searches and previews Nextcloud files, PDF included, adds new files without ever replacing one, creates folders, uses Nextcloud tags, and closes public links or gives them an end date. Immich keeps the photos, private to the tailnet. |
| **Trials** | Replays laboratory failures with independent detection and dependency correlation, side by side. |
| **Notifications** | A notice centre in the dashboard. Telegram incident alerts and a daily digest with unusual host metrics, tailnet presence and preventive maintenance checks, never room measurements or device names. Quiet hours, priority areas, planned maintenance, and a request for help when a recovery needs approval. |
| **Accounts** | One main account with an optional second factor, and optional read-only accounts limited to chosen areas and applications. A change log says which account changed what. |
| **Operations** | A command line tool that tests each revision, checks it in a preview, copies the databases, switches and can roll back. `aegis verify` then watches the new version and recommends keeping it or not. A monthly drill restores every backup in isolation. |

[Release status](docs/STATUS.md) separates what was verified on the server from what still needs observation.

## System Architecture

![System architecture showing Tailscale HTTPS access, the Debian Docker host, probes, SQLite, incident replay, an independent observer and the ESP32 sensing path](docs/assets/architecture.svg)

Tailscale Serve forwards private HTTPS traffic to Express on the ASUS loopback interface. The React client reads authenticated REST endpoints and receives live updates over WebSocket. Host-side probes record observations in SQLite. The dashboard collects host telemetry separately and reads the Docker, network and tailnet inventories from files exported by small systemd collectors, so it never holds the Docker socket or network privileges.

The laboratory runs a restored Nextcloud stack separately from the primary installation. The analysis engine takes its recorded observations and action log as input. On the Windows PC, the observer writes a separate UTC-stamped CSV containing LAN TCP checks and an HTTPS check of the AEGIS login page.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Interface | React, TypeScript, Vite, CSS, React Bits |
| Application and data | Node.js 24, Express, WebSocket, SQLite, Node test runner |
| Host and services | Debian 13, systemd, Docker, Docker Compose, Nextcloud, MariaDB, Redis, Pi-hole, Portainer |
| Connectivity and observation | Tailscale Serve, SSH, PowerShell |
| Indoor sensing | ESP32, MQTT over TLS, Mosquitto, Python |

## Custom Engineering

| AEGIS code | Responsibility |
| --- | --- |
| Sovereign React interface | Module navigation, theme persistence, command palette, network map, status and history views, and side-by-side incident replay. |
| Express API and live channel | Authenticated data endpoints, WebSocket snapshots, cached Pi-hole queries, and Nextcloud WebDAV and activity reads. |
| Authentication | Password hashing with scrypt, optional time-based codes, login throttling, bounded sessions and server-side logout. |
| Incident ledger | Shield rules, episode tracking, operator notes and sources that can be uncertain without closing an incident. |
| Probes and collectors | Service probes, Debian telemetry, Docker and perimeter snapshots, the MQTT collector and the Nexus network collector. |
| Deployment and recovery | The `aegis` tool, encrypted state backup, restore exercises and a Windows observer. |
| Experimental tooling | Replay engine, trial adapter, controlled fault scripts and regression tests. |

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
| **Application** | Optional read-only accounts limited by area, denied by default. A salted scrypt hash, an optional time-based second factor with code reuse refused, a throttled login endpoint, 12-hour in-memory sessions and `Secure`, `HttpOnly`, `SameSite=Strict` cookies. API requests and WebSocket handshakes require a session. |
| **Service integrations** | Nextcloud and Pi-hole credentials are mounted read-only from private host files. The dashboard container runs as a non-root UID with dropped capabilities and reads exported Docker inventory. |
| **Recovery** | A Nextcloud archive was restored into a separate test stack. The Windows observer logs independently of the server. Automatic Pi-hole recovery was verified after reboot. |

The current application is a private prototype with one main account and optional read-only accounts. Encrypted backups of Chérie, the infrastructure, Nextcloud and Immich reach a separate PC in the same house. On 30 December the last copies of Nextcloud, Chérie, Immich and Atmosphere were restored in isolation on the server in 65 s. Off-site recovery remains open.

The server depends on its Wi-Fi card. On 30 December it lost the network for about 12 minutes and took the public sites with it. A watchdog now tries to bring the link back, and moving to cable is the lasting fix.

## Avaliação de TAC · M2

Tudo corre num computador com [Node.js 24](https://nodejs.org), sem servidor e com dados fictícios. A primeira compilação precisa de internet.

```bash
cd dashboard
npm ci
npm run build
cd ..
node demo/start.mjs                       # abre http://localhost:8460 com a palavra-passe do terminal
```

| Caso | Repetir | Resultado |
| --- | --- | --- |
| Normal | `node --no-warnings demo/smoke.mjs` | 25 verificações de integração |
| Falha | `cd dashboard` e `node experiment.mjs` | Três incidentes separados, dois depois da correlação |
| Limite | `cd dashboard` e `node --test experiment.test.mjs` | Conserva o ensaio em que a correlação juntou duas causas |
| Recuperação | [Registo do ensaio no servidor](experiments/autonomy/README.md) | Só se repete num servidor instalado |

A nota técnica está em [`relatorio/`](relatorio/README.md). O percurso de um incidente começa em `dashboard/edge.py`, passa por `dashboard/dashboard/shield-store.mjs` e termina em `dashboard/dashboard/diagnose.mjs`.

## Getting Started

**On a new Debian 13 server:** `python3 -I -B infrastructure/platform/instalar.py` asks what you want and [guides the installation step by step](infrastructure/platform/README.md). Not yet rehearsed on a new machine.

**On any computer, without a server:** `node demo/start.mjs` opens the interface [with invented data](demo/README.md).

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
| relatorio/ | LaTeX source of the TAC M2 technical note, in Portuguese |
| history/ | Archived dashboard versions, excluded from current release validation |

## Development roadmap

The [roadmap](ROADMAP.md) covers the V13.9 stability work, the V14 network features, diagnosis (V15), accounts (V16), autonomy in simulation (V17) and what remains up to V18.

**AEGIS Server · Sovereign**

*Own the infrastructure. Keep the evidence.*

## Licence

There is no licence yet, on purpose. Until AEGIS is stable, the code can be read here but not reused.

It will then be released under an open licence, together with an installer. A project about not depending on subscriptions should not end up closed.
