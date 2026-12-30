"""One-way Shield relay. No incident notes or API payloads sent."""
from contextlib import closing
from urllib.error import HTTPError,URLError
import socket,ssl
import hashlib, importlib.util, json, os, re, sqlite3, sys, tempfile, time
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler, Request

LIVE=Path('/run/aegis-notify-live')
ROOT=Path('/home/aegis/aegis-deployment')
PUBLIC=Path('/var/lib/aegis-edge/public/notifications.json')
DATA=Path('/var/lib/aegis-notify/outbox.sqlite')
HOSTS=('rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com')
RULES={'access.web':'Dashboard · falhas repetidas','access.ssh':'SSH · falhas repetidas',
 'access.collector':'Rede · recolha do Nexus parada',
 'access.devices':'Rede · equipamento novo por classificar',
 'dns.disabled':'Pi-hole · filtragem desativada',
 'backup.hash':'Chérie · integridade por confirmar','backup.failed':'Chérie · backup falhou',
 'backup.result':'Chérie · resultado desconhecido','backup.age':'Chérie · backup antigo',
 'backup.timer':'Chérie · agendamento inativo','backup.coverage':'Chérie · cobertura incompleta'}
for i,h in enumerate(HOSTS):
    for k,title in [('http','Resposta inesperada'),('peak','Pico de pedidos'),('errors','Excesso de 5xx')]:
        RULES['edge.'+k+str(i)]=h+' · '+title

def label(rule):
    if re.fullmatch(r'access[.]peer[.][a-f0-9]{12}',rule):return 'Tailscale · novo dispositivo visível'
    # Sem o nome: pode identificar uma pessoa.
    if re.fullmatch(r'access[.]lost[.][0-9]{1,9}',rule):return 'Rede · equipamento importante sem responder'
    if rule.startswith('cf.tunnel.'):return 'Cloudflare · túnel degradado ou indisponível'
    if rule.startswith('docker.socket.'):return 'Docker · socket montado'
    if rule.startswith('docker.privileged.'):return 'Docker · modo privilegiado'
    return RULES.get(rule)

# Nomes fixos para os serviços conhecidos. Um container fora desta lista só leva uma referência.
NAMES=[(r'aegis-release-.*','AEGIS'),(r'nextcloud-app-1','Nextcloud'),(r'nextcloud-db-1','MariaDB'),(r'nextcloud-redis-1','Redis'),(r'pihole-pihole-1','Pi-hole'),
 (r'portainer-portainer-1','Portainer'),(r'rafael-vale-portfolio-portfolio-1','Portfólio'),(r'rafael-vale-portfolio-tunnel-1','Túnel Cloudflare'),
 (r'aegis-share-gateway-1','Partilhas'),(r'cherie-gateway-gateway-1','Chérie, entrada'),(r'cherie-studio-dev-app-1','Chérie, estúdio'),
 (r'cherie-studio-dev-catalog-1','Chérie, catálogo'),(r'cherie-studio-dev-catalog-proxy-1','Chérie, imagens'),(r'cherie-studio-dev-db-1','Chérie, base'),(r'immich-server-1','Immich'),(r'immich-database-1','Immich, base'),(r'immich-redis-1','Immich, cache'),(r'immich-immich-machine-learning-1','Immich, reconhecimento')]
def service(name):
    for pattern,text in NAMES:
        if re.fullmatch(pattern,name):return text
    return 'container ref. '+hashlib.sha256(name.encode()).hexdigest()[:8]

def docker(found,now=float('inf')):
    """Junta o que é a mesma ação: a saída e a entrada do mesmo serviço em 5 minutos são uma troca. Devolve [(chaves, texto)]."""
    out,used=[],set()
    for i,(k,c) in enumerate(found):
        if k in used:continue
        text=service(c['name'])
        pair=next(((k2,c2) for k2,c2 in found[i+1:] if k2 not in used and service(c2['name'])==text and {c['kind'],c2['kind']}=={'added','removed'} and abs(c['at']-c2['at'])<=300),None)
        used.add(k)
        if pair:
            used.add(pair[0])
            out.append(([k,pair[0]],'Docker · '+text+(' · versão nova instalada' if text=='AEGIS' else ' · reiniciado ou atualizado')))
        # Uma saída recente pode ser metade de uma troca. Espera dois minutos pela entrada. Um site em baixo tem o seu próprio aviso.
        elif c['kind']=='removed' and now-c['at']<120:continue
        else:out.append(([k],'Docker · '+text+' · '+{'added':'a correr','removed':'parou','changed':'configuração alterada'}[c['kind']]))
    return out

