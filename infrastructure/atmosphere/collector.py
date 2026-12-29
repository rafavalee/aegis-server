import os,sqlite3,time,json,math,threading,ssl,logging
from contextlib import closing
from http.server import BaseHTTPRequestHandler,HTTPServer
from pathlib import Path
import paho.mqtt.client as mqtt

BASE=Path('/etc/aegis-atmosphere')
DB='/var/lib/aegis-atmosphere/room.db'
IP='192.168.1.108'
PORT=8883
TOPIC='aegis/bedroom/v1/sample'
online=threading.Event()
guard=threading.Lock()
latest=None
def init():
    with closing(sqlite3.connect(DB)) as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('CREATE TABLE IF NOT EXISTS samples(ts INTEGER PRIMARY KEY, t REAL, h REAL, adc INTEGER, rssi INTEGER, uptime INTEGER)')
        c.commit()

def ingest(payload,now):
    global latest
    if len(payload)>256:return False
    try:
        o=json.loads(payload)
        if set(o)!=set(('ts','t','h','adc','rssi','uptime')):return False
        for k,a,b in [('ts',now-90,now+15),('adc',0,4095),('rssi',-127,0),('uptime',0,4294967295)]:
            if type(o[k])!=int or not a<=o[k]<=b:return False
        if not (o['t'] is None and o['h'] is None):
            for k,lim in [('t',50),('h',100)]:
                if type(o[k]) not in (int,float) or not 0<=o[k]<=lim:return False
            if not o['h']:return False
    except (ValueError,TypeError,KeyError):return False
    with closing(sqlite3.connect(DB)) as c:
        if not c.execute('INSERT OR IGNORE INTO samples VALUES(:ts,:t,:h,:adc,:rssi,:uptime)',o).rowcount:return False
        c.execute('DELETE FROM samples WHERE ts<?',(now-90*86400,))
        c.commit()
    with guard:
        if not latest or o['ts']>latest['ts']:latest=o
    return True

def status(now):
    with guard: row=latest
    age=now-row['ts'] if row else None
    state='collector_offline' if not online.is_set() else 'waiting' if row is None else 'offline' if not -15<=age<180 else 'sensor_error' if row['t'] is None else 'online'
    return dict(state=state,subscribed=online.is_set(),ageSeconds=max(0,age) if age is not None else None,latest=row)

def history(now,hours):
    step=60 if hours<=24 else 900 if hours<=168 else 86400
    with closing(sqlite3.connect(DB)) as c:
        c.row_factory=sqlite3.Row
        rows=c.execute('SELECT ts/?*? AS minuteUTC,round(avg(t),2) AS t,round(avg(h),2) AS h,round(avg(adc)*100/4095,1) AS lightPct,count(t) AS valid,count(*) AS total FROM samples WHERE ts>=? AND ts<=? GROUP BY 1 ORDER BY 1',(step,step,now-hours*3600,now))
        return dict(interval=step,rows=[dict(r) for r in rows])

import secrets
CMD='aegis/bedroom/v1/config'
ACK='aegis/bedroom/v1/ack'
DEFAULT=[1,70,5,7,23,7,18,26,35,65,0,0,0,4095]
bounds=[(0,2),(1,100),(3,60),(1,7),(0,23),(0,23),(0,49),(1,50),(1,99),(2,100),(-50,50),(-15,15),(0,3995),(100,4095)]
def allowed(v):
    return (type(v)==list and len(v)==14 and all(type(x)==int and lo<=x<=hi for x,(lo,hi) in zip(v,bounds))
        and v[4]!=v[5] and v[6]<v[7] and v[8]<v[9] and v[13]-v[12]>=100)
desired=[0]+DEFAULT
seen=None
known=False  # True quando a configuração desejada vem do disco, do utilizador ou do ESP32
def save_cfg(values):
    path=Path(DB).with_name('settings.json')
    tmp=path.with_suffix('.tmp')
    with tmp.open('w') as f:
        f.write(json.dumps(values));f.flush();os.fsync(f.fileno())
    tmp.replace(path)
def load_cfg():
    global desired,known
    path=Path(DB).with_name('settings.json')
    if not path.exists():return
    try:
        a=json.loads(path.read_text())
        if type(a)!=list or len(a)!=15 or type(a[0])!=int or a[0]<0 or not allowed(a[1:]):raise ValueError()
    except ValueError:
        # Guardar para análise e continuar a recolher. O ESP32 devolve a sua configuração.
        path.replace(path.with_name('settings.corrupt-%d.json'%time.time()))
        logging.error('settings.json inválido, posto de parte')
        return
    desired=a;known=True
