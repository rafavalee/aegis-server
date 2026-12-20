# Recovery examples

Start with the [recovery record](../../docs/RECOVERY.md). These files document a particular host. They are not an installation sequence. In particular, leave the retired Portainer pilot disabled.

- cherie/backup-v3.sh requires the reference PostgreSQL containers, private project files, prepared export directories and an existing encrypted Restic repository. The service expects the reviewed script at /usr/local/sbin/aegis-cherie-backup. Never run it against an unknown database.
- cherie/verify-v3.sh reads current permissions and restores data into an isolated PostgreSQL container. Review SQL and resource limits first. The comparison prints aggregate counts and may show schema names on differences.
- The systemd drop-ins in ../systemd/ illustrate the deployed restrictions. The two probe units expect root-owned scripts under /usr/local/libexec/aegis. Install the recorder there under the name probe-nextcloud.mjs. Review paths and identities before using examples.
- preview.py reads an offline JSON file with four keys. Use items from Restic snapshots JSON, groups from forget dry-run JSON grouped by host, pins as an array of unique milestone ID prefixes and tag as the common class tag. Run python3 -I preview.py sample.json locally. Keep input private. This utility only prints candidate IDs.
- The production retention installer, secrets and deployment-specific milestone lists are deliberately excluded. Never apply the preview output as shell input.
