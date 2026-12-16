"""Run only from the root-owned installation directory."""
import json
import os
import pwd
import runpy
import tempfile
from pathlib import Path

probe = runpy.run_path(str(Path(__file__).with_name("recovery.py")))
report = probe["collect"]()
# Drop all administrative privileges before accessing user-owned telemetry.
account = pwd.getpwnam("aegis")
os.setgroups([])
os.setgid(account.pw_gid)
os.setuid(account.pw_uid)
directory = Path(account.pw_dir) / "aegis" / "telemetry"
with tempfile.NamedTemporaryFile(mode="w", dir=directory, prefix=".recovery.", delete=False) as temp:
    try:
        json.dump(report, temp)
        temp.flush()
        os.fsync(temp.fileno())
        os.replace(temp.name, directory / "recovery.json")
    finally:
        Path(temp.name).unlink(missing_ok=True)
print("Recovery updated. Snapshots:", report["count"], "SHA-256:", report["archive"]["verified"])
