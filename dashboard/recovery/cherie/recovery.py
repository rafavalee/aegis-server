"""Read-only Chérie recovery probe. Emit only an allowlist of public metadata."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import time

EXPORT = Path("/var/lib/aegis-cherie-export")
UNIT = "aegis-cherie-backup"


def run(*args):
    return subprocess.check_output(args, text=True, timeout=90).strip()


def unit(name, fields):
    output = run("/usr/bin/systemctl", "show", UNIT + "." + name, "-p", fields)
    return dict(line.split("=", 1) for line in output.splitlines() if "=" in line)


def history(rows):
    items = []
    for row in rows:
        tags = row.get("tags") or []
        if "cherie-daily" not in tags:
            continue
        if not re.fullmatch("[a-f0-9]{64}", row["id"]):
            raise ValueError("Invalid snapshot ID")
        stamp = dt.datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
        items.append(dict(id=row["id"][:8], at=int(stamp.timestamp()), full="cherie-full" in tags))
    return sorted(items, key=lambda x: x["at"], reverse=True)


def inspect_export(folder):
    archive = folder / "cherie-latest.tar.gz"
    expected = (folder / "cherie-latest.sha256").read_text().strip().lower()
    before = archive.stat()
    with archive.open("rb") as source:
        actual = hashlib.file_digest(source, "sha256").hexdigest()
    after = archive.stat()
    if (before.st_ino, before.st_mtime_ns) != (after.st_ino, after.st_mtime_ns):
        raise ValueError("Archive changed during inspection")
    return dict(bytes=after.st_size, published=int(after.st_mtime), digest=actual,
                verified=bool(after.st_size and actual == expected))


def collect():
    service = unit("service", "ActiveState,Result,ExecMainExitTimestampMonotonic")
    timer = unit("timer", "ActiveState")
    if service["ActiveState"] in ("activating", "active", "deactivating"):
        raise ValueError("Backup running")
    rows = json.loads(run("/usr/bin/restic", "--no-lock", "--no-cache", "-r",
                          "/var/lib/aegis-cherie-backup/restic", "--password-file",
                          "/etc/aegis-recovery/cherie-restic.password", "snapshots", "--json"))
    snapshots = history(rows)
    archive = inspect_export(EXPORT)
    if unit("service", "ActiveState,Result,ExecMainExitTimestampMonotonic") != service:
        raise ValueError("Backup state changed")
    result = "unknown"
    if service["ActiveState"] == "failed" or service["Result"] != "success":
        result = "failed"
    elif int(service.get("ExecMainExitTimestampMonotonic") or 0) > 0:
        result = "success"
    return dict(measured=int(time.time()), timer=timer["ActiveState"] == "active",
                result=result, archive=archive, count=len(snapshots), snapshots=snapshots[:20])


if __name__ == "__main__":
    try:
        print(json.dumps(collect()))
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        sys.exit("Recovery probe unavailable (" + type(exc).__name__ + "). Retry after the backup.")
