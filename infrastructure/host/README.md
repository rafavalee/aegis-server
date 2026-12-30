# Files installed on the server

Exact copies of scripts and systemd units that run on the server and had no other place in this repository. The folders follow the installed paths, so `usr/local/sbin/x` is `/usr/local/sbin/x`.

| File | Role |
| --- | --- |
| `aegis-nextcloud-backup` | Daily Nextcloud copy at 05:15 UTC: database and files, in maintenance mode, checked by SHA-256. Keeps the last 7 automatic copies. Not encrypted and on the same disk. |
| `retention.py` | Runs after the Chérie and infrastructure backups. Protects five named snapshots and any tagged `milestone`. |
| `probe-mariadb*.sh`, `aegis-*-probe*` | Service readiness checks used by the trials. The `hardened` versions are the ones in use. |
| `aegis-cherie-backup-v1` | Replaced by `infrastructure/recovery/cherie/backup-v3.sh`. Kept for history. |
| `cherie-backup.sh` | Older database dump every six hours, kept 30 days. Not encrypted. Still active. |

A power cut during the Nextcloud backup can leave Nextcloud in maintenance mode. To leave it: `docker exec -u www-data nextcloud-app-1 php occ maintenance:mode --off`.

The snapshot identifiers in `retention.py` belong to this server. Change them before using it elsewhere. The Pi-hole boot unit is in `infrastructure/systemd` with an example address.
