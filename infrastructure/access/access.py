"""One-minute passive collector. Never persist raw journal or peer payloads."""
import hashlib,hmac,json,os,secrets,subprocess,tempfile,time
from pathlib import Path
ROOT=Path('/var/lib/aegis-access')
PUBLIC=Path('/var/lib/aegis-edge/public/access.json')

def save(dest,data):
    with tempfile.NamedTemporaryFile('w',dir=dest.parent,delete=False) as f:
        json.dump(data,f,separators=(',',':'))
    os.replace(f.name,dest)

def classify(d):
    app=d.get('_COMM')
    msg=d.get('MESSAGE')
    if not isinstance(msg,str) or d.get('_UID')!='0':return
    if app in ('sshd','sshd-session','sshd-auth'):
        if msg.startswith('Accepted '):return 'sshOK'
        if msg.startswith('Failed '):return 'sshFail'
        if msg.startswith('pam_unix(sshd:session): session closed'):return 'sshEnd'
    if app=='sudo':
        if msg.startswith('pam_unix(sudo:session): session opened'):return 'sudoOpen'
        if msg.startswith('pam_unix(sudo:session): session closed'):return 'sudoEnd'
        if msg.startswith('pam_unix(sudo:auth): authentication failure'):return 'sudoFail'

def journal(now):
    cmd=['/usr/bin/journalctl','--system','--no-pager','--reverse','-n','5001',
         '--since=@'+str(now-86400),'-o','json','--output-fields=_UID,_COMM,MESSAGE',
         '_COMM=sshd','_COMM=sshd-session','_COMM=sshd-auth','_COMM=sudo']
    events=[]
    i=-1
    with subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as p:
        try:
            for i,line in enumerate(p.stdout):
                if i>=5000:break
                d=json.loads(line)
                k=classify(d)
                at=int(d['__REALTIME_TIMESTAMP'])//1000000
                if k and now-86400<=at<=now:events.append([at,k])
        finally:
            p.stdout.close()
            if p.wait(timeout=4):raise ValueError()
    return dict(events=events[:100],partial=i>=5000,
                totals={k:sum(v==k for t,v in events) for k in ('sshOK','sshFail','sudoOpen','sudoFail')},
                recent=sum(v=='sshFail' and t>now-600 for t,v in events))

def devices(data,now,old):
    pool=data.get('Peer')
    if data.get('BackendState')!='Running' or not isinstance(pool,dict) or len(pool)>512:raise ValueError()
    key=old['key'] if old else secrets.token_hex(32)
    known={} if old is None else {k:v for k,v in old['known'].items() if v[1]>=now-30*86400}
    peers=[]
    for p in pool.values():
        stable=p.get('ID')
        if not isinstance(stable,str) or not stable or type(p.get('Online'))!=bool:raise ValueError()
        ref=hmac.new(bytes.fromhex(key),stable.encode(),hashlib.sha256).hexdigest()[:12]
        first,_,new=known.get(ref,[now,now,old is not None])
        known[ref]=[first,now,new]
        peers.append(dict(ref=ref,online=p['Online'],first=first))
    changes=[dict(ref=k,at=v[0]) for k,v in known.items() if v[2] and now-v[0]<86400]
    return dict(peers=peers,changes=sorted(changes,key=lambda c:-c['at'])[:100]),dict(key=key,known=known)

def main():
    now=int(time.time())
    j=ts=None
    try:j=journal(now)
    except Exception:print('Diário indisponível')
    try:
        path=ROOT/'seen.json'
        old=json.loads(path.read_text()) if path.exists() else None
        raw=subprocess.check_output(['/usr/bin/tailscale','status','--json'],timeout=8,stderr=subprocess.DEVNULL)
        info,state=devices(json.loads(raw),now,old)
        save(path,state)
        ts=info
    except Exception:print('Tailscale indisponível')
    save(PUBLIC,dict(at=now,journal=j,tail=ts))
    print('Access · diário',j is not None,'· Tailscale',ts is not None)
    if j is None and ts is None:raise SystemExit(1)

if __name__=='__main__':main()
