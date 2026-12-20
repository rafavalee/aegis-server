# Shield

See [V11.5.5 deployment evidence](DEPLOYMENT.md) for the current host. The sections below document successive increments.

## First increment · Historical behaviour

The existing Shield page shows Pi-hole statistics. The new panel evaluates aggregate DNS and Chérie recovery signals while the page is open. It adds no privileged endpoint, external notifications, Docker access or persistent event store.

| Rule | Trigger | Response |
| --- | --- | --- |
| dns.unknown | Missing or invalid filter state, over 90 seconds old or over 60 seconds ahead | Verify collection before interpreting traffic |
| dns.disabled | Fresh disabled state | Confirm an intentional pause |
| backup.unknown | Missing or invalid report, over one hour old or clock mismatch | Check Recovery Status |
| backup.hash | Archive verification failed | Verify the manifest before restoration |
| backup.failed | Last service run failed | Inspect the service journal |
| backup.result | Unknown service result | Obtain execution evidence |
| backup.timer | Timer inactive | Verify schedule |
| backup.age | Publication older than 30 hours | Check publication history |
| backup.coverage | Latest snapshot missing the full-deployment flag | Verify deployment files in Restic |

DNS uses the existing 15-second poll. Recovery uses the authenticated summary every minute. A 15-second clock refresh expires stale data. Missing inputs suppress current-state claims for that source. The full flag describes deployment coverage, not the presence of roles. The rules omit domains, client identifiers, raw logs and digests. A warning is an observation requiring review.

## Acceptance

Run the dashboard tests. On an isolated instance, verify both themes and narrow layouts. Use synthetic API responses to check disabled filtering, mismatched checksums, a missing source and recovery. Confirm urgent findings appear before review items and stale inputs do not display a healthy result. Do not pause household DNS for this demonstration.

## Next increment

Keep incident history separate from raw observations. Start with a stable source and rule key, first and last observation times, count, severity, state and resolution note. Deduplicate consecutive failures. A missing reading should remain unknown until a valid reading arrives. Require explicit evidence before linking independent events. Replay the overlapping-failure trial before enabling automatic grouping or notifications.

## V11.1 preview · session history

The panel now tracks active and uncertain findings plus the 20 most recent closures in memory. Counts use distinct source timestamps, not browser ticks. Source loss is displayed in the live summary. It cannot close an existing episode, and an unknown backup result cannot clear a failed execution. A closure records when the rule stopped firing, not proof of recovery. The timeline resets when the panel unmounts. No browser storage, new endpoint, socket access or automatic correlation. Persistent history remains pending.

Run npm test and npm run build in dashboard with Node 24. Test the preview before promoting it.

## V11.2 preview · server collector

Start with Node 24 and AEGIS_SHIELD_DB pointing at a private, persistent SQLite file distinct from the host samples. Use one process per directory. The supplied ASUS preview script reuses the 11 read-only inputs of V11.1, starts a separate container on loopback 8105 and sets restart unless-stopped. Configure private Tailscale Serve 8447 separately. Keep the others intact until acceptance. Disable this preview with docker stop aegis-dashboard-v11-2-preview. Keep the history folder outside Git.

The worker starts immediately and polls 30 seconds after each completed cycle, independent of browser sessions. It requests Pi-hole blocking state and reads the local Chérie report; the underlying report still updates separately. No DNS queries, client addresses, digests or credentials enter SQLite. The store is a bounded checkpoint of open and uncertain episodes plus 20 closures, not a forensic log. Source gaps appear in the live summary; they do not prove restoration. Unobserved intervals during downtime cannot be reconstructed. Duration uses source timestamps. Data survives container recreation with the same mount, not disk loss.

GET /api/shield/incidents requires dashboard authentication. Missing or stale collector state returns 503. The panel clearly marks session fallback. Verify the server label and timestamps, check both themes and test restarts using synthetic data. No change to production DNS or backup settings is required.

## V11.3 preview · case management

From the V11.2 branch run bash dashboard/preview-v113.sh. The ASUS script uses V11.2 mounts and copies just shield.sqlite once via SQLite backup into a new private directory. It will not overwrite a V11.3 database. The live instances diverge after copying. Each polls separately. Preview uses 8106 loopback and private HTTPS 8448. Keep V11.2 available. Stop the new instance with docker stop aegis-dashboard-v11-3-preview. If enabled, remove only its route with sudo tailscale serve --https=8448 off.

Overview and Incidentes use the authenticated server ledger. A missing feed is an alert, not an automatically confirmed failure. When the server cannot be reached the UI flags stale values and suspends actions. DNS loads detailed queries only on its tab. No local browser incident fallback in this version.

