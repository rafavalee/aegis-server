"""One-way Shield relay. No incident notes or API payloads sent."""
from contextlib import closing
from urllib.error import HTTPError,URLError
import socket,ssl
import hashlib, json, os, re, sqlite3, sys, tempfile, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler, Request

LIVE=Path('/run/aegis-notify-live')
ROOT=Path('/home/aegis/aegis-deployment')
PUBLIC=Path('/var/lib/aegis-edge/public/notifications.json')
DATA=Path('/var/lib/aegis-notify/outbox.sqlite')
HOSTS=('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com')
RULES={'access.web':'Dashboard · falhas repetidas','access.ssh':'SSH · falhas repetidas',
 'dns.disabled':'Pi-hole · filtragem desativada',
 'backup.hash':'Chérie · integridade por confirmar','backup.failed':'Chérie · backup falhou',
 'backup.result':'Chérie · resultado desconhecido','backup.age':'Chérie · backup antigo',
 'backup.timer':'Chérie · agendamento inativo','backup.coverage':'Chérie · cobertura incompleta'}
for i,h in enumerate(HOSTS):
    for k,title in [('http','Resposta inesperada'),('peak','Pico de pedidos'),('errors','Excesso de 5xx')]:
        RULES['edge.'+k+str(i)]=h+' · '+title

def label(rule):
    if re.fullmatch(r'access[.]peer[.][a-f0-9]{12}',rule):return 'Tailscale · novo dispositivo visível'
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

class DeliveryError(Exception):
    """Only fixed messages may be logged."""

def reason(exc):
    if isinstance(exc,DeliveryError):return str(exc)
    if isinstance(exc,HTTPError):
        code=exc.code
        try:
            with closing(exc):
                msg=json.loads(exc.read(4096)).get('description','').lower()
        except Exception:msg=''
        for part,txt in [('chat not found','chat não encontrado. Envia /start ao bot e verifica o Chat ID'),
                         ('blocked','bot bloqueado no chat'),('initiate conversation','envia /start ao bot'),
                         ('not enough rights','bot sem permissão de escrita'),('message is too long','mensagem demasiado longa')]:
            if part in msg:return f'HTTP {code} · {txt}'
        label={401:'token recusado',404:'verifica o token',403:'acesso recusado',429:'limite de pedidos atingido'}
        return f'HTTP {code} · '+label.get(code,'pedido recusado')
    if isinstance(exc,URLError):exc=exc.reason
    for cls,text in [(socket.gaierror,'falha DNS'),(ssl.SSLError,'falha TLS'),(TimeoutError,'tempo esgotado'),
                     (sqlite3.Error,'erro SQLite'),(OSError,'erro de ligação ou ficheiro')]:
        if isinstance(exc,cls):return text
    return 'erro interno · '+type(exc).__name__

def credentials():
    try:token,chat=Path(os.environ['CREDENTIALS_DIRECTORY'],'bot').read_text().splitlines()
    except Exception:raise DeliveryError('credencial systemd indisponível ou incompleta') from None
    if not re.fullmatch(r'[0-9]+:[a-zA-Z0-9_-]+',token) or not re.fullmatch('-?[0-9]+',chat):
        raise DeliveryError('formato de token ou Chat ID inválido')
    return token,chat

def api(method,text=None):
    token,chat=credentials()
    body={} if method=='getMe' else dict(chat_id=chat)
    if text is not None:body.update(text=text,link_preview_options={'is_disabled':True})
    req=Request('https://api.telegram.org/bot'+token+'/'+method,data=json.dumps(body).encode(),
                headers={'Content-Type':'application/json'})
    with build_opener(ProxyHandler({}),Direct()).open(req,timeout=10) as res:
        if json.loads(res.read(65536)).get('ok') is not True:raise DeliveryError('resposta sem confirmação')

def telegram(text):api('sendMessage',text)

def diagnose(test):
    for method in (['getMe','getChat','sendMessage'] if test else ['getMe','getChat']):
        try:api(method,'AEGIS · Teste de entrega do Shield' if method=='sendMessage' else None)
        except Exception as exc:
            print(method,'·',reason(exc),flush=True)
            return 1
        print(method,'· OK',flush=True)
    return 0

def run():
    now=int(time.time())
    status=dict(at=now,state='waiting',count=0,last=None)
    with closing(sqlite3.connect(DATA)) as db:
        try:v=load(now)
        except Exception:v=None
        if v:
            try:
                process(db,v,telegram,now)
                status['state']='ready'
            except Exception as exc:
                print('Notificações ·',reason(exc))
                status['state']='failed'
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
