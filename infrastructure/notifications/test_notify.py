import sqlite3,unittest,notify
from unittest.mock import patch
from pathlib import Path
import tempfile,json

class Relay(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.msg=[]
        self.row=dict(uid='12345678-1234-1234-1234-000000000001',state='active',level='review',id='edge.http1',note='SECRET')
        self.v=dict(rows=[self.row],changes=[])
    def poll(self):
        notify.process(self.db,self.v,self.msg.append,100)
    def test_repeated(self):
        self.poll();self.poll()
        self.assertEqual(len(self.msg),1)
        self.assertNotIn('SECRET',self.msg[0])
    def test_escalation(self):
        self.poll();self.row.update(level='urgent');self.poll();self.poll()
        self.assertEqual(len(self.msg),2)
    def test_uncertain(self):
        self.poll();self.row.update(state='uncertain');self.poll()
        self.row.update(state='active');self.poll()
        self.assertEqual(len(self.msg),1)
    def test_resolution(self):
        self.poll();self.row.update(state='resolved');self.poll();self.poll()
        self.assertEqual(len(self.msg),2)
        self.assertIn('Encerrado',self.msg[-1])
    def test_history(self):
        self.row.update(state='resolved');self.poll()
        self.assertFalse(self.msg)
    def test_retry(self):
        with self.assertRaises(OSError):
            def fail(_):raise OSError()
            notify.process(self.db,self.v,fail,100)
        self.poll()
        self.assertEqual(len(self.msg),1)
    def test_docker(self):
        self.v.update(rows=[],changes=[dict(at=99,name='SECRET',kind='added')])
        self.poll();self.assertFalse(self.msg)
        self.v['changes'][0]['at']=101
        for _ in range(2):notify.process(self.db,self.v,self.msg.append,102)
        self.assertEqual(len(self.msg),1)
        self.assertNotIn('SECRET',self.msg[0])
    def test_rules(self):
        for k in ('backup.failed','dns.disabled','docker.socket.a','cf.tunnel.1','edge.peak2','edge.errors0'):
            self.assertTrue(notify.label(k))
        self.assertFalse(notify.label('unknown'))
        for k in ('access.collector','access.devices','access.lost.12'):self.assertTrue(notify.label(k))
        self.assertFalse(notify.label('access.lost.x'))
    def test_production(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(notify,'ROOT',Path(tmp)),patch.object(notify,'LIVE',Path(tmp)/'live'):
            p=Path(tmp)/'history-test';p.mkdir()
            (p/'notify.json').write_text('{"at":100}')
            notify.LIVE.write_text('a'*64+' '+str(p))
            s=Path(tmp)/'state.json'
            s.write_text(json.dumps(dict(active='a'*64)))
            self.assertEqual(notify.load(101)['at'],100)
            with self.assertRaises(ValueError):notify.load(300)
            s.write_text(json.dumps(dict(active='b'*64)))
            with self.assertRaises(ValueError):notify.load(101)

class Diagnostic(unittest.TestCase):
    def test_sanitized(self):
        from io import BytesIO
        for code,msg in ((400,'chat not found'),(401,'denied'),(403,'blocked'),(429,'limit')):
            err=notify.HTTPError('https://example.invalid/SECRET',code,'SECRET',{},
                BytesIO(json.dumps(dict(description=msg+' SECRET')).encode()))
            text=notify.reason(err)
            self.assertNotIn('SECRET',text)
            self.assertIn(str(code),text)
    def test_no_message(self):
        with patch.object(notify,'api') as api,patch('builtins.print'):
            self.assertEqual(notify.diagnose(False),0)
            self.assertEqual([x.args[0] for x in api.call_args_list],['getMe','getChat'])
    def test_network(self):
        self.assertIn('DNS',notify.reason(notify.URLError(notify.socket.gaierror())))
        self.assertIn('TLS',notify.reason(notify.ssl.SSLError()))
    def test_stop_on_failure(self):
        with patch.object(notify,'api',side_effect=TimeoutError()) as api,patch('builtins.print'):
            self.assertEqual(notify.diagnose(True),1)
            self.assertEqual(api.call_count,1)
    def test_access_rules(self):
        for rule in ['access.web','access.ssh','access.peer.123456789abc']:
            self.assertTrue(notify.label(rule))
            self.assertNotIn('123456789abc',notify.label(rule))
        self.assertIsNone(notify.label('access.peer.SECRET'))

class Consolidation(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.msg=[]
        self.t=86400*100
        self.v=dict(rows=[],changes=[],incomplete=[],summary=dict(day=self.t-86400,opened=1,closed=0,urgent=1,peak=1,slots=287,gaps=1))
        notify.process(self.db,self.v,self.msg.append,self.t)
    def test_digest(self):
        for offset in (28799,28800,28900,86400+28800):
            notify.digest(self.db,self.v,self.msg.append,self.t+offset)
        self.assertEqual(len(self.msg),1)
        self.assertIn('287/288',self.msg[0])
    def test_digest_retry(self):
        def fail(_):raise OSError()
        with self.assertRaises(OSError):notify.digest(self.db,self.v,fail,self.t+30000)
        notify.digest(self.db,self.v,self.msg.append,self.t+30100)
        self.assertEqual(len(self.msg),1)
    def test_invalid_summary(self):
        self.v['summary']['slots']='PRIVATE'
        notify.digest(self.db,self.v,self.msg.append,self.t+30000)
        self.assertFalse(self.msg)
    def test_watch(self):
        for i in range(7):
            notify.health(self.db,dict(incomplete=['dns'] if i<5 else []),self.msg.append,self.t+i*60)
            if i<3:self.assertFalse(self.msg)
        self.assertEqual(len(self.msg),2)
        self.assertIn('retomada',self.msg[-1])
    def test_watch_gap(self):
        for i in (0,1,5,6):
            notify.health(self.db,None,self.msg.append,self.t+i*60)
        self.assertFalse(self.msg)
    def test_preview_noise(self):
        name='aegis-preview-20261221-210825-2dbd44'
        self.v['changes']=[dict(at=self.t+1,name=name,kind='added')]
        notify.process(self.db,self.v,self.msg.append,self.t+60)
        self.v['changes'].append(dict(at=self.t+90,name=name,kind='removed'))
        notify.process(self.db,self.v,self.msg.append,self.t+300)
        self.assertEqual(self.msg,[])
        self.v['changes'].append(dict(at=self.t+85,name=name,kind='changed'))
        notify.process(self.db,self.v,self.msg.append,self.t+320)
        self.assertIn('configuração',self.msg[0])
    def test_a_swap_is_one_line_with_a_fixed_name(self):
        change=lambda at,name,kind:dict(at=self.t+at,name=name,kind=kind)
        self.v['changes']=[change(1,'aegis-release-20261230-1','removed'),change(1,'aegis-release-20261230-2','added'),change(5,'nextcloud-redis-1','removed')]
        notify.process(self.db,self.v,self.msg.append,self.t+30)
        self.assertEqual(len(self.msg),1)
        self.assertIn('AEGIS · versão nova instalada',self.msg[0])
        self.assertNotIn('Redis',self.msg[0])
        self.v['changes'].append(change(65,'nextcloud-redis-1','added'))
        for _ in range(2):notify.process(self.db,self.v,self.msg.append,self.t+70)
        self.assertEqual(len(self.msg),2)
        self.assertIn('Redis · reiniciado ou atualizado',self.msg[1])
        self.v['changes'].append(change(100,'pihole-pihole-1','removed'))
        notify.process(self.db,self.v,self.msg.append,self.t+110)
        self.assertEqual(len(self.msg),2)
        notify.process(self.db,self.v,self.msg.append,self.t+230)
        self.assertIn('Pi-hole · parou',self.msg[2])
    def test_an_unknown_container_never_shows_its_name(self):
        self.v['changes']=[dict(at=self.t+1,name='pessoa-secreta',kind='added')]
        notify.process(self.db,self.v,self.msg.append,self.t+10)
        self.assertNotIn('secreta',self.msg[0]);self.assertIn('ref.',self.msg[0])
    def test_a_proposal_asks_once_with_fixed_words(self):
        self.v['asks']=[dict(key='u1:site',kind='site',name='rafael-vale-portfolio-portfolio-1'),dict(key='falhou:179',kind='falhou',name='pessoa-secreta'),dict(key='u2:site',kind='site',name=None),
                        dict(key='u3:x',kind='apagar tudo',name='x'),dict(key='$(x)',kind='dns'),'texto']
        for _ in range(2):notify.process(self.db,self.v,self.msg.append,self.t+10)
        self.assertEqual(len(self.msg),1)
        self.assertIn('Autonomy · pode reiniciar Portfólio · aprova no servidor',self.msg[0])
        self.assertIn('Precisa de ti · a recuperação falhou',self.msg[0])
        self.assertNotIn('secreta',self.msg[0]);self.assertNotIn('apagar',self.msg[0])
        self.assertEqual(len(self.msg[0].splitlines()),3)
    def test_a_short_automatic_container_is_silent(self):
        change=lambda at,name,kind:dict(at=self.t+at,name=name,kind=kind)
        self.v['changes']=[change(1,'brave_hopper','added'),change(61,'brave_hopper','removed')]
        for at in (30,70,300):notify.process(self.db,self.v,self.msg.append,self.t+at)
        self.assertEqual(self.msg,[])
        self.v['changes']=[change(310,'calm_turing2','added')]
        notify.process(self.db,self.v,self.msg.append,self.t+500)
        self.assertEqual(len(self.msg),1)
    def test_long_preview(self):
        self.v['changes']=[dict(at=self.t+1,name='aegis-preview-20261221-210825-2dbd44',kind='added')]
        notify.process(self.db,self.v,self.msg.append,self.t+182)
        self.assertEqual(len(self.msg),1)

class Extra(unittest.TestCase):
    def test_only_fixed_names_and_fresh_reports_are_added(self):
        report=dict(at=1000,checked=['cpu'],anomalies=['cpu','<script>'],online=1,devices=3,diskDays=12)
        text=notify.extra(report,1100)
        self.assertIn('Fora do habitual: CPU',text)
        self.assertIn('Tailnet: 1/3 online',text)
        self.assertNotIn('script',text)
        self.assertEqual(notify.extra(report,5000),'')
        self.assertEqual(notify.extra(None,1100),'')
        self.assertEqual(notify.extra(dict(at=1000,checked=['room','humidity'],anomalies=['room']),1100),'')
        self.assertIn('2 dispositivo(s) novo(s)',notify.extra(dict(at=1000,newLan=2),1100))
        self.assertEqual(notify.extra(dict(at=1000,newLan=0),1100),'')
