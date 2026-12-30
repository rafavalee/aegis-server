# Changelog

## 2026-12-30 · Accounts in the dashboard, change log, own health and copies for the PC

- Read-only accounts can be created, limited and removed in the dashboard, after typing the main password and second factor again. An account can be limited to chosen applications and sees nothing of the network.
- A change log says which account changed what, next to recoveries, decisions and new versions. It never stores the content.
- Core shows whether each AEGIS collector is on time. A silent collector counts as a problem.
- Each diagnosis shows the sequence of signals from Docker, DNS, network and applications, and which came first.
- The Vault creates folders and uses the tags of Nextcloud.
- Preferences, rules and applications can be exported and imported as one file. A bad file changes nothing.
- `recovery/pc` prepares encrypted copies of Nextcloud and Immich, and a PowerShell script brings them to a PC, checks them and keeps its own history.
- `wifi` turns off power saving on the server's Wi-Fi card and brings the link back when it drops. On 2026-12-30 the card lost the router at 20:37 and stayed offline until a reboot at 20:49.
- The audit recognises units written by the extension installer and accounts locked in MariaDB.
- Copies to the PC resume after a dropped connection and use at most 12 Mbit/s.
- `partilhas.sh` gives the public sharing gateway its own network, away from the database and Redis of Nextcloud. It compares the shared file before and after, and restores the networks if anything differs.
- `isolamento.py` tests from inside each container which databases it can reach. `experiments/autonomy/isolado.py` tests the recovery executor with real Docker and disposable containers.

## 2026-12-30 · Guided installer

- `instalar.py` asks what to install, shows the plan and runs one confirmed step at a time on a new Debian. It recognises what is already there and resumes after a failure. Tested against a simulated server, not yet on a new machine.
- `bases.sh` installs Docker, Pi-hole, Nextcloud, Portainer, the Nextcloud backup and the Pi-hole boot unit, and refuses when they exist.

## 2026-12-30 · Monthly restore drill, usual traffic and requests for help

- One command rehearses every backup: Nextcloud, Chérie, Immich and Atmosphere. It runs on the second day of each month and a failure reaches the daily Telegram summary. The dashboard shows the four results.
- Intelligence keeps the requests of each public site per hour and compares the last hour with the same hour on other days. It needs three days before it says anything.
- When Autonomy has a proposal, or an approved recovery fails, Telegram asks for a person with a fixed sentence. The command is never sent.
- The drill status reader has an installer.

## 2026-12-30 · Stricter backup check, public links, priorities and image fixes

- An outside review showed that `verify-state.py` accepted a copy whose required files were empty. It now opens each required database, checks its tables and that it has records, reads the certificate, the active version and the broker configuration, and requires Nexus devices when Nexus is installed. The case is a regression test.
- The Vault can close a public link or give it an end date. Shares with a person are never touched.
- A notice area can have priority and arrive during quiet hours. Planned maintenance still holds it.
- `atualizar.sh corrigir` applies system package fixes on top of an image whose publisher has not rebuilt it yet, with the same checks and way back.
- `base-root.sh` locks the MariaDB administrator that could enter from other containers. The review of databases ignores locked accounts.
- `nome-privado.sh` lets the server resolve its own private name.
- `arrumar-ramos.sh` updates the local main branch and stores old trial branches in a file before removing them.
- An image update asks for a new reading of available updates.
- Immich 4.0.1 installed, private to the tailnet, with a daily encrypted copy. Its installer now downloads one image at a time, because the registry refused several at once.

## 2026-12-30 · PDF preview, resource limits and Nextcloud restore drill

- The Vault opens PDF files inside the dashboard, without scripts or network access. Browsers without a reader keep only the download.
- When the session ends, the page returns to the login instead of showing empty panels.
- `limites.sh` gives each container a memory and process ceiling without restarting it, and can undo it.
- New restore drill for Nextcloud. It imports the last copy into a temporary database without network and checks every known file against the archive, by path and size.
- The check of the state backup also counts what it holds from Nexus.
- `atualizar.sh` copies the data of Portainer before updating it and puts it back when returning to the previous version.
- The recovery manual has the full Nextcloud sequence. Not yet rehearsed on another machine.

## 2026-12-30 · Clearer messages, accounts in the access log

