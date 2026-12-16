import hashlib, json, os, pwd, subprocess, sys, tarfile, tempfile, time
from pathlib import Path

NAME='portainer-portainer-1'
VOL='portainer_portainer_data'
STATE=Path('/var/lib/aegis-portainer')
MARK=STATE/'restart'
URL='https://127.0.0.1:9443/api/status'

def docker(*args,timeout=12):
    return subprocess.check_output(['/usr/bin/docker',*args],text=True,timeout=timeout).strip()

def status():
    # Unauthenticated loopback readiness check only. No credentials sent.
    raw=subprocess.check_output(['/usr/bin/curl','-q','--noproxy','*','-kfsS','--max-time','2',URL],timeout=4)
    d=json.loads(raw)
    if not d.get('InstanceID') or not d.get('Version'):
        raise ValueError('Missing API identity')
    return d['InstanceID'],d['Version']

def recover():
    if not MARK.exists():
        return
    cid=MARK.read_text().strip()
    if not cid or docker('inspect','-f','{{.Id}}',NAME)!=cid:
        raise RuntimeError('Container identity changed')
    if docker('inspect','-f','{{.State.Running}}',cid)!='true':
        docker('start',cid,timeout=40)
    for _ in range(25):
        try:
            result=status()
            MARK.unlink()
            return result
        except (ValueError,subprocess.SubprocessError):
            time.sleep(1)
    raise RuntimeError('Check Portainer API manually')

def capture(cid,folder,out):
    original=status()
    start=time.monotonic()
    MARK.write_text(cid)
    try:
        docker('stop','-t','20',cid,timeout=35)
        if docker('inspect','-f','{{.State.Status}} {{.State.ExitCode}}',cid)!='exited 0':
            raise RuntimeError('Unclean shutdown. No backup taken.')
        subprocess.run(['/usr/bin/tar','--numeric-owner','-cf',str(out),'-C',str(folder),'.'],check=True,timeout=30)
    finally:
        current=recover()
        print('Stop request to API ready: %.2f s'%(time.monotonic()-start),flush=True)
    if current!=original:
        raise RuntimeError('API identity changed')
    with tarfile.open(out) as tf:
        if not tf.getmember('./portainer.db').size:
            raise RuntimeError('Missing database')
    print('Portainer',original[1],'API OK. Archive bytes:',out.stat().st_size,flush=True)

def main():
    STATE.mkdir(mode=0o700,exist_ok=True)
    if sys.argv[1:]==['recover']:
        recover()
        return
    if MARK.exists():
        recover()
        raise RuntimeError('Previous run interrupted. Check logs before retrying.')
    user=pwd.getpwnam('aegis')
    repo=Path(user.pw_dir)/'aegis/recovery/infrastructure/daily-restic'
    key=Path('/etc/aegis-recovery/infrastructure.key').read_bytes()
    def restic(*args,stdout=None,stdin=subprocess.DEVNULL):
        fd=os.memfd_create('restic')
        try:
            os.fchmod(fd,0o400)
            os.fchown(fd,user.pw_uid,user.pw_gid)
            os.write(fd,key)
            os.lseek(fd,0,0)
            subprocess.run(['/usr/bin/restic','--no-cache','-r',str(repo),'--password-file',f'/proc/self/fd/{fd}',*args],
                pass_fds=(fd,),stdin=stdin,check=True,stdout=stdout,timeout=600,user=user.pw_uid,group=user.pw_gid,
                extra_groups=[],env={'HOME':user.pw_dir,'PATH':'/usr/bin:/bin'})
        finally:
            os.close(fd)
    restic('snapshots','--latest','1',stdout=subprocess.DEVNULL)
    obj=json.loads(docker('inspect',NAME))[0]
    mounts=[m for m in obj['Mounts'] if m['Destination']=='/data']
    folder=Path('/var/lib/docker/volumes')/VOL/'_data'
    if (not obj['Config']['Image'].startswith('portainer/portainer-ce:') or
        obj['State']['Status']!='running' or len(mounts)!=1 or mounts[0].get('Name')!=VOL or
        mounts[0]['Source']!=str(folder) or not (folder/'portainer.db').is_file()):
        raise RuntimeError('Unexpected Portainer deployment')
    if docker('ps','-q','--no-trunc','--filter','volume='+VOL)!=obj['Id']:
        raise RuntimeError('Volume not exclusive')
    with tempfile.TemporaryDirectory(dir='/run') as temp:
        dest=Path(temp)/'portainer.tar'
        capture(obj['Id'],folder,dest)
        with dest.open('rb') as f:
            expected=hashlib.file_digest(f,'sha256').digest()
        tag='portainer-'+os.urandom(8).hex()
        with dest.open('rb') as f:
            restic('backup','--stdin','--stdin-filename','portainer.tar','--tag','portainer-weekly','--tag',tag,stdin=f)
        with tempfile.TemporaryFile(dir=temp) as restored:
            restic('dump','--tag',tag,'latest','/portainer.tar',stdout=restored)
            restored.seek(0)
            if hashlib.file_digest(restored,'sha256').digest()!=expected:
                raise RuntimeError('Restore mismatch')
        print('PASS: Restic Portainer restore SHA-256 verified.')
if __name__=='__main__':
    os.umask(0o077)
    main()

