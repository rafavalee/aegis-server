# Recovery evidence and operating limits

| Job | Local schedule on the reference host | Contents |
| --- | --- | --- |
| Chérie V3 | 03:00 | PostgreSQL custom dump, role definitions without password hashes, deployment archive, metadata and checksums |
| Infrastructure | 04:00 | Dashboard source, SQLite copies, reports, experiments, Debian configuration and Pi-hole export |
| Recovery Status | Every 15 minutes | Chérie publication, integrity and snapshot summary |
| Windows transfers | 20:00 and 20:15 | Separate encrypted Chérie and infrastructure archives with receipts |
| Legacy Chérie | 00:00, 06:00, 12:00, 18:00 | Local database and globals while migration is assessed |

Deployment archives can hold application secrets. Debian exports can contain network credentials. Keep encrypted copies and recovery passwords in separate locations. The Windows PC is a second device at the same site. No external storage or off-site replica is assumed.

## Evidence ladder

1. **Integrity.** The PC copy of infrastructure passed a full Restic read. Scheduled transfers and receipts were observed on 14 and 15 December.
2. **Data.** The Chérie V3 rehearsal imported roles and data from one encrypted snapshot on a disposable PostgreSQL instance. All 2,092 selected effective permissions matched. The test switched roles in an administrative session. Application login using recreated credentials remains a separate check.
3. **Application.** An earlier PC archive supported a Chérie Studio and catalogue reconstruction. The dashboard was rebuilt without Docker layer cache from a server-side Restic snapshot and validated on a temporary private route. Temporary route and container were removed. The production login still returned 200.
4. **Infrastructure.** Seven Pi-hole configuration tables matched after isolated import. Portainer settings were restored from a password-protected export. Debian configuration was captured. A clean-host recovery, full historical data replay and public route reconstruction remain open.

## Retention and rollback

Production runs retention after successful publication. It combines three recent, seven daily, four weekly and six monthly points per host, plus protected milestones. The initial simulation retained seven of twelve Chérie snapshots and seven of eight infrastructure snapshots. Installation deleted none. Confirm the first scheduled cleanup in the journal and verify protected IDs after pruning. The exported archive precedes cleanup.

Private milestone IDs and deletion hooks stay outside this public tree. The public preview utility consumes synthetic or sanitised policy output and cannot prune a repository. Never infer recoverability from a checksum alone.

## Rehearsal checklist

Identify one snapshot and record its age. Verify the archive and select a disposable host with no public routes. Restore files to a private staging directory. Review scripts and SQL before executing them. Recreate credentials separately. Restore roles before the database, then compare effective access and sign in with test accounts. Rebuild the dashboard, check every module and confirm read-only reports. Record start, first useful response, validation time and data age. Tear down only the test resources. Keep the existing deployment and verified copies until acceptance.
