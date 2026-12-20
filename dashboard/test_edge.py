import unittest,sqlite3
from unittest.mock import patch
import edge

class TestEdge(unittest.TestCase):
    def test_stats(self):
        row={'count':12,'dimensions':{'edgeResponseStatus':503},'sum':{'edgeResponseBytes':900}}
        self.assertEqual(edge.aggregate({'day':[row],'recent':[]},'host')['day'],dict(requests=12,bytes=900,e4=0,e5=12))
        self.assertEqual(edge.aggregate({'day':[{'action':'block'}]*8},None)['actions'],{'block':8})
        with self.assertRaises(ValueError):edge.aggregate({'day':None},None)

    def test_windows(self):
        with sqlite3.connect(':memory:') as db:
            for i in range(13):
                t=1800000000+i*300
                r=edge.history(db,dict(at=t,end=t-300,probes=[{'code':c} for c in (503,404,200)],
                  traffic=[{'recent':{'requests':120 if i==12 else 10}},{},{}]))
                self.assertEqual(r['probes'][1]['failures'],0)
                if i<12:self.assertIsNone(r['traffic'][0]['spike'])
            self.assertTrue(r['traffic'][0]['spike'])
            self.assertEqual(r['probes'][0]['failures'],13)
            t+=8*86400
            r=edge.history(db,dict(at=t,end=t-300,probes=[{'code':0} for _ in range(3)],traffic=[{}, {}, {}]))
            self.assertEqual(r['probes'][0]['failures'],1)
            self.assertEqual(db.execute('select count(*) from samples').fetchone()[0],1)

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
