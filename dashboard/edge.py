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

# Uma só visita à loja gera 100 a 230 pedidos em 15 minutos. Em 24 h de dados reais, o máximo foi 226.
SPIKE=500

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
        out=dict(requests=0,bytes=0,e4=0,e5=0,codes={})
        for r in rows:
            n=count(r)
            status=int(r['dimensions']['edgeResponseStatus'])
            size=int(r['sum']['edgeResponseBytes'])
            if size<0: raise ValueError()
            if not 0<=status<=599:raise ValueError()
            out['codes'][status]=out['codes'].get(status,0)+n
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


def countries(zone,token,end,host):
    window='datetime_geq:"%s",datetime_lt:"%s",clientRequestHTTPHost:"%s"'%(stamp(end-86400),stamp(end),host)
    fields='geo:httpRequestsAdaptiveGroups(limit:300,filter:{'+window+'}){count dimensions{clientCountryName}}'
    body={'query':'query {viewer{zones(filter:{zoneTag:"'+zone+'"}){'+fields+'}}}'}
    with request(API,body,token) as response:
        payload=json.loads(response.read(2000000))
    if payload.get('errors'):raise ValueError()
    [data]=payload['data']['viewer']['zones']
    rows=data['geo']
    if not isinstance(rows,list) or len(rows)>=300:raise ValueError()
    result={}
    for row in rows:
        key=row['dimensions']['clientCountryName']
        n=row['count']
        if type(n)!=int or n<0:raise ValueError()
        if not isinstance(key,str) or not re.fullmatch('[A-Z]{2}',key):key='XX'
        result[key]=result.get(key,0)+n
    return {'counts':result}

