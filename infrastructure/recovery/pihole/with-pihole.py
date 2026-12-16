import os
import runpy
import shutil
from pathlib import Path

lib = Path(__file__).parent
daily = runpy.run_path(str(lib / "daily.py"))

def capture_with_pihole(home, payload):
    databases = daily["pilot"]["stage"](home, payload)
    destination = payload / "services" / "pihole"
    destination.mkdir(parents=True)
    shutil.copyfile("/run/aegis-pihole-export/teleporter.zip", destination / "teleporter.zip")
    return databases

if __name__ == "__main__":
    os.umask(0o077)
    home = Path.home()
    daily["capture"](home, home / "aegis/recovery/infrastructure",
                     Path(os.environ["CREDENTIALS_DIRECTORY"]) / "restic.key", capture_with_pihole)
