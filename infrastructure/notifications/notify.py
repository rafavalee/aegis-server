"""One-way Shield relay. No incident notes or API payloads sent."""
import hashlib, json, os, re, sqlite3, sys, tempfile, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler, Request

LIVE=Path('/run/aegis-notify-live')
ROOT=Path('/home/aegis/aegis-deployment')
PUBLIC=Path('/var/lib/aegis-edge/public/notifications.json')
DATA=Path('/var/lib/aegis-notify/outbox.sqlite')
HOSTS=('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com')
RULES={'dns.disabled':'Pi-hole · filtragem desativada',
 'backup.hash':'Chérie · integridade por confirmar','backup.failed':'Chérie · backup falhou',
 'backup.result':'Chérie · resultado desconhecido','backup.age':'Chérie · backup antigo',
 'backup.timer':'Chérie · agendamento inativo','backup.coverage':'Chérie · cobertura incompleta'}
for i,h in enumerate(HOSTS):
    for k,title in [('http','Resposta inesperada'),('peak','Pico de pedidos'),('errors','Excesso de 5xx')]:
        RULES['edge.'+k+str(i)]=h+' · '+title

def label(rule):
    if rule.startswith('cf.tunnel.'):return 'Cloudflare · túnel degradado ou indisponível'
    if rule.startswith('docker.socket.'):return 'Docker · socket montado'
    if rule.startswith('docker.privileged.'):return 'Docker · modo privilegiado'
    return RULES.get(rule)

def load(now):
    s=json.loads((ROOT/'state.json').read_text())
    key,path=LIVE.read_text().strip().split()
    if s.get('pending') or s['active']!=key or not re.fullmatch('[a-f0-9]{64}',key):raise ValueError()
    folder=Path(path).resolve()
    if folder.parent!=ROOT or not folder.name.startswith('history-'):raise ValueError()
    f=folder/'notify.json'
    if f.is_symlink() or f.stat().st_size>2000000:raise ValueError()
    v=json.loads(f.read_text())
    if not -5<=now-v['at']<=120:raise ValueError()
    return v

def process(db,v,send,now):
    db.execute('CREATE TABLE IF NOT EXISTS sent(k TEXT PRIMARY KEY,t INTEGER)')
    db.execute('CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY,started INTEGER,n INTEGER,last INTEGER)')
    with db:
        db.execute('INSERT OR IGNORE INTO meta VALUES(1,?,0,NULL)',(now,))
        db.execute('DELETE FROM sent WHERE t<?',(now-30*86400,))
    started=db.execute('SELECT started FROM meta').fetchone()[0]
    def known(k):return db.execute('SELECT 1 FROM sent WHERE k=?',(k,)).fetchone()
    items={}
    for r in v['rows']:
        uid=r['uid']
        if not re.fullmatch('[0-9a-f-]{36}',uid):continue
        text=label(r['id'])
        if not text:continue
        name='INC-'+uid[:8].upper()+' · '+text
        if r['state']=='active':
            if known(uid):
                db.execute('UPDATE sent SET t=? WHERE k=?',(now,uid))
                if r['level']=='urgent' and not known(uid+'!'):items[uid+'!']='Agravamento · '+name
            else:
                items[uid]=('Urgente' if r['level']=='urgent' else 'Aviso')+' · '+name
        elif r['state']=='resolved' and known(uid) and not known(uid+'-'):
            items[uid+'-']='Encerrado · '+name
    db.commit()
    for c in v['changes']:
        if not max(started,now-3600)<c['at']<=now+5:continue
        k=hashlib.sha256(json.dumps([c['at'],c['name'],c['kind']]).encode()).hexdigest()
        if not known(k):
            action={'added':'entrada','removed':'saída','changed':'configuração alterada'}[c['kind']]
            items[k]='Docker · '+action+' · ref. '+hashlib.sha256(c['name'].encode()).hexdigest()[:8]
    if items:
        batch=list(items)[:20]
        send('AEGIS · Shield · '+time.strftime('%d/%m %H:%M UTC',time.gmtime(now))+'\n'+'\n'.join(items[k] for k in batch))
        urgent={r['uid'] for r in v['rows'] if r['level']=='urgent'}
        with db:
            db.executemany('INSERT OR REPLACE INTO sent VALUES(?,?)',[(k,now) for k in batch]+[(k+'!',now) for k in batch if k in urgent])
            db.execute('UPDATE meta SET n=n+1,last=?',(now,))

class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args):return None

def telegram(text):
    token,chat=Path(os.environ['CREDENTIALS_DIRECTORY'],'bot').read_text().splitlines()
    if not re.fullmatch(r'[0-9]+:[a-zA-Z0-9_-]+',token) or not re.fullmatch('-?[0-9]+',chat):raise ValueError()
    req=Request('https://api.telegram.org/bot'+token+'/sendMessage',data=json.dumps(
        dict(chat_id=chat,text=text,link_preview_options={'is_disabled':True})).encode(),
        headers={'Content-Type':'application/json'})
    with build_opener(ProxyHandler({}),Direct()).open(req,timeout=10) as res:
        if json.loads(res.read(65536)).get('ok') is not True:raise ValueError()

def run():
    now=int(time.time())
    status=dict(at=now,state='waiting',count=0,last=None)
    with sqlite3.connect(DATA) as db:
        try:v=load(now)
        except Exception:v=None
        if v:
            try:
                process(db,v,telegram,now)
                status['state']='ready'
            except Exception:status['state']='failed'
        try:status['count'],status['last']=db.execute('SELECT n,last FROM meta').fetchone()
        except sqlite3.Error:pass
    with tempfile.NamedTemporaryFile('w',dir=PUBLIC.parent,delete=False) as f:json.dump(status,f)
    os.replace(f.name,PUBLIC)
    print('Shield Telegram',status['state'],'| mensagens',status['count'])
    return int(status['state']=='failed')

if __name__=='__main__':
    try:result=run()
    except Exception:sys.exit('Erro local do serviço de notificações')
    sys.exit(result)
