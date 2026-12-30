"""AEGIS retention. Install with sudo python3 -I retention.py install."""
import os, sys, json, re, subprocess, shutil, tempfile
from pathlib import Path

TARGET = Path('/usr/local/lib/aegis-infrastructure/retention.py')
ROOT = Path('/var/lib/aegis-cherie-backup')
DATA = Path('/home/aegis/aegis/recovery/infrastructure')
CONFIG = {
 'cherie': (ROOT/'restic', 'cherie-daily', ['54a95e76','2ea24ca7']),
 'infrastructure': (DATA/'daily-restic','infra-daily',['858ad31b','afc387aa','e0f66d81'])
}
POLICY = ['--group-by','host','--keep-last','3','--keep-daily','7','--keep-weekly','4','--keep-monthly','6']
def require(ok,msg):
    if not ok:
        raise RuntimeError(msg)

def select(items,groups,pins,tag):
    ids={s['id'] for s in items}
    require(len(ids)==len(items) and all(re.fullmatch('[a-f0-9]{64}',x) for x in ids),'Invalid inventory')
    require(len(groups)==1 and len({s['hostname'] for s in items})==1,'Unexpected host groups')
    require(all(tag in (s.get('tags') or []) for s in items),'Unexpected snapshot class')
    protected={s['id'] for s in items if 'milestone' in s['tags']}
    for prefix in pins:
        match=[x for x in ids if x.startswith(prefix)]
        require(len(match)==1,'Missing or ambiguous milestone '+prefix)
        protected.add(match[0])
    keep,remove=[{s['id'] for s in groups[0].get(k) or []} for k in ('keep','remove')]
    require(not keep & remove and keep|remove==ids,'Inconsistent dry run')
    require(len(keep)>=min(3,len(ids)) and max(items,key=lambda s:s['time'])['id'] in keep,'Latest recovery point at risk')
    return sorted(remove-protected)

def run(cmd,pins,tag,apply):
    def read(*args):
        return json.loads(subprocess.check_output([*cmd,*args,'--json']))
    items=read('snapshots')
    before={s['id'] for s in items}
    remove=select(items,read('forget','--dry-run',*POLICY),pins,tag)
    print(tag,'total',len(items),'keep',len(items)-len(remove),'remove',[x[:8] for x in remove],flush=True)
    if apply and remove:
        require(before=={s['id'] for s in read('snapshots')},'Repository changed')
        subprocess.run([*cmd,'forget',*remove],check=True)
        require(before-set(remove)=={s['id'] for s in read('snapshots')},'Unexpected retained IDs')
        subprocess.run([*cmd,'prune'],check=True)
        subprocess.run([*cmd,'check','--read-data'],check=True)
    print('PASS',tag,'automatic retention' if apply else 'dry run',flush=True)

def unit(k):
    return 'aegis-'+k+'-backup.service'

def drop(k):
    return Path('/etc/systemd/system')/(unit(k)+'.d')/'95-aegis-retention.conf'

def body(k):
    return f'[Service]\nExecStartPost=/usr/bin/python3 -I {TARGET} apply {k}\n'

def install():
    require(os.geteuid()==0,'Use sudo')
    require(not os.path.lexists(TARGET),'Already installed')
    for p in (TARGET.parent,*TARGET.parent.parents):
        require(not p.is_symlink() and p.stat().st_uid==0 and not p.stat().st_mode & 0o022,'Unsafe directory')
    for k in CONFIG:
        require(not os.path.lexists(drop(k)),'Drop-in already exists')
        subprocess.run(['systemctl','is-active','--quiet',unit(k).replace('.service','.timer')],check=True)
        require(subprocess.check_output(['systemctl','show','-p','ActiveState','--value',unit(k)],text=True).strip()=='inactive','Backup busy')
    made=[]
    try:
        with TARGET.open('xb') as f:
            made.append(TARGET)
            f.write(Path(__file__).read_bytes())
        TARGET.chmod(0o644)
        for k in CONFIG:
            cmd=['/usr/bin/python3','-I',str(TARGET),'preview',k]
            if k=='infrastructure':
                cmd=['systemd-run','--wait','--collect','--pipe','-p','User=aegis','-p','LoadCredential=restic.key:/etc/aegis-recovery/infrastructure.key',*cmd]
            subprocess.run(cmd,check=True)
        for k in CONFIG:
            p=drop(k)
            p.parent.mkdir(exist_ok=True,mode=0o755)
            require(not p.parent.is_symlink() and p.parent.stat().st_uid==0 and not p.parent.stat().st_mode & 0o022,'Unsafe drop-in directory')
            with p.open('x') as f:
                made.append(p)
                f.write(body(k))
            p.chmod(0o644)
        subprocess.run(['systemctl','daemon-reload'],check=True)
        for k in CONFIG:
            require(str(TARGET)+' apply '+k in subprocess.check_output(['systemctl','show','--value','-p','ExecStartPost',unit(k)],text=True),'Hook missing')
    except BaseException:
        for p in reversed(made):
            p.unlink(missing_ok=True)
        subprocess.run(['systemctl','daemon-reload'])
        raise
    print('PASS: retention installed, no snapshots deleted during installation.')

if __name__=='__main__':
    os.umask(0o022)
    if sys.argv[1:]==['install']:
        install()
    else:
        mode,k=sys.argv[1:]
        require(mode in ('preview','apply'),'Invalid mode')
        repo,tag,pins=CONFIG[k]
        key=Path('/etc/aegis-recovery/cherie-restic.password') if k=='cherie' else Path(os.environ['CREDENTIALS_DIRECTORY'])/'restic.key'
        run(['/usr/bin/restic','--no-cache','-r',str(repo),'--password-file',str(key)],pins,tag,mode=='apply')