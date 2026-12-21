import unittest,json
from access import classify,devices

class Access(unittest.TestCase):
    def test_journal(self):
        for cmd,msg,kind in [('sshd-session','Accepted publickey for user','sshOK'),
                             ('sshd','Failed password for user','sshFail'),
                             ('sshd-auth','Failed publickey for user','sshFail'),
                             ('sudo','pam_unix(sudo:session): session opened for user root','sudoOpen'),
                             ('sudo','pam_unix(sudo:session): session closed','sudoEnd')]:
            d=dict(_COMM=cmd,_UID='0',MESSAGE=msg)
            self.assertEqual(classify(d),kind)
            self.assertIsNone(classify(dict(d,_UID='1000')))
    def test_unrelated(self):
        self.assertIsNone(classify(dict(_COMM='sudo',_UID='0',MESSAGE='COMMAND=Failed password')))
    def test_baseline(self):
        d=dict(BackendState='Running',Peer={'k':dict(ID='PRIVATE1',Online=False)})
        a,state=devices(d,100,None)
        self.assertEqual(a['changes'],[])
        d['Peer']['k']['Online']=True
        d['Peer']['k2']=dict(ID='PRIVATE2',Online=True)
        b,state=devices(d,200,state)
        self.assertEqual(len(b['changes']),1)
        self.assertNotIn('PRIVATE',json.dumps([state,b]))
        self.assertEqual(a['peers'][0]['ref'],b['peers'][0]['ref'])
        self.assertEqual(devices(d,300,state)[0]['changes'],b['changes'])
    def test_invalid(self):
        for d in [dict(BackendState='Stopped',Peer={}),dict(BackendState='Running',Peer={'x':{}})]:
            with self.assertRaises(ValueError):devices(d,1,None)
    def test_sudo_real_uid(self):
        d=dict(_COMM='sudo',_UID='1000',_EXE='/usr/bin/sudo',MESSAGE='pam_unix(sudo:session): session opened for user root')
        self.assertEqual(classify(d),'sudoOpen')
        self.assertIsNone(classify(dict(d,_EXE='/tmp/sudo')))
        del d['_EXE']
        self.assertEqual(classify(dict(d,_TRANSPORT='syslog')),'sudoOpen')
        self.assertIsNone(classify(d))
    def test_duplicate_names(self):
        d=dict(BackendState='Running',Peer={i:dict(ID=i,Online=False,HostName='Rafael') for i in ['a','b']})
        v,state=devices(d,100,None)
        self.assertEqual([x['host'] for x in v['peers']],['Rafael','Rafael'])
        self.assertNotEqual(v['peers'][0]['ref'],v['peers'][1]['ref'])
        self.assertNotIn('Rafael',json.dumps(state))
