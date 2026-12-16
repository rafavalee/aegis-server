# Security and deployment boundaries

Keep private reports, unredacted logs, live environment files and SSH material out of issues and commits. Report security issues privately to the maintainer. The repository is a reference deployment with host-specific examples. Review all privileged code and paths before use.

## Service review · 16 December 2026

| Service | Evidence | Follow-up |
| --- | --- | --- |
| MariaDB probe | Root-controlled scripts and restricted recorder container. New ready observations confirmed. | The host launcher still controls Docker. |
| Nextcloud probe | Non-root recorder, read-only root filesystem, dropped capabilities and fresh observations. | Host networking remains necessary in this layout. |
| Chérie backup | A constrained execution verified ten snapshots and restored checksummed files. V3 separately passed an isolated database rehearsal. | Verify scheduled execution, credentials and the independent V3 copy. |
| Pi-hole boot | Interface lookup and Docker inspection passed. Retry after 30 seconds configured. | Exercise Wi-Fi delay and timeout on a planned restart. |
| Portainer recovery | Legacy helper disabled without a pending restart. API returned 200. | Keep the capture timer disabled. Manual encrypted export remains the tested method. |
| Infrastructure backup | Seven helper hashes matched, integrity and retention preview passed, systemd restrictions installed. | Confirm full scheduled run. The privileged export and cleanup commands require separate review. |
| Recovery status | Strict filesystem protection, isolated network and privilege drop before report publication. Successful report after installation. | Verify freshness after scheduled retention. |
| Legacy Chérie | Four runs scheduled per day, private directory, unencrypted dumps and cluster globals. | Keep until an encrypted replacement matches the required coverage. |

## Other observations

SSH key authentication was enabled for the tested connection. Root and password login were disabled. Sampled dashboard and administration ports were unreachable from the tested LAN PC. Public application traffic and private administration use separate entry points. The Portainer container retains Docker socket access. Treat it as highly privileged.

Historical Gitleaks checks covered six commits and a separate 173-file Chérie sample. They do not certify this revision or excluded files. The historical Trivy scan of each updated Chérie image counted 27 high and one critical Debian finding, plus 36 high and one critical Node finding. None of those findings named sharp. Recheck applicability, build dependencies and patched versions before making broad security claims.

## Deployment rules

Keep the dashboard unprivileged and mount reports and credentials read-only. Keep Docker access outside the dashboard. Use an isolated rehearsal, an independent recovery point and a rollback procedure before production changes. Treat the files under history and the Portainer pilot as archival references. Never apply the infrastructure directory wholesale.
