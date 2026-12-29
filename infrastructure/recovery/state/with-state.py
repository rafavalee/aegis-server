import os
import runpy
import shutil
from pathlib import Path

debian = runpy.run_path(str(Path(__file__).with_name("with-debian.py")))

def stage(home, payload):
    databases = debian["stage"](home, payload)
    destination = payload / "services" / "state"
    destination.mkdir(parents=True)
    shutil.copyfile("/run/aegis-state-export/state.tar.gz", destination / "state.tar.gz")
    return databases

if __name__ == "__main__":
    os.umask(0o077)
    home = Path.home()
    debian["pihole"]["daily"]["capture"](home, home / "aegis/recovery/infrastructure",
                                         Path(os.environ["CREDENTIALS_DIRECTORY"]) / "restic.key", stage)
