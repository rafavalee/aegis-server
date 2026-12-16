import os, sys, runpy, subprocess, tempfile, tarfile, hashlib, json
from pathlib import Path
from datetime import datetime, timezone

pilot=runpy.run_path(str(Path(__file__).with_name('infrastructure-pilot.py')))

def capture(home, parent, password, stage=pilot['stage']):
    repo=parent/'daily-restic'
    if not (repo/'config').is_file():
        raise RuntimeError('Daily repository missing')
    out=parent/'export'
    out.mkdir(mode=0o700,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        work=Path(tmp).resolve()
        def restic(*args):
            subprocess.run(['restic','--no-cache','-r',str(repo),'--password-file',str(password),*args],
                           cwd=work,check=True,stdin=subprocess.DEVNULL)
        src=work/'payload'
        src.mkdir()
        dbs=stage(home,src)
        if len(dbs)<3:
            raise RuntimeError('Missing required databases')
        expected=pilot['manifest'](src)
        tag='infra-'+os.urandom(8).hex()
        restic('backup','--tag','infra-daily','--tag',tag,'payload')
        restic('check','--read-data')
        restic('restore','latest','--tag',tag,'--target','restored')
        if pilot['manifest'](work/'restored/payload')!=expected:
            raise RuntimeError('Restored payload failed verification')
        name='infrastructure-latest'
        archive=work/(name+'.tar.gz')
        with tarfile.open(archive,'w:gz',compresslevel=1) as tar:
            tar.add(repo,arcname='daily-restic')
        with archive.open('rb') as stream:
            digest=hashlib.file_digest(stream,'sha256').hexdigest()
        checksum=work/(name+'.sha256')
        checksum.write_text(digest+'\n',encoding='ascii')
        report=work/'status.json'
        report.write_text(json.dumps(dict(verifiedAt=datetime.now(timezone.utc).isoformat(),
            digest=digest,files=len(expected),databases=len(dbs),size=archive.stat().st_size,tag=tag)))
        for file in (archive,checksum,report):
            os.replace(file,out/file.name)
        print('PASS: encrypted archive published. SQLite:',len(dbs),'Files:',len(expected))

if __name__=='__main__':
    os.umask(0o077)
    home=Path.home()
    if os.getuid()==0 or sys.version_info<(3,11):
        sys.exit('Run as aegis with Python 3.11+')
    capture(home,home/'aegis/recovery/infrastructure',Path(os.environ['CREDENTIALS_DIRECTORY'])/'restic.key')
