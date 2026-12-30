"""Publica apenas contagens, estados e tempos. Sem acesso Docker."""
from pathlib import Path
import json, os, pwd, re, subprocess, tempfile, time
from datetime import datetime

def stamp(value):
    dt = datetime.fromisoformat(value)
    if not dt.tzinfo:
        raise ValueError()
    return int(dt.timestamp())

def state(v):
    return v if v in ('passed','partial','running','failed','error','interrupted') else 'unknown'

def number(v):
    return v if type(v) in (float,int) and 0<=v<=10**10 else None

def history(root):
    paths = sorted((p for p in root.iterdir() if re.fullmatch(r'\d{8}T\d{6}Z-[a-f0-9]{8}\.json', p.name)), reverse=True)
    records = []
    for path in paths[:30]:
        try:
            if path.is_symlink() or path.stat().st_size > 32768:
                raise ValueError()
            d = json.loads(path.read_bytes())
            if d['schema'] != 1 or d['scope'] != 'same-host-isolated':
                raise ValueError()
            tests = [d['tests'].get(k, {}) for k in ('nextcloud','cherie')]
            # Os ensaios mais recentes também cobrem estes. A ordem é fixa e o dashboard conta com ela.
            for k in ('immich','atmosphere'):
                if k not in d['tests']:break
                tests.append(d['tests'][k])
            records.append(dict(at=stamp(d['startedAt']), state=state(d['result']), seconds=number(d.get('elapsedSeconds')),
                                tests=[dict(state=state(t.get('result')),seconds=number(t.get('elapsedSeconds')),age=number(t.get('ageSecondsAtStart'))) for t in tests]))
        except (ValueError,TypeError,OSError,KeyError,AttributeError,OverflowError):
            records.append(None)
    return records

def unit(name):
    try:
        s = subprocess.check_output(['/usr/bin/systemctl','show','aegis-nextcloud-backup.'+name,
            '-p','LoadState,ActiveState,Result,ExecMainExitTimestampMonotonic'],timeout=8,text=True)
        return dict(x.split('=',1) for x in s.splitlines() if '=' in x)
    except (OSError,subprocess.SubprocessError):
        return {}

def schedule():
    t,s=unit('timer'),unit('service')
    active=t.get('ActiveState')=='active' if t.get('LoadState')=='loaded' else None
    result='unknown'
    if s.get('ActiveState')=='activating':
        result='running'
    elif s.get('ActiveState')=='failed':
        result='failed'
    elif s.get('Result')=='success' and s.get('ExecMainExitTimestampMonotonic','0').isdigit() and int(s.get('ExecMainExitTimestampMonotonic','0'))>0:
        result='passed'
    return active,result

def main():
    active,last=schedule()
    runs=history(Path('/var/lib/aegis-recovery-drills'))
    data=json.dumps(dict(at=int(time.time()),runs=runs,active=active,last=last),allow_nan=False)
    user=pwd.getpwnam('aegis')
    os.setgroups([])
    os.setgid(user.pw_gid)
    os.setuid(user.pw_uid)
    folder=Path(user.pw_dir)/'aegis/telemetry'
    with tempfile.NamedTemporaryFile(dir=folder,delete=False,mode='w') as f:
        f.write(data)
        os.fchmod(f.fileno(),0o600)
    os.replace(f.name,folder/'drills.json')
    print('Recovery · registos',len(runs),'· timer',active,'· serviço',last)

if __name__=='__main__':
    main()