ASKS={'site':'pode reiniciar','tunnel':'pode reiniciar','dns':'pode voltar a ligar o Pi-hole','collector':'pode reiniciar a recolha da rede','backup':'pode repetir o backup da Chérie'}
def ask(a):
    """Escalonamento: a Autonomy tem uma proposta, ou uma recuperação aprovada falhou."""
    if not isinstance(a,dict) or not re.fullmatch(r'[a-z0-9:-]{3,80}',str(a.get('key',''))):return None
    kind,name=a.get('kind'),a.get('name')
    named=isinstance(name,str) and re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]{0,159}',name)
    if kind=='falhou':return 'Precisa de ti · a recuperação falhou'+(' · '+service(name) if named else '')
    if kind not in ASKS or (kind in ('site','tunnel') and not named):return None
    return 'Autonomy · '+ASKS[kind]+(' '+service(name) if kind in ('site','tunnel') else '')+' · aprova no servidor com aegis-agir'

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
    try:
        r=folder/'report.json'
        if not r.is_symlink() and r.stat().st_size<20000:v['report']=json.loads(r.read_text())
    except (OSError,ValueError):pass
    return v

# O Atmosphere é independente do Telegram: nenhuma medição do quarto entra aqui.
METRICS={'cpu':'CPU','ram':'memória','temperature':'temperatura do CPU'}

def extra(report,now):
    # Acrescenta ao resumo diário. Só nomes fixos e números, e só com um relatório recente.
    if not isinstance(report,dict) or type(report.get('at'))!=int or not -5<=now-report['at']<=900:return ''
    def known(k):
        v=report.get(k)
        return [METRICS[x] for x in v if x in METRICS] if isinstance(v,list) else []
    def count(k):
        v=report.get(k)
        return v if type(v)==int and 0<=v<=100000 else None
    lines=[]
    if known('checked'):lines.append('Fora do habitual: '+(', '.join(known('anomalies')) or 'nada'))
    online,total,days=count('online'),count('devices'),count('diskDays')
    fresh=count('newLan')
    if fresh:lines.append(f'Rede local: {fresh} dispositivo(s) novo(s) nas últimas 24 h, ver a página Link')
    if online is not None and total is not None:lines.append(f'Tailnet: {online}/{total} online')
    if days is not None and days<90:lines.append(f'Disco: cerca de {days} dias livres ao ritmo atual')
    return ''.join('\n'+x for x in lines)

def maintenance():
    # Carregado pelo caminho: com python3 -I a pasta do script não entra no sys.path.
    try:
        spec=importlib.util.spec_from_file_location('aegis_maintenance',Path(__file__).with_name('maintenance.py'))
        module=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module.report()
    except Exception:return ''

DAILY=Path('/etc/aegis-notify-daily')
SOURCES={'dns':'Pi-hole','backup':'Recovery','docker':'Docker','cf':'Túneis','http':'HTTP',
         'traffic':'Tráfego','waf':'Cloudflare','journal':'Diário','tail':'Tailscale',
         'web':'Acessos','shield':'Shield'}

def health(db,v,send,now):
    # Do not interpret an older dashboard without check data as recovered.
    if v is not None and not isinstance(v.get('incomplete'),list):return
    missing={'shield'} if v is None else set(v['incomplete'])
    db.execute('CREATE TABLE IF NOT EXISTS watch(k TEXT PRIMARY KEY,started INTEGER,last INTEGER,alert INTEGER)')
    pending={}
    with db:
        for k,name in SOURCES.items():
            if v is None and k!='shield':continue
            row=db.execute('SELECT started,last,alert FROM watch WHERE k=?',(k,)).fetchone()
            if k in missing:
                first,last,alert=row or (now,now,0)
                if not alert and (now-last>150 or now<last):first=now
                db.execute('INSERT OR REPLACE INTO watch VALUES(?,?,?,?)',(k,first,now,alert))
                if not alert and now-first>=180:pending[k]=1
            elif row:
                if row[2]:pending[k]=0
                else:db.execute('DELETE FROM watch WHERE k=?',(k,))
    if pending:
        send('AEGIS · Recolha\n'+'\n'.join(SOURCES[k]+(' · dados em falta ou parciais' if flag else ' · leitura retomada') for k,flag in pending.items()))
        with db:
            for k,flag in pending.items():
                if flag:db.execute('UPDATE watch SET alert=1 WHERE k=?',(k,))
                else:db.execute('DELETE FROM watch WHERE k=?',(k,))
            db.execute('UPDATE meta SET n=n+1,last=?',(now,))

