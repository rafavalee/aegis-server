"""Host only. No raw inspect output on disk or in logs."""
import json, os, re, subprocess, tempfile, time
from pathlib import Path

def project(c):
    host=c['HostConfig']
    user=c['Config']['User'].split(':')[0]
    socket=any(m.get('Source','').endswith('/docker.sock') or
               m.get('Destination','').endswith('/docker.sock') for m in c['Mounts'])
    return dict(name=c['Name'].lstrip('/'), privileged=host['Privileged'],
                socket=socket,readonly=host['ReadonlyRootfs'],
                network=host['NetworkMode'] if host['NetworkMode'] in ('host','none') else 'other',
                user='default' if not user else 'root' if user in ('0','root') else 'custom',
                restart=host['RestartPolicy']['Name'] or 'no')

def docker(*args):
    return subprocess.check_output(['/usr/bin/docker',*args],timeout=15,stderr=subprocess.DEVNULL,text=True)

def collect():
    def ids():
        return sorted(docker('ps','--no-trunc','-q').split())
    before=ids()
    if not 0<len(before)<=128 or not all(re.fullmatch('[a-f0-9]{64}',v) for v in before):
        raise ValueError()
    items=json.loads(docker('container','inspect',*before))
    if sorted(x['Id'] for x in items)!=before or ids()!=before:
        raise ValueError()
    return dict(at=int(time.time()),items=sorted(map(project,items),key=lambda r:r['name']))

if __name__=='__main__':
    dest=Path('/var/lib/aegis-shield')
    try:
        report=collect()
        with tempfile.NamedTemporaryFile(mode='w',dir=dest,delete=False) as f:
            json.dump(report,f)
            os.fchown(f.fileno(),0,1000)
            os.fchmod(f.fileno(),0o640)
        os.replace(f.name,dest/'docker.json')
    except Exception:
        raise SystemExit('Docker snapshot unavailable')
