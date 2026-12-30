from contextlib import closing
import unittest,sqlite3
from unittest.mock import patch
import edge

class TestEdge(unittest.TestCase):
    def test_stats(self):
        row={'count':12,'dimensions':{'edgeResponseStatus':503},'sum':{'edgeResponseBytes':900}}
        self.assertEqual(edge.aggregate({'day':[row],'recent':[]},'host')['day'],dict(requests=12,bytes=900,e4=0,e5=12,codes={503:12}))
        self.assertEqual(edge.aggregate({'day':[{'action':'block'}]*8},None)['actions'],{'block':8})
        with self.assertRaises(ValueError):edge.aggregate({'day':None},None)

    def test_windows(self):
        with closing(sqlite3.connect(':memory:')) as db:
            for i in range(13):
                t=1800000000+i*300
                r=edge.history(db,dict(at=t,end=t-300,probes=[{'code':c} for c in (503,404,200)],
                  traffic=[{'recent':{'requests':600 if i==12 else 10}},{},{}]))
                self.assertEqual(r['probes'][1]['failures'],0)
                if i<12:self.assertIsNone(r['traffic'][0]['spike'])
            self.assertTrue(r['traffic'][0]['spike'])
            self.assertEqual(r['probes'][0]['failures'],13)
            t+=8*86400
            r=edge.history(db,dict(at=t,end=t-300,probes=[{'code':0} for _ in range(3)],traffic=[{}, {}, {}]))
            self.assertEqual(r['probes'][0]['failures'],1)
            self.assertEqual(db.execute('select count(*) from samples').fetchone()[0],1)

    def test_one_visit_is_not_a_spike(self):
        with closing(sqlite3.connect(':memory:')) as db:
            for i,n in enumerate([7]*12+[130,132,137,226]):
                t=1800000000+i*300
                r=edge.history(db,dict(at=t,end=t-300,probes=[{'code':c} for c in (200,404,200)],traffic=[{'recent':{'requests':n}},{},{}]))
            self.assertIs(r['traffic'][0]['spike'],False)

    @patch('edge.request',side_effect=TimeoutError())
    def test_outage(self,request):
        r=edge.collect(1800000000,['a','b'],'hidden')
        self.assertEqual(r['probes'][0]['code'],0)
        self.assertIn('error',r['waf'][1])
        self.assertNotIn('hidden',str(r))

    @patch('edge.request')
    def test_free_events(self,req):
        req.return_value.__enter__.return_value.read.return_value=b'{"data":{"viewer":{"zones":[{"day":[{"action":"log"},{"action":"block"}]}]}}}'
        result=edge.query('a'*32,'hidden',1800000000)
        self.assertEqual(result['total'],2)
        q=req.call_args.args[1]['query']
        self.assertIn('firewallEventsAdaptive(',q)
        self.assertNotIn('Groups',q)
        self.assertNotIn('hidden',q)
        self.assertTrue(edge.aggregate({'day':[{'action':'block'}]*1000},None)['limitReached'])
        self.assertEqual(edge.aggregate({'day':[]},None)['total'],0)

    @patch('edge.request')
    def test_denial(self,req):
        req.return_value.__enter__.return_value.read.return_value=b'{"errors":[{"message":"hidden does not have access to the path"}]}'
        self.assertEqual(edge.query('a'*32,'hidden',1800000000),{'error':'acesso ao conjunto de dados recusado'})

    def test_geo(self):
        import json
        with patch('edge.request') as req:
            rows=[dict(count=3,dimensions=dict(clientCountryName=k)) for k in ('PT','US','unknown')]
            req.return_value.__enter__.return_value.read.return_value=json.dumps({'data':{'viewer':{'zones':[{'geo':rows}]}}})
            self.assertEqual(edge.countries('a'*32,'hidden',1800000000,edge.HOSTS[0]),{'counts':{'PT':3,'US':3,'XX':3}})
            self.assertNotIn('hidden',str(req.call_args.args[1]))

    def test_stats_latency(self):
        samples=[dict(at=300*i,probes=[dict(code=200 if i else 0,ms=i*10)]) for i in range(21)]
        self.assertEqual(edge.stats(samples+samples,0),dict(ok=20,n=21,mean=105,p50=100,p95=190))
        self.assertIsNone(edge.stats([],0)['mean'])

    def test_daily_legacy(self):
        with closing(sqlite3.connect(':memory:')) as db:
            for t in (8640000-600,8640000+300):
                r=dict(at=t,end=t-300,probes=[{'code':c,'ms':70} for c in (200,404,200)],
                       traffic=[{'day':{'requests':10}},{},{}],waf=[{},{}])
                edge.history(db,r)
            edge.intelligence(db,r)
            self.assertEqual(r['daily']['services'][1]['ok'],1)
            self.assertEqual(r['daily']['services'][0]['http']['requests'],10)
            self.assertEqual(db.execute('select count(*) from reports').fetchone()[0],1)

    def test_alert_dedup(self):
        with closing(sqlite3.connect(':memory:')) as db:
            messages=[]
            r=dict(probes=[dict(code=0,expected=200,failures=1)])
            edge.notify(db,r,messages.append)
            self.assertFalse(messages)
            r['probes'][0]['failures']=2
            with self.assertRaises(RuntimeError):edge.notify(db,r,lambda _: (_ for _ in ()).throw(RuntimeError()))
            edge.notify(db,r,messages.append)
            edge.notify(db,r,messages.append)
            r['probes'][0]['code']=200
            edge.notify(db,r,messages.append)
            self.assertEqual(len(messages),2)
            self.assertIn('recuperado',messages[1])