def digest(db,v,send,now,care=lambda:''):
    day=(now//86400-1)*86400
    r=v.get('summary')
    if now%86400<8*3600 or not isinstance(r,dict) or r.get('day')!=day:return
    if not all(type(r.get(k))==int and 0<=r[k]<=1000000 for k in ('opened','closed','urgent','peak','slots','gaps')):return
    if not 0<=r['gaps']<=r['slots']<=288 or not r['slots']:return
    key='daily-'+str(day)
    if db.execute('SELECT 1 FROM sent WHERE k=?',(key,)).fetchone():return
    send('AEGIS · '+time.strftime('%d/%m/%Y UTC',time.gmtime(day))+
         '\nAbertos {opened} · Encerrados {closed}\nUrgentes {urgent} · Pico de ativos {peak}\nIntervalos observados {slots}/288 · Com dados parciais {gaps}'.format(**r)+extra(v.get('report'),now)+care())
    with db:
        db.execute('INSERT INTO sent VALUES(?,?)',(key,now))
        db.execute('UPDATE meta SET n=n+1,last=?',(now,))

def postpone(change,changes,now):
    # Só o ciclo curto de uma preview ou de um container de testes com nome automático do Docker.
    # Um serviço conhecido e uma alteração de configuração nunca são filtrados.
    name=change['name']
    automatic=re.fullmatch(r'[a-z]+_[a-z]+[0-9]?',name) and service(name).startswith('container ref.')
    if not automatic and not re.fullmatch(r'aegis-(preview-[0-9]{8}-[0-9]{6}|ensaio-[a-z]{2,12})-[a-f0-9]{6,8}',name):return False
    if change['kind'] not in ('added','removed'):return False
    if change['kind']=='added' and now-change['at']<180:return True
    for other in changes:
        if other['name']!=name or {change['kind'],other['kind']}!={'added','removed'}:continue
        start,end=(change,other) if change['kind']=='added' else (other,change)
        if 0<=end['at']-start['at']<180:return True
    return False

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
    found=[]
    for c in v['changes']:
        if not max(started,now-3600)<c['at']<=now+5:continue
        if postpone(c,v['changes'],now):continue
        k=hashlib.sha256(json.dumps([c['at'],c['name'],c['kind']]).encode()).hexdigest()
        if not known(k):found.append((k,c))
    # Só frases fixas: o dashboard indica a regra, nunca o texto nem o comando.
    for a in (v.get('asks') or [])[:20]:
        text=ask(a)
        if text and not known('ask '+a['key']):items['ask '+a['key']]=text
    groups={}
    for keys,text in docker(sorted(found,key=lambda x:x[1]['at']),now):
        items[keys[0]]=text;groups[keys[0]]=keys
    if items:
        batch=list(items)[:20]
        send('AEGIS · Shield · '+time.strftime('%d/%m %H:%M UTC',time.gmtime(now))+'\n'+'\n'.join(items[k] for k in batch))
        urgent={r['uid'] for r in v['rows'] if r['level']=='urgent'}
        with db:
            db.executemany('INSERT OR REPLACE INTO sent VALUES(?,?)',[(x,now) for k in batch for x in groups.get(k,[k])]+[(k+'!',now) for k in batch if k in urgent])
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

def preview():
    now=int(time.time())
    try:text=extra(load(now).get('report'),now)
    except Exception:text=''
    print(text.strip() or 'Sem resumo recente. O dashboard escreve-o de 5 em 5 minutos.')
    print(maintenance().strip() or 'Manutenção: não verificada.')
    return 0

def run():
    now=int(time.time())
    status=dict(at=now,state='waiting',count=0,last=None)
    with closing(sqlite3.connect(DATA)) as db:
        try:v=load(now)
        except Exception:v=None
        status['daily']=DAILY.is_file()
        try:
            process(db,v if v is not None else dict(rows=[],changes=[]),telegram,now)
            health(db,v,telegram,now)
            if v:
                if status['daily']:digest(db,v,telegram,now,maintenance)
                status['state']='ready'
            status['digest']=db.execute("SELECT max(t) FROM sent WHERE k LIKE 'daily-%'").fetchone()[0]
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
    try:result=preview() if sys.argv[1:]==['preview'] else run()
    except Exception:sys.exit('Erro local do serviço de notificações')
    sys.exit(result)