- Telegram names the known services instead of showing a code, and a swap is one line: `Docker · Redis · reiniciado ou atualizado`. A container outside the fixed list still shows only a reference.
- A test container that lives less than three minutes no longer causes a message.
- A service that stops waits two minutes for its return before the message. A public site that stops answering keeps its own urgent notice.
- The access log says which account entered, left or lost its session. What was typed in a failed attempt is never stored.
- Database changes have a number and run once, whole or not at all. The previous version keeps working after a rollback.
- The Nextcloud updater misread the MariaDB version, so its protection against a new release line did nothing. Fixed before any update was made.
- New guide for lost access. The README states the plan for the licence.

## 2026-12-30 · Fixes from a full review in the browser

- Every page was used in a real browser against the server. No page failed and the console had no errors.
- Core showed a container list collected on 28 November. It now shows what is running, with version, image age and restarts.
- Saving a rule hid the recoveries for up to 30 seconds, and the confirmation never appeared.
- A recovery approved by a person was counted as solved without help.
- Two pages gave different answers about how long the disk lasts. Only the one that asks for 14 days of records remains.
- Names no longer cover each other on the network map with up to 18 devices. Choosing a device in the list brings its panel into view.
- Each deploy is listed once. Search results in the Vault show the folder. The choice of services to silence explains itself.
- `compose-diff.py` says what changed in a Compose file since a container was created, without showing values.

## 2026-12-30 · Dependencies, uptime and first controlled recovery

- First real recovery on the server: fault, detection, proposal, approval and confirmation, in 17 min 24 s. See `experiments/autonomy`.
- Intelligence shows what each service needs. When a base fails, the services above it appear as affected, with the likely origin.
- Intelligence shows how long each container was running, from one reading per minute.
- Autonomy and the notices list the recoveries that were made. The dashboard only reads that summary.
- New extensions: available image updates and certificate expiry. Neither downloads nor changes anything.
- `implantar.sh` can return to the previous version by itself, only when the command allows it. `limpar.sh` removes unused untagged images after showing them.
- `atualizar-nextcloud.sh` updates MariaDB and Nextcloud within the same release line, after a full verified copy. Tested with a simulated Docker, not yet used on the server.
- `atualizar.sh` finds services behind a Compose profile, such as the tunnel, and says why it stopped when a Compose file no longer opens. Before, it ended without a word.

## 2026-12-30 · Image updates with a way back

- First image scan on the server, with Trivy 0.69.3: 14 images, 26 critical findings counted per image, 16 of them with a fix. A finding does not prove that it can be exploited here.
- `infrastructure/platform/atualizar.sh` updates one container at a time, checks it and returns to the previous image if it fails. Databases and Nextcloud are left out. Tested with real containers in development, first used on the server with Redis.
- `bases.py` ran on the server. One point to review: MariaDB accepts root from other containers of its network. No database port is open outside the server.

## 2026-12-30 · Autonomy finds a stopped container

- The Docker inventory lists running containers only, so the rule for a site that stops answering refused to act when its container had stopped, which is the main case. It now looks in the changes of the last day, and still refuses when more than one name fits.
- `experiments/autonomy/ensaio.sh` stops the portfolio on purpose, waits for the proposal, asks for approval and measures each stage. Putting the site back is scheduled in systemd before the stop.

## 2026-12-30 · Calendar, contacts, notes and container DNS

- Nextcloud has Calendar 6.7.2, Contacts 8.10.2 and Notes 6.1.2. Sync with a phone is not confirmed yet.
- The first attempt failed because the Nextcloud container had no DNS. Docker had started it on 28 December before the Wi-Fi was ready, and it kept `127.0.0.1` as its only server. A restart fixed it.
- A boot service restarts Nextcloud only if it started without DNS, and the server report shows the state. Not yet seen working in a real boot.

## 2026-12-30 · Sessions, API v1 and reviews · Installed as a trial

- Shield, Access lists open sessions and can end the others.
- `/api/v1` is a stable address for every route, with the same permissions.
- Telegram notices can be silenced for one site or container. Urgent ones always pass.
- New extensions for link quality and log retention. The extension installer closes the network and the Docker socket unless they are asked for.
- `bases.py` reviews who can do what in the PostgreSQL and MariaDB containers. It reads account catalogues only.
- The dashboard's dependencies had no known vulnerabilities on this date, and CI now checks them.
- Accessibility: every page was checked in both themes and on a phone. Contrast in the light theme, keyboard access to tables and the temperature grid, and names for screen readers were fixed. The Overview no longer shows a green dot while it waits for data.
- Every page was opened with the server failing, silent, empty and answering with HTML. None breaks, and the Vault no longer shows a raw parsing error.
- Vault can send new files to an existing folder, up to 2 GiB each. It never replaces, moves or deletes one, and only the main account can do it.
- Charts share one style and two colours checked for colour blindness. Green now only means healthy. Memory, disk and temperature show the range where they vary, and pointing at the server history gives the value at that time.
- Architecture diagrams in `docs/ARCHITECTURE.md`.
- `personalizar.py` changes the site names in the dashboard, collectors and notices at once. A test keeps them equal.
- SQLite was measured with 400 days of invented data. Every query stays under 50 ms, and Autonomy uses an index.

