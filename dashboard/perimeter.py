"""Cloudflare managed ingress only. No raw API output, credentials or origin URLs in reports."""
import hashlib, json, os, re, sys, tempfile, time
from pathlib import Path
from urllib.request import build_opener, HTTPRedirectHandler, Request, ProxyHandler
from urllib.error import HTTPError

HOSTS=('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com')
class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def collect(get):
    routes={h:[] for h in HOSTS}
    reply=get('?is_deleted=false&per_page=50')
    tunnels=reply['result']
    if not isinstance(tunnels,list) or reply.get('result_info',{}).get('total_count',len(tunnels))>len(tunnels) or len(tunnels)>=50:
        raise ValueError()
    local=0
    for t in tunnels:
        if t.get('deleted_at'): continue
        if t.get('config_src')=='local' or t.get('remote_config') is False:
            local+=1
            continue
        uid=t['id']
        if not re.fullmatch('[a-fA-F0-9-]{36}',uid): raise ValueError()
        status=t['status']
        if status not in ('healthy','degraded','down','inactive'): raise ValueError()
        cfg=get('/'+uid+'/configurations')['result']['config']['ingress']
        for h in HOSTS:
            if any((rule.get('hostname') or '').lower().rstrip('.')==h for rule in cfg):
                routes[h].append(dict(ref=hashlib.sha256(uid.encode()).hexdigest()[:12],status=status))
    return dict(at=int(time.time()),local=local,routes=routes)

def main():
    key=Path(os.environ['CREDENTIALS_DIRECTORY'],'cf').read_text().splitlines()
    account,token=key
    if not re.fullmatch('[a-fA-F0-9]{32}',account) or not re.fullmatch('[a-zA-Z0-9_.-]{20,256}',token): raise ValueError()
    root='https://api.cloudflare.com/client/v4/accounts/'+account+'/cfd_tunnel'
    client=build_opener(ProxyHandler({}),Direct())
    def get(path):
        req=Request(root+path,headers={'Authorization':'Bearer '+token})
        with client.open(req,timeout=8) as response:
            result=json.loads(response.read(4*1024*1024))
        if result.get('success') is not True: raise ValueError()
        return result
    report=collect(get)
    folder=Path('/var/lib/aegis-perimeter')
    with tempfile.NamedTemporaryFile('w',dir=folder,delete=False) as out:
        json.dump(report,out)
    os.replace(out.name,folder/'report.json')
    for h,items in report['routes'].items():
        print(h,', '.join(i['ref']+' '+i['status'] for i in items) or 'unconfirmed')

if __name__=='__main__':
    try: main()
    except HTTPError as exc: sys.exit('Cloudflare HTTP '+str(exc.code))
    except Exception: sys.exit('Perimeter: check credentials, connectivity and managed routes')
