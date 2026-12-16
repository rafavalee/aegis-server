"""AEGIS application pilot. Run as the owner, never as root."""
from pathlib import Path
import tempfile, sqlite3, shutil, subprocess, hashlib, os, time, sys

def sqlite_copy(src, dst):
    deadline = time.monotonic()+60
    def progress(*args):
        if time.monotonic()>deadline:
            raise TimeoutError(src.name)
    source=sqlite3.connect(src.resolve().as_uri()+'?mode=ro', uri=True, timeout=5)
    try:
        target=sqlite3.connect(dst)
        try:
            source.backup(target,pages=128,progress=progress,sleep=0.1)
            target.execute('PRAGMA journal_mode=DELETE').fetchone()
            if target.execute('PRAGMA integrity_check').fetchall()!=[('ok',)]:
                raise ValueError('SQLite integrity check failed')
        finally:
            target.close()
    finally:
        source.close()

def stage(home,out):
    base=home/'aegis'
    dbs=[]
    def copy(p,rel):
        if p.is_symlink() or not p.is_file():
            raise ValueError('Expected regular file: '+str(rel))
        if p.name.endswith(('-wal','-shm','-journal')):
            return
        dest=out/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        if p.suffix in ('.sqlite','.sqlite3','.db'):
            sqlite_copy(p,dest)
            dbs.append(rel)
        else:
            before=p.stat()
            shutil.copy2(p,dest)
            after=p.stat()
            if (before.st_ino,before.st_mtime_ns)!=(after.st_ino,after.st_mtime_ns):
                raise ValueError('File changed during capture: '+str(rel))
    for root in ('aegis/dashboard-v9','aegis/dashboard-v10','aegis/ensaios','aegis/pihole','aegis/portainer','.config/aegis'):
        folder=home/root
        if folder.is_symlink() or not folder.is_dir():
            raise ValueError(root)
        for directory,dirs,files in os.walk(folder,onerror=lambda e:sys.exit(str(e))):
            dirs[:]=[d for d in dirs if d not in ('node_modules','.git','dist','.cache')]
            for d in dirs:
                if (Path(directory)/d).is_symlink():
                    raise ValueError('Unexpected directory link')
            for name in files:
                p=Path(directory)/name
                copy(p,Path('home')/p.relative_to(home))
    for rel in ('aegis/telemetry/host.sqlite','aegis/telemetry/preview-v10.sqlite','aegis/monitoring/data/observations.sqlite','probe-nextcloud.mjs'):
        copy(home/rel,Path('home')/rel)
    for p in (Path('/usr/local/libexec/aegis/probe-mariadb.sh'),Path('/usr/local/lib/aegis-recovery/recovery.py'),Path('/usr/local/lib/aegis-recovery/publish-recovery.py')):
        copy(p,Path('system')/p.relative_to('/'))
    for unit in ('aegis-mariadb-probe','aegis-nextcloud-probe','aegis-pihole-boot','aegis-recovery-status','aegis-cherie-backup'):
        for ext in (['service'] if unit=='aegis-pihole-boot' else ['service','timer']):
            name=unit+'.'+ext
            text=subprocess.check_output(['systemctl','cat',name],timeout=10)
            (out/'system'/name).write_bytes(text)
    for rel in ('aegis/dashboard-v9/start-v9.sh','aegis/dashboard-v10/start-v10.sh','aegis/portainer/compose.yaml','aegis/pihole/compose.yaml','.config/aegis/aegis.hash','.config/aegis/pihole.password','.config/aegis/nextcloud.credentials'):
        if not (out/'home'/rel).stat().st_size:
            raise ValueError(rel)
    return dbs

def manifest(root):
    result={}
    for p in root.rglob('*'):
        if p.is_file():
            with p.open('rb') as f:
                result[p.relative_to(root)]=hashlib.file_digest(f,'sha256').hexdigest()
    return result

def main():
    if os.getuid()==0 or sys.version_info<(3,11):
        sys.exit('Use the aegis account and Python 3.11+')
    if any(k.startswith('RESTIC_') for k in os.environ):
        sys.exit('Start with a clean Restic environment')
    os.umask(0o077)
    home=Path.home()
    parent=home/'aegis/recovery/infrastructure'
    parent.mkdir(parents=True,exist_ok=True)
    repo=parent/'pilot-restic'
    def restic(*args):
        subprocess.run(['restic','-r',str(repo),*args],check=True)
    if not repo.exists():
        restic('init')
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        root=Path(tmp)
        src=root/'payload'
        src.mkdir()
        dbs=stage(home,src)
        expected=manifest(src)
        print('SQLite copies:',len(dbs),'Files:',len(expected),flush=True)
        os.chdir(root)
        try:
            tag='infra-'+os.urandom(8).hex()
            restic('backup','--tag',tag,'payload')
            restic('check','--read-data')
            restic('restore','latest','--tag',tag,'--target','restored')
            restored=root/'restored/payload'
            if manifest(restored)!=expected:
                raise ValueError('Restore mismatch')
            print('PASS: all restored files match SHA-256. Repository:',repo)
        finally:
            os.chdir(home)

if __name__=='__main__':
    main()