## 2026-12-30 · Code that ran only on the server

- `infrastructure/host` holds the scripts and systemd units that were installed on the server and missing here: the Nextcloud backup, snapshot retention, service probes and two older Chérie jobs. They are copies of the installed files and contain no credentials.
- The audit no longer reports private files behind a closed folder, protected snapshots, or code that an installer in this repository writes.

## 2026-12-30 · Nexus, periods, maintenance and installable app · Installed as a trial

- V14.7 and V14.8: suggests duplicates and joins two addresses of one device by hand, guesses the device type, filters by state, source and type, explains how sure it is of each identity and lists router devices that were not seen. Devices with tracking on keep five weeks of hours to show a weekly routine and unusual hours.
- V15: hourly averages for 400 days, comparison of 7, 30 and 90 days, busy hours, availability per service, monthly report and CSV export. Slower answers, rising 5xx errors, container restarts and sudden disk use become suggestions. Incomplete site data has its own diagnosis.
- V17: maintenance mode, quiet hours, Telegram areas, delivery times, a global stop and hours for each rule. Urgent notices always pass. Autonomy still runs nothing.
- V18: pages load on demand, which cuts the first download from 154 to about 97 kB compressed. The app can be installed and says when there is no connection. It caches no private data.
- The network map has an upright layout for phones and no longer overlaps tailnet names. Reports open as a page that can be printed or saved as PDF.
- Security headers now include a content security policy. A stricter referrer policy broke the login form in a real browser and was changed before release.
- Vault searches by name, previews images and text, downloads files and lists older versions. It is still read-only, and only for the main account.
- The application portal shows the state of each application and the 30-day availability of the public sites, with favourites and a saved order.
- Capacity: disk forecast, growth of each database, Docker space and disk ageing, one reading per day. Maintenance can be planned, and a calendar gives due dates from what the server observed. Each deploy is compared with the hours before it.
- Pages can be turned off, and then their API stops answering. Site names used by the dashboard are in one file.
- Extensions: a documented JSON contract lets another collector show its state without giving it access to the dashboard. Example and installer included, not installed by the patch.
- Prepared, not installed by the patch: Immich 4.0.1 with encrypted backup and restore drill, Nextcloud calendar, contacts and notes, a terminal tool that runs one approved recovery action at a time, a read-only agent for other machines, and a Chérie database restore for a virtual machine.
- Core shows other machines when the fleet collector is installed. The portal shows Immich when it is running.
- Core shows what the dashboard itself uses. Tags create a draft release on GitHub. Accounts accept the profiles `convidado`, `familiar` and `tecnico`.
- A demonstration with invented data, integration tests that run in CI and a small load test.
- New guides: API, administration, privacy, incident response and contributing.
- The posture collector must be reinstalled to show versions and restarts. The patch does this.

## 2026-12-30 · Closing gaps from V1 to V13 · Installed

- Shield has a Server tab: disk space and health, accounts, SSH, firewall, address, Docker networks, ports open to the whole network, what each container can write to and the age of each credential. A root collector publishes names, counts and states only.
- Global search finds devices, containers, incidents and reports, not only pages. It uses data the page already receives and respects viewer accounts.
- Light calibration can use the current ESP32 reading as dark or bright.
- A restore drill rebuilds Atmosphere from the encrypted backup in a temporary folder: certificates, credentials, history and collector, with a real broker on loopback.
- The ESP32 firmware is compiled and exercised in tests with a simulated screen, button, sensor and clock. This proves its logic, not the wiring.
- The firewall script turns itself off after three minutes unless a second SSH session confirms it. The image scan never gives the scanner the Docker socket.
- A single read-only audit checks the server against the roadmap, runs the drill and the Python suites, and lists installed code that is not in Git.
- New guides: Atmosphere, credentials and rotation, and full recovery. The recovery guide marks which stages were rehearsed.

## 2026-12-30 · Backup of the active history

- The state backup now asks Docker which history folder the active dashboard has mounted. It used to pick the folder written last, which a running preview could win.
- If that folder cannot be identified, or has not been written for an hour, the backup fails and says so instead of saving the wrong history. Installed on 30 December.