def stats(rows,i):
    # At most one observation per five-minute bucket, newest first.
    buckets={}
    for x in rows:
        p=x['probes'][i]
        if type(p.get('code'))==int:buckets.setdefault(x['at']//300,p)
    good=[p for p in buckets.values() if p['code']==(404 if i==1 else 200)]
    times=sorted(p['ms'] for p in good if type(p.get('ms'))==int and p['ms']>=0)
    return dict(n=len(buckets),ok=len(good),mean=round(statistics.mean(times)) if times else None,
                p50=times[(len(times)-1)//2] if times else None,
                p95=times[(95*len(times)-1)//100] if times else None)

def intelligence(db,r):
    now=r['at']//300*300
    midnight=r['end']//86400*86400
    rows=[json.loads(b) for b, in db.execute('SELECT body FROM samples WHERE t BETWEEN ? AND ? ORDER BY t DESC',(now-3*86400,r['at']))]
    def at(t):
        return next((x for x in rows if x['end']==t),None)
    prev=at(r['end']-86400)
    day=at(midnight)
    today=[x for x in rows if x['at']>=now-86100]
    yesterday=[x for x in rows if now-172500<=x['at']<now-86100]
    closed=[x for x in rows if midnight-86400<=x['at']<midnight]
    for i,p in enumerate(r['probes']):
        p.update(stats=stats(today,i),previous=stats(yesterday,i))
        seen={}
        for x in today:
            q=x['probes'][i]
            seen.setdefault(x['at']//300,[x['at'],q.get('code'),q.get('ms')])
        p['timeline']=list(reversed(list(seen.values())))
        if prev:r['traffic'][i]['previous']=prev['traffic'][i].get('day')
    if prev:
        for i,w in enumerate(r['waf']):w['previous']=prev['waf'][i].get('total')
    if day or closed:
        r['daily']={'date':stamp(midnight-86400)[:10],
                    'services':[dict(host=h,**stats(closed,i),http=day['traffic'][i].get('day') if day else None) for i,h in enumerate(HOSTS)],
                    'security':day['waf'] if day else None}
        # Preserve a first complete report, or update while data is still arriving.
        with db:
            db.execute('CREATE TABLE IF NOT EXISTS reports(day TEXT PRIMARY KEY,body TEXT)')
            db.execute('INSERT OR REPLACE INTO reports VALUES(?,?)',(r['daily']['date'],json.dumps(r['daily'])))
            db.execute('DELETE FROM reports WHERE day<?',(stamp(midnight-30*86400)[:10],))

def notify(db,r,send):
    with db:
        db.execute('CREATE TABLE IF NOT EXISTS notified(service INTEGER PRIMARY KEY,active INTEGER)')
    pending=[]
    for i,p in enumerate(r['probes']):
        old=db.execute('SELECT active FROM notified WHERE service=?',(i,)).fetchone()
        if p.get('code')==p['expected']:active=0
        elif p['failures']>=2:active=1
        else:continue
        if active!=(old[0] if old else 0):pending.append((i,active))
    if pending:
        send('AEGIS · HTTP\n'+'\n'.join(HOSTS[i]+(' · falha confirmada' if a else ' · recuperado') for i,a in pending))
        with db:db.executemany('INSERT OR REPLACE INTO notified VALUES(?,?)',pending)

def telegram(db,r):
    path=Path(os.environ['CREDENTIALS_DIRECTORY'],'telegram')
    if not path.exists():return 'off'
    try:
        token,chat=path.read_text().splitlines()
        if not re.fullmatch(r'[0-9]+:[a-zA-Z0-9_-]+',token) or not re.fullmatch(r'-?[0-9]+',chat):raise ValueError()
        def send(text):
            req=Request('https://api.telegram.org/bot'+token+'/sendMessage',data=json.dumps(dict(chat_id=chat,text=text)).encode(),headers={'Content-Type':'application/json'})
            with build_opener(ProxyHandler({}),Direct()).open(req,timeout=8) as response:
                if json.loads(response.read(65536)).get('ok') is not True:raise ValueError()
        notify(db,r,send)
        return 'on'
    except Exception:return 'error'

def collect(at,ids,token):
    end=at//300*300-300
    with futures.ThreadPoolExecutor(max_workers=5) as pool:
        probes=[pool.submit(safe,probe,h) for h in HOSTS]
        traffic=[pool.submit(safe,query,ids[int(i==2)],token,end,h) for i,h in enumerate(HOSTS)]
        geo=[pool.submit(safe,countries,ids[int(i==2)],token,end,h) for i,h in enumerate(HOSTS)]
        waf=[pool.submit(safe,query,z,token,end) for z in ids]
    return dict(at=at,end=end,geo=[g.result().get('counts') for g in geo],probes=[r.result() for r in probes],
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
        m['spike']=None if m['baseline'] is None else m['recent']['requests']>=max(SPIKE,3*m['baseline'])
    return r

if __name__=='__main__':
    try:
        *ids,token=Path(os.environ['CREDENTIALS_DIRECTORY'],'analytics').read_text().splitlines()
        if len(ids)!=2 or not all(re.fullmatch('[a-fA-F0-9]{32}',z) for z in ids):raise ValueError()
        report=collect(int(time.time()),ids,token)
        with sqlite3.connect(ROOT/'history.sqlite') as db:
            history(db,report)
            intelligence(db,report)
            report['telegram']=telegram(db,report)
        print('Países por serviço', [len(x) if x is not None else 'indisponível' for x in report['geo']], 'Telegram',report['telegram'])
        dest=ROOT/'public'
        dest.mkdir(mode=0o700,exist_ok=True)
        with tempfile.NamedTemporaryFile('w',dir=dest,delete=False) as f:json.dump(report,f)
        os.replace(f.name,dest/'report.json')
        for h,p,m in zip(HOSTS,report['probes'],report['traffic']):
            print(h,'HTTP',p.get('code','?'),'Analytics',m.get('error','OK'))
        for z,w in zip(ZONES,report['waf']):print(z,'Security',w.get('error',w.get('total','?')), 'limite atingido' if w.get('limitReached') else '')
    except Exception:sys.exit('AEGIS edge: collector failed')
