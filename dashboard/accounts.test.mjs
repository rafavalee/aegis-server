import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {allows,areaOf,moduleOf,AREAS,readAccounts} from './dashboard/accounts.mjs';
import {installAuth} from './dashboard/auth.mjs';
import {passwordHash} from './dashboard/password.mjs';
import {base32,totpCode} from './dashboard/totp.mjs';
import {quota,serverState,shareSummary} from './dashboard/vault.mjs';

const viewer=(...areas)=>({name:'ana',areas});
test('Accounts · read only, by area, and closed by default',()=>{
  const a=viewer('atmosphere');
  assert.ok(allows(a,'GET','/api/atmosphere/24h')&&allows(a,'GET','/')&&allows(a,'GET','/assets/index-a.js')&&allows(a,'GET','/api/eu'));
  for(const [m,p] of [['POST','/api/room-device'],['GET','/api/shield/incidents'],['GET','/API/Shield/incidents'],['GET','/api/vault/ficheiros'],['GET','/api/avisos'],
    ['GET','/api/nova-rota'],['GET','/api'],['GET','/api/'],['GET','/api//shield'],['GET','//api/shield/incidents'],['GET','/%61pi/shield/incidents'],['GET','/assets/../api/shield'],['DELETE','/']])
    assert.equal(allows(a,m,p),false,m+' '+p);
  assert.equal(allows(null,'POST','/api/vault/x'),true);
  const all=viewer(...Object.keys(AREAS));
  assert.equal(allows(all,'GET','/api/vault/estado'),false);
  assert.equal(allows(all,'GET','/api/vault/ficheiro'),false);
  assert.ok(allows(viewer('link'),'GET','/api/portal')&&!allows(viewer('link'),'POST','/api/portal')&&!allows(viewer('core'),'GET','/api/portal'));
  assert.deepEqual(['/api/vault/x','/API/Vault','/api/room-device','/api/vaultx','/api/avisos'].map(moduleOf),['vault','vault','atmosphere',null,null]);
  assert.equal(allows(all,'POST','/api/shield/incidents/x/actions'),false);
});
test('Accounts · every API route of the server is owned by an area or by the main account',()=>{
  const mainOnly=new Set(['vault','avisos','eu','modulos','sessoes','contas','alteracoes','configuracao']),seen=new Set();
  for(const f of ['server.mjs','device.mjs','vault.mjs','auth.mjs'])
    for(const [,path] of readFileSync(new URL('./dashboard/'+f,import.meta.url),'utf8').matchAll(/app\.(?:get|post|put)\('(\/api\/[^']+)'/g)){
      const name=path.split('/')[2];seen.add(name);
      assert.ok(mainOnly.has(name)?areaOf(path)===null:areaOf(path),path);
    }
  assert.ok(seen.size>=12);
});
test('Accounts · malformed rows and a missing table grant nothing',()=>{
  const db=new DatabaseSync(':memory:');
  assert.deepEqual(readAccounts(db),[]);
  db.exec('CREATE TABLE ac_user(name,password,secret,areas,created)');
  const put=(n,p,s,a)=>db.prepare('INSERT INTO ac_user VALUES (?,?,?,?,1)').run(n,p,s,a),hash='a'.repeat(32)+':'+'b'.repeat(64);
  put('ana',hash,null,'core,vault,__proto__');put('rui','x',null,'core');put('eva',hash,'curto','core');put('zé',hash,null,'core');put('ivo',hash,null,'vault');
  assert.deepEqual(readAccounts(db).map(a=>[a.name,a.areas]),[['ana',['core']]]);
});
test('Accounts · login, live permissions, second factor and immediate removal',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'accounts-')),file=join(dir,'hash'),pw='temporary test passphrase',secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  try{
    writeFileSync(file,await passwordHash(pw));
    const viewerHash=await passwordHash('another long passphrase');
    let list=[{name:'ana',password:viewerHash,secret:null,areas:['core']}];
    const routes={},uses=[];
    const auth=installAuth({get:(p,h)=>{routes['GET '+p]=h;},use:h=>uses.push(h),post:(p,...h)=>{routes[p]=h.at(-1);}},null,'https://example.test',file,()=>{},()=>list);
    const login=async body=>{
      const res={status(c){this.code=c;return this;},type(){return this;},send(b){this.body=b;return this;},set(k,v){if(k==='Set-Cookie')this.cookie=v;return this;},redirect(c){this.code=c;}};
      await routes['/login']({body,headers:{}},res);
      return res;
    };
    const visit=(cookie,method,path)=>{
      let out='next';
      const res={status(c){out=c;return this;},json(){},sendStatus(c){out=c;},redirect(){out='login';}};
      uses.at(-1)({headers:{cookie},method,path},res,()=>{});
      return out;
    };
    assert.equal((await login({password:'another long passphrase'})).code,401);
    assert.equal((await login({user:'ana',password:pw})).code,401);
    assert.equal((await login({user:'nobody',password:pw})).code,401);
    const main=(await login({password:pw,user:''})).cookie,ana=(await login({password:'another long passphrase',user:' Ana '})).cookie;
    assert.equal(visit(main,'POST','/api/vault/x'),'next');
    assert.deepEqual([visit(ana,'GET','/api/servidor'),visit(ana,'GET','/api/shield/incidents'),visit(ana,'POST','/api/servidor')],['next',403,403]);
    assert.deepEqual([auth.may({headers:{cookie:ana}},'core'),auth.may({headers:{cookie:ana}},'link'),auth.may({headers:{}},'core'),auth.may({headers:{cookie:main}},'link')],[true,false,false,true]);
    list=[{...list[0],areas:['link']}];
    assert.deepEqual([visit(ana,'GET','/api/servidor'),visit(ana,'GET','/api/nexus/rede')],[403,'next']);
    list=[{...list[0],secret}];
    assert.equal((await login({password:'another long passphrase',user:'ana'})).code,401);
    const code=totpCode(base32(secret),Math.floor(Date.now()/30000));
    assert.equal((await login({password:'another long passphrase',user:'ana',code})).code,303);
    list=[];
    assert.equal(visit(ana,'GET','/api/nexus/rede'),401);
    assert.equal(visit(main,'GET','/api/servidor'),'next');
  }finally{rmSync(dir,{recursive:true});}
});
test('Vault · state is parsed defensively and only live unprotected links are listed',()=>{
  assert.deepEqual(quota('<d:quota-used-bytes>1024</d:quota-used-bytes><d:quota-available-bytes>-3</d:quota-available-bytes>'),{used:1024,free:null,unlimited:true});
  assert.equal(quota('<x/>'),null);
  assert.deepEqual(serverState({installed:true,versionstring:'32.0.1',maintenance:false}),{version:'32.0.1',maintenance:false,needsUpgrade:false});
  assert.equal(serverState(null),null);
  const s=shareSummary({ocs:{data:[{share_type:0,path:'/a'},{share_type:3,path:'/b',password:'x',expiration:null},{share_type:3,path:'/c',expiration:null},
    {share_type:3,path:'/d',expiration:'2020-01-01 00:00:00'}]}});
  assert.deepEqual([s.total,s.links,s.unprotected,s.noExpiry,s.review.map(r=>r.path)],[4,3,2,2,['/c']]);
  assert.equal(shareSummary({}),null);
});