## 2026-12-29 · Traffic peak limit

- A site needs at least 500 requests in 15 minutes, up from 100, before Shield reports a peak. On real data a single visit crossed the old limit.

## 2026-12-29 · V18 Reproducible installation, first slice · Experimental

- CLI 1.5.0 adds `aegis init`, which creates the first version on a new server. Until now the CLI could only start from a container of V11.5.5, so a rebuild was not possible. It can start from the history in a backup, and leaves nothing active if it fails.
- A read-only checker reports what a Debian server has, what is missing and the next step. It covers 25 components with their order, files, units and known gaps.
- The Docker inventory and the service probes have their own installers.
- On the running server, the checker found 23 of 25 components in place. One is a manual review and the other exposed a file name that differed from Git.
- Atmosphere has a first-time installer. It creates a new private CA, certificate and credentials on the server, so nothing secret is in Git. Tests start a real broker with the generated files and check what it accepts and refuses.
- Rehearsed on a clean Debian virtual machine: from GitHub and the PC backup to an active dashboard with its history in 5 min 13 s, excluding the Debian installation. See the [record](infrastructure/platform/ENSAIO.md).

## 2026-12-29 · V16 Viewer accounts and Nextcloud state · Experimental

- Read-only accounts with permission by area, created on the server terminal. The main account, its password and its second factor are unchanged.
- The server denies by default: these accounts cannot change anything, and a new route stays closed to them until it is assigned to an area. Vault and the notice centre belong to the main account only.
- Changing or removing an account takes effect on the next request. Each account can have its own second factor.
- Vault shows Nextcloud space, version, maintenance state, shares and public links without a password. Read only.

## 2026-12-29 · V17 Rules engine, notice centre and deployment check · Experimental

- Autonomy page: five rules decide what AEGIS would do about a failing site, tunnel, DNS filter, network collector or backup. **Simulation only.** The dashboard has no access to Docker or systemd and no code to run commands.
- A rule refuses to act on uncertain readings, a shared cause, an unclear container, a database or a daily limit, and waits after a restart or a change. Each rule can be switched off and its waiting time changed.
- Every decision is stored with the time the incident took to end without it. This record is what will show whether real execution is worth enabling.
- Notice centre in the top bar: incidents, simulated decisions, new devices and reports from the last seven days, with a read mark.
- CLI 1.4.0 adds `aegis verify [minutes]`. It observes the active version and recommends keep, review or roll back. It never rolls back by itself.

## 2026-12-29 · V15 Assisted diagnosis, memory and reports · Experimental

- Assisted diagnosis: incidents that start within five minutes are examined together. Each possible cause lists the evidence for and against, what it explains and read-only commands to check it. What nothing explains is listed as unexplained.
- Evidence comes from rules, container changes, server restarts and gaps in the measurements. Independent causes at the same time stay separate. These are ranked hypotheses, not proven causes, and their accuracy is not measured. The first real incidents exposed a wrong link between a dashboard update and a traffic peak on a public site, now corrected.
- Local memory of incidents for 90 days. Pairs that repeat at least three times, and more often than chance, are shown as happening together.
- Daily report from 7:00 and a weekly summary on Mondays, stored on the server for 90 days and never sent. Telegram still receives only identifiers and numbers.
- Local AI models remain out of scope for now.

## 2026-12-29 · V14.2 to V14.6 Nexus map, identity, timeline, analytics and Shield · Experimental

- V14.2: interactive map with the router at the centre of the home. Search, filters, zoom, pan, movable nodes, full screen and a side panel. Lines never claim cabling or traffic.
- V14.3: a manual name and trust level for each device. Discovery never changes them, and two windows cannot overwrite each other. A Tailscale peer or MQTT sensor can be joined to its physical device by hand, and separated again. Being online on Tailscale is never taken as being at home.
- V14.4: timeline of new devices, addresses and classification, with CSV and JSON export. Arrivals and departures are recorded only for devices where that is switched on, are kept for 7 days and are erased when it is switched off. A stopped collector never counts as a departure.
- V14.5: presence heat map by weekday and hour, daily averages and peaks, share of readings in which the server saw the router, and manufacturers. Only counts are stored, for 35 days. Internet use is not estimated, because there is no traffic source.
- V14.6: Shield notices for new unclassified devices, a stopped collector and devices marked as important that stop answering for an hour. The first day is a learning period for new devices. Telegram messages carry no device name.

## 2026-12-29 · V14.1 Nexus device inventory · Experimental

