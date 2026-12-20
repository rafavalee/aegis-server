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


FINISHED = "39f53479d3a045ac8e11786248231fbf"
ACCOUNTING = "ae8f7b866b0347b9af31fe1c80b127c0"


def previous_success(events, boot, archive, snapshots, now):
    """Newest first. Never search past a later job or ambiguous event."""
    if not snapshots or not archive["verified"] or not snapshots[0]["full"]:
        return None
    if not re.fullmatch("[0-9a-f]{32}", boot):
        return None
    last = now * 1_000_000
    previous = None
    for event in events:
        if event.get("_PID") != "1" or event.get("UNIT") != UNIT + ".service":
            return None
        other = event.get("_BOOT_ID")
        if not isinstance(other, str) or not re.fullmatch("[0-9a-f]{32}", other):
            return None
        if other == boot or (previous and previous != other):
            return None
        previous = other
        stamp = int(event["__REALTIME_TIMESTAMP"])
        if stamp > last:
            return None
        last = stamp
        if event.get("MESSAGE_ID") == ACCOUNTING and not event.get("JOB_TYPE") and not event.get("JOB_RESULT"):
            continue
        if (event.get("MESSAGE_ID"), event.get("JOB_TYPE"), event.get("JOB_RESULT")) != (FINISHED, "start", "done"):
            return None
        end = stamp // 1_000_000
        # The reference daily job runs at 03:00 local time. Revert to unknown
        # after a 15-minute grace period for the next scheduled execution.
        due = dt.datetime.fromtimestamp(now - 900).replace(hour=3, minute=0, second=0, microsecond=0)
        if due.timestamp() > now - 900:
            due -= dt.timedelta(days=1)
        if not due.timestamp() <= snapshots[0]["at"] <= archive["published"] <= end:
            return None
        if now - archive["published"] > 30 * 3600 or end - snapshots[0]["at"] > 900:
            return None
        return end
    return None


def journal_success(archive, snapshots):
    try:
        boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip().replace("-", "")
        raw = subprocess.check_output([
            "/usr/bin/journalctl", "--no-pager", "-r", "-n", "40", "-o", "json",
            "--output-fields=MESSAGE_ID,UNIT,JOB_RESULT,JOB_TYPE,_PID,_BOOT_ID",
            "_PID=1", "UNIT=" + UNIT + ".service"
        ], text=True, timeout=5, stderr=subprocess.DEVNULL)
        return previous_success((json.loads(line) for line in raw.splitlines()),
                                boot, archive, snapshots, time.time())
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        return None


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
    evidence = "systemd" if result != "unknown" else "none"
    finished = None
    if result == "unknown" and service["ActiveState"] == "inactive":
        finished = journal_success(archive, snapshots)
        if finished:
            if unit("service", "ActiveState,Result,ExecMainExitTimestampMonotonic") != service:
                raise ValueError("Backup state changed during journal check")
            result, evidence = "success", "journal_previous_boot"
    return dict(resultEvidence=evidence, previousFinished=finished, measured=int(time.time()), timer=timer["ActiveState"] == "active",
                result=result, archive=archive, count=len(snapshots), snapshots=snapshots[:20])


if __name__ == "__main__":
    try:
        print(json.dumps(collect()))
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        sys.exit("Recovery probe unavailable (" + type(exc).__name__ + "). Retry after the backup.")
