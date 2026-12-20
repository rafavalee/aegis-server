import os
import runpy
import shutil
from pathlib import Path

pihole = runpy.run_path(str(Path(__file__).with_name("with-pihole.py")))

def stage(home, payload):
    databases = pihole["capture_with_pihole"](home, payload)
    destination = payload / "services" / "debian"
    destination.mkdir(parents=True)
    shutil.copyfile("/run/aegis-debian-export/debian.tar.gz", destination / "debian.tar.gz")
    relative = Path("aegis/telemetry-isolation-test/host.sqlite")
    active_history = home / relative
    if not active_history.is_file():
        raise FileNotFoundError(active_history)
    recovered_history = payload / "home" / relative
    recovered_history.parent.mkdir(parents=True, exist_ok=True)
    pihole["daily"]["pilot"]["sqlite_copy"](active_history, recovered_history)
    databases.append(relative)
    return databases

if __name__ == "__main__":
    os.umask(0o077)
    home = Path.home()
    pihole["daily"]["capture"](home, home / "aegis/recovery/infrastructure",
                              Path(os.environ["CREDENTIALS_DIRECTORY"]) / "restic.key", stage)