- Passive collector reads the ARP and NDP neighbours Debian already knows. One record per device joins it with Pi-hole, Tailscale and MQTT, and tells confirmed from estimated presence. An old ARP entry is never proof of presence.
- Router list imported by hand from a CSV, used for names and to show how many devices the server actually observes.
- Optional presence scan with `nmap -sn`, off by default. It asks who is present, checks no ports and refuses to run on another network.
- Device names come from the router through reverse DNS during the scan, so they update by themselves. The part of a name that repeats the MAC address is removed.
- Full MAC addresses stay on the server. Hourly presence is kept for two days.

## 2026-12-29 · V14.0 Base

- CLI 1.3.0 runs every Node suite of the revision before a deploy. 1.2.1 ran three of six.
- The daily Telegram report no longer includes room temperature or humidity. Atmosphere is independent of Telegram.

## 2026-12-29 · V14 New device notice · Experimental

- The daily Telegram summary counts devices that Pi-hole first saw in the last 24 hours. Only the number is sent. Devices that bypass Pi-hole are not counted, and a phone with a rotating private address can appear as new.

## 2026-12-29 · V16 Application portal · Experimental

- Applications panel on the Link page: public sites, and Pi-hole and Portainer through an SSH tunnel. No new ports are exposed.
- Network map: service names no longer overlap, up to 14 services are shown, and the server no longer appears as a LAN device.

## 2026-12-29 · V15 Explained correlation

- A grouped incident is shown as a hypothesis, and marked when the dependent service keeps failing more than 60 s after the cause recovered. Grouping counts are unchanged, including the documented false merge.

## 2026-12-29 · V17 Preventive maintenance · Experimental

- The daily Telegram summary adds read-only checks: newer kernel waiting for a reboot, pending security updates, failed services, system disk above 85% and MQTT certificate expiry. A check that cannot run is listed as not verified. Nothing is changed automatically.

## 2026-12-29 · V16 Second factor · Experimental

- Optional TOTP code on the dashboard login, switched with `infrastructure/security/mfa.py`. Codes cannot be reused and the failed attempt limit still applies.

## 2026-12-29 · V15 Daily report

- The daily Telegram summary adds unusual metrics, tailnet devices online and disk runway. Only fixed names and numbers are sent.

## 2026-12-29 · V13.9 Diagnostics

- ESP32 diagnostics on the Atmosphere page: signal, reception, sensor failures, boot time and gaps.
- `check_mqtt.py` confirms the broker refuses clear text, anonymous and wrong credentials.
- `reconnect.py` times the recovery after a broker restart and records state changes.

## 2026-12-29 · V15 Intelligence · Experimental

- Intelligence page: compares the last hour with the usual values, estimates disk runway, groups incidents that start close together, suggests checks and downloads a report. Local statistics and rules, no models.
- Network map on the Link page (V14 Nexus).

## 2026-12-29 · V14 Nexus · Experimental

- Presence history, 24-hour availability and new device marks for tailnet peers on the Link page.
- The older tailnet snapshot on the same page now says when it is out of date.
- Local network devices known to Pi-hole, without hardware addresses.
- CLI 1.2.1: cleanup after a deploy no longer fails when a temporary container disappears.

## 2026-12-29 · V13.9 Stability · Deployed

Recovery and operations:

- The daily encrypted backup now includes the active dashboard history, collector state, Atmosphere and Mosquitto configuration. A read-only restore on the same host verified 124 files and 5 SQLite databases.
- CLI 1.2.0: `aegis doctor` warns when Atmosphere stops or a scheduled backup fails.
- The Chérie backup no longer fails on a root-only local folder. This was fixed directly on the host and in the repository.

Collector and dashboard (`a5e9e9b`):

- The collector survives an invalid settings file and no longer overwrites a newer device configuration.
- The dashboard hides error details, accepts clock-edge history requests and reports an offline ESP32 as having no signal.
- CI runs the Python tests. The overlapping failure trial is recorded with its trace.

## 2026-12-29 · V13.5 to V13.8 Atmosphere

- Bedroom telemetry and history (V13.5), trends, hourly heatmap and CSV export (V13.6).
- Local comfort analysis and nightly report (V13.7).
- Authenticated ESP32 controls with settings confirmed over MQTT (V13.8).

## 2026-12-21 to 22 · Shield and recovery

- Shield Intelligence and perimeter analytics, Telegram notifications and daily digest.
- Passive SSH, sudo, dashboard and Tailscale access monitoring.
- Recovery drill history, backup ages and scheduler evidence.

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
