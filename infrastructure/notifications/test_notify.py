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