def transmit():
    with guard:
        # Sem resposta do ESP32 não se sabe se a revisão local é a mais recente.
        if not seen or desired[0]<seen[0][0]:return
        wire=','.join(map(str,desired))
    if online.is_set():m.publish(CMD,wire)
def adopt(v):
    """O ESP32 está à frente: o coletor perdeu ou recuou as definições."""
    global desired,known
    with guard:
        if not v[17] or v[0]<0 or (v[0]<=desired[0] and (known or v[0]==0)):return
        save_cfg(v[:15])
        desired=v[:15];known=True
def record_ack(payload):
    global seen
    try:
        cols=payload.decode('ascii').split(',')
        if len(cols)!=19 or cols[0]!='13.8':return
        v=list(map(int,cols[1:]))
        if not allowed(v[1:15]) or v[15] not in (-1,0,1) or not 0<=v[16]<=4095 or v[17] not in (0,1):return
        with guard:seen=(v,int(time.time()))
        adopt(v)
    except (ValueError,UnicodeError):pass
    except OSError:logging.error('Falha ao guardar definições')
def config():
    with guard:
        v,ts=seen or (None,0)
        fresh=bool(v and online.is_set() and 0<=time.time()-ts<100)
        return dict(version=desired[0],values=desired[1:],applied=v[1:15] if v else desired[1:],
            confirmed=bool(fresh and v[:15]==desired and v[17]),firmware='13.8' if v else None,
            display=v[15] if fresh else None,raw=v[16] if fresh else None,last=ts,connected=fresh)

class API(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_POST(self):
        global desired,known
        if self.path!='/device':return self.send_error(404)
        key=(BASE/'control').read_text().strip()
        if len(key)!=64 or not secrets.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+key).encode()):return self.send_error(403)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=512:raise ValueError()
            o=json.loads(self.rfile.read(n))
            if type(o)!=dict or not allowed(o.get('values')):raise ValueError()
            if not known and not seen:return self.send_error(503)
            if o.get('version')!=desired[0]:return self.send_error(409)
            new=[desired[0]+1]+o['values']
            save_cfg(new)
            with guard:desired=new;known=True
            transmit()
            self.do_GET()
        except (ValueError,TypeError):self.send_error(400)
    def do_GET(self):
        now=int(time.time())
        if self.path=='/device':data=config()
        elif self.path=='/status':data=status(now)
        elif self.path in ('/history/24h','/history/7d','/history/90d'):
            data=history(now,{'24h':24,'7d':168,'90d':2160}[self.path.split('/')[-1]])
        else:return self.send_error(404)
        body=json.dumps(data,allow_nan=False).encode()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
class Server(HTTPServer):
    def get_request(self):
        s,a=super().get_request()
        s.settimeout(4)
        return s,a
def client():
    opts={'client_id':'atmosphere-collector'}
    if hasattr(mqtt,'CallbackAPIVersion'):opts['callback_api_version']=mqtt.CallbackAPIVersion.VERSION2
    m=mqtt.Client(**opts)
    m.username_pw_set('collector',(BASE/'reader').read_text().strip())
    m.tls_set(ca_certs=str(BASE/'ca.crt'),cert_reqs=ssl.CERT_REQUIRED)
    def connected(c,u,f,rc,*extra):
        online.clear()
        if rc==0:c.subscribe([(TOPIC,0),(ACK,0)])
    def subscribed(c,u,mid,codes,*extra):
        if len(codes)==2 and all(x==0 for x in codes):online.set()
    def message(c,u,msg):
        if msg.topic==ACK and not msg.retain:record_ack(msg.payload)
        if msg.topic==TOPIC and not msg.retain:
            try:
                if ingest(msg.payload,int(time.time())) and not config()["confirmed"]:transmit()
            except sqlite3.Error:logging.error('Falha SQLite')
    m.on_connect=connected
    m.on_disconnect=lambda *args:online.clear()
    m.on_subscribe=subscribed
    m.on_message=message
    m.reconnect_delay_set(2,30)
    m.connect_async(IP,PORT,45)
    return m
if __name__=='__main__':
    init()
    load_cfg()
    with closing(sqlite3.connect(DB)) as c:
        c.row_factory=sqlite3.Row
        row=c.execute('SELECT * FROM samples ORDER BY ts DESC LIMIT 1').fetchone()
        if row:latest=dict(row)
    server=Server(('127.0.0.1',8123),API)
    m=client()
    m.loop_start()
    server.serve_forever()
