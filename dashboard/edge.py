"""Public HTTP probes and sampled aggregate statistics. No request logs."""
import concurrent.futures as futures
import datetime as dt
import json, os, re, sqlite3, statistics, sys, tempfile, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler, Request
from urllib.error import HTTPError

HOSTS=('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com')
ZONES=(HOSTS[0],HOSTS[2])
ROOT=Path('/var/lib/aegis-edge')
API='https://api.cloudflare.com/client/v4/graphql'
class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def request(url,body=None,token=None):
    req=Request(url,headers={'User-Agent':'AEGIS-availability/1.0'})
    if token:
        assert url==API
        req.add_header('Authorization','Bearer '+token)
        req.add_header('Content-Type','application/json')
        req.data=json.dumps(body).encode()
    return build_opener(ProxyHandler({}),Direct()).open(req,timeout=10)

def probe(host):
    start=time.monotonic()
    try:
        with request('https://'+host+'/') as r: code=r.status
    except HTTPError as e:
        code=e.code
        e.close()
    except OSError: code=0
    return dict(code=code,ms=round(1000*(time.monotonic()-start)))

def stamp(t):
    return dt.datetime.fromtimestamp(t,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

def query(zone,token,end,host=None):
    def part(seconds):
        window='datetime_geq:"%s",datetime_lt:"%s"'%(stamp(end-seconds),stamp(end))
        if not host:
            return 'firewallEventsAdaptive(limit:1000,orderBy:[datetime_DESC],filter:{'+window+'}){action}'
        return 'httpRequestsAdaptiveGroups(limit:200,filter:{'+window+',clientRequestHTTPHost:"'+host+'"}){count sum{edgeResponseBytes} dimensions{edgeResponseStatus}}'
    fields='day:'+part(86400)+(' recent:'+part(900) if host else '')
    body={'query':'query {viewer{zones(filter:{zoneTag:"'+zone+'"}){'+fields+'}}}'}
    with request(API,body,token) as response:
        payload=json.loads(response.read(2000000))
    if payload.get('errors'):
        msg=str(payload['errors']).lower()
        reason=next((label for phrase,label in [
            ('access to the path','acesso ao conjunto de dados recusado'),
            ('permission','permissão recusada'),('not authorized','sem autorização'),
            ('unknown field','campo desconhecido'),('limit','limite da API'),
            ('time range','intervalo recusado') ] if phrase in msg),'erro GraphQL')
        return {'error':reason}
    [data]=payload['data']['viewer']['zones']
    return aggregate(data,host)

def aggregate(data,host):
    def count(r):
        n=r['count']
        if type(n)!=int or n<0: raise ValueError()
        return n
    if not isinstance(data['day'],list): raise ValueError()
    if not host:
        actions={}
        for r in data['day']:
            a=r['action']
            if a not in ('block','log','challenge','managed_challenge','jschallenge','skip','allow'): a='other'
            actions[a]=actions.get(a,0)+1
        return dict(total=sum(actions.values()),actions=actions,limitReached=len(data["day"])>=1000)
    def group(rows):
        if not isinstance(rows,list): raise ValueError()
        out=dict(requests=0,bytes=0,e4=0,e5=0)
        for r in rows:
            n=count(r)
            status=int(r['dimensions']['edgeResponseStatus'])
            size=int(r['sum']['edgeResponseBytes'])
            if size<0: raise ValueError()
            out['requests']+=n
            out['bytes']+=size
            if 400<=status<500: out['e4']+=n
            if 500<=status<600: out['e5']+=n
        return out
    return dict(day=group(data['day']),recent=group(data['recent']))

def safe(fn,*args):
    try:return fn(*args)
    except HTTPError as e:return {'error':'HTTP '+str(e.code)}
    except Exception:return {'error':'indisponível'}

def collect(at,ids,token):
    end=at//300*300-300
    with futures.ThreadPoolExecutor(max_workers=5) as pool:
        probes=[pool.submit(safe,probe,h) for h in HOSTS]
        traffic=[pool.submit(safe,query,ids[int(i==2)],token,end,h) for i,h in enumerate(HOSTS)]
        waf=[pool.submit(safe,query,z,token,end) for z in ids]
    return dict(at=at,end=end,probes=[r.result() for r in probes],
                traffic=[r.result() for r in traffic],waf=[r.result() for r in waf])

def history(db,r):
    db.execute('CREATE TABLE IF NOT EXISTS samples(t INTEGER PRIMARY KEY, body TEXT NOT NULL)')
    with db:
        db.execute('INSERT OR REPLACE INTO samples VALUES(?,?)',(r['at'],json.dumps(r)))
        db.execute('DELETE FROM samples WHERE t<?',(r['at']-7*86400,))
    past=[json.loads(i[0]) for i in db.execute('SELECT body FROM samples WHERE t<? ORDER BY t DESC LIMIT 300',(r['at'],))]
    for i,h in enumerate(HOSTS):
        p=r['probes'][i]
        expected=404 if i==1 else 200
        p['expected']=expected
        series=[r]+past
        p['series']=[x['probes'][i].get('code') for x in series[:24]][::-1]
        p['failures']=0
        last=r['at']
        for x in series:
            if last-x['at']>720 or x['probes'][i].get('code') in (None,expected):break
            p['failures']+=1
            last=x['at']
        m=r['traffic'][i]
        if 'recent' not in m:continue
        samples={}
        for x in series:
            recent=x['traffic'][i].get('recent')
            if recent is not None:samples.setdefault(x['end'],recent['requests'])
        m['trend']=[{'at':k,'value':samples[k]} for k in sorted(samples) if r['end']-k<86400]
        prior=[]
        anchor=r['end']
        for point in sorted(samples,reverse=True):
            if anchor-point>=900 and r['end']-point<=86400:
                prior.append(samples[point]);anchor=point
        m['baseline']=statistics.median(prior) if len(prior)>=4 else None
        m['spike']=None if m['baseline'] is None else m['recent']['requests']>=max(100,3*m['baseline'])
    return r

if __name__=='__main__':
    try:
        *ids,token=Path(os.environ['CREDENTIALS_DIRECTORY'],'analytics').read_text().splitlines()
        if len(ids)!=2 or not all(re.fullmatch('[a-fA-F0-9]{32}',z) for z in ids):raise ValueError()
        report=collect(int(time.time()),ids,token)
        with sqlite3.connect(ROOT/'history.sqlite') as db: history(db,report)
        dest=ROOT/'public'
        dest.mkdir(mode=0o700,exist_ok=True)
        with tempfile.NamedTemporaryFile('w',dir=dest,delete=False) as f:json.dump(report,f)
        os.replace(f.name,dest/'report.json')
        for h,p,m in zip(HOSTS,report['probes'],report['traffic']):
            print(h,'HTTP',p.get('code','?'),'Analytics',m.get('error','OK'))
        for z,w in zip(ZONES,report['waf']):print(z,'Security',w.get('error',w.get('total','?')), 'limite atingido' if w.get('limitReached') else '')
    except Exception:sys.exit('AEGIS edge: collector failed')