A random UUID identifies each occurrence. Acknowledgement does not close it. Notes accept 500 characters, up to 12 per occurrence. Each episode stores up to 50 automatic transitions. User actions are separate. A single shared dashboard account cannot attribute actions to individual operators. Notes are local unencrypted SQLite data visible to authenticated dashboard users. Avoid personal information and secrets. History is still bounded to open episodes and the latest 20 closed episodes, including their notes. No immutable audit log. Resolution time is observed, not an estimate of actual downtime. Filtered JSON omits note bodies and uses Unix seconds for event times. Older episodes imported from V11.2 only have reconstructable initial and current states.

Validation: run npm test and npm run build on Node 24. Use synthetic inputs for transitions. Verify a note survives restarting a test instance, a repeat acknowledgement conflicts, and another origin cannot post. Do not interrupt production filtering for a demo.

## V11.4 preview · Docker
Run bash dashboard/preview-v114.sh on the reference ASUS (UID/GID 1000). It installs a root systemd collector and timer, copies V11.3 Shield data once, and runs an independent preview at loopback 8107, private Serve port 8449. No Docker socket in the dashboard. The root helper requires Docker access; review it before installation. It only lists running containers and projects their configuration. It does not publish credentials, mount paths, IPs, labels or image names. Container names remain visible. Review direct docker.sock mounts, including Portainer, and privileged mode. This is not a full audit of effective privileges or alternative ways to reach Docker.

The first sample establishes a reference. Check changes to the projected fields and membership (last 50 changes by container name). A missing or >180 second old report leaves existing Docker episodes uncertain. A stopped container disappears from the running set; closure means only that the condition is no longer observed. Duration is sampled. Do not treat absence as proof of remediation. The existing limit of 20 closed episodes still applies.
Rollback after enabling Serve: sudo tailscale serve --https=8449 off, sudo docker stop aegis-dashboard-v11-4-preview, sudo systemctl disable --now aegis-shield-docker.timer. Files and SQLite history remain on disk. V11.3 stays on 8448.

## V11.5 Perimeter · managed Cloudflare routes

Run bash dashboard/setup-perimeter.sh interactively as aegis. Use Account ID and a dedicated account-scoped Cloudflare Tunnel Read token. Rotate with --rotate. The worker runs as aegis via systemd LoadCredential every five minutes. It reads remote ingress configurations, matching exact hostnames only. No raw configs, origin URLs or tokens are written to the report. Aliases are truncated hashes, not tunnel IDs. Local configuration and wildcard-only mappings cannot be verified. No DNS, HTTP availability, traffic analytics or WAF telemetry is inferred. Limit under 50 tunnels. Stale after 12 minutes. One finding per affected tunnel. A removed mapping is not proof of recovery.

Run bash dashboard/preview-v115.sh once after checking the collector. Private Serve 8450 to loopback 8108. The dashboard reads only the report directory. V11.4 remains independent. Rollback: stop aegis-dashboard-v11-5-preview, remove only Serve port 8450, disable --now aegis-perimeter.timer and revoke its dedicated token.

## V11.5.4 · Perimeter

A preview parte da V11.5 e preserva o coletor de túneis. Executar
`bash preview-v1154.sh` no diretório dashboard. O processo pede os Zone IDs
do portefólio e da Chérie e um token separado com leitura de Analytics
limitada às duas zonas. Para substituir os dados usar
`bash setup-edge.sh --rotate`. O dashboard recebe apenas o diretório de
relatórios agregados em modo de leitura. As credenciais ficam no servidor.

A cada cinco minutos, o serviço consulta os três endereços por HTTPS sem
seguir redirecionamentos. Espera 200 no portefólio e na loja e 404 na raiz
das partilhas. O tempo inclui a ligação e termina nos cabeçalhos. Uma
resposta esperada não valida o conteúdo da página nem a entrega do PDF.
Duas falhas consecutivas com intervalo até 12 minutos geram um incidente.
Uma recolha com mais de 12 minutos deixa de confirmar o estado.

A Cloudflare fornece estimativas por endereço e ações de segurança por zona.
A janela termina cinco minutos antes do último intervalo completo. Se a API
recusar a consulta, o painel indica a indisponibilidade e mantém as sondas.
O SQLite conserva sete dias. O gráfico mostra até 24 horas de janelas móveis
de 15 minutos. Um pico requer pelo menos 100 pedidos e três vezes a mediana
de pelo menos quatro janelas anteriores sem sobreposição nas últimas 24 horas.
Cinco ou mais respostas 5xx em 15 minutos e pelo menos 10% dos pedidos
também geram um aviso. A ausência de dados não confirma recuperação.

Para voltar à V11.5, usar a porta 8450, retirar a rota com
`sudo tailscale serve --https=8451 off`, parar a nova preview com
`sudo docker stop aegis-dashboard-v11-5-4-preview` e suspender a recolha com
`sudo systemctl disable --now aegis-edge.timer`. Os históricos das previews
são independentes a partir da cópia inicial. As credenciais permanecem no
servidor até serem removidas e o token pode ser revogado na Cloudflare.
