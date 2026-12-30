#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(id -un) == aegis && $(hostname -s) == aegis-server && $(id -u) == 1000 && $(id -g) == 1000 ]] || { echo "Executa como aegis no servidor original."; exit 1; }
for tool in sudo docker python3 git tar; do command -v "$tool" >/dev/null; done
target=/usr/local/bin/aegis
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cat > "$tmp/aegis" <<'CLI'
#!/usr/bin/python3 -I
"""AEGIS deployment CLI. Single host, fixed loopback ports."""
import argparse,calendar,fcntl,getpass,hashlib,http.client,json,os,re,secrets,signal,socket,sqlite3,subprocess as sp,sys,tempfile,time
from pathlib import Path
V='1.5.0'
H=Path.home()
R=H/'aegis-deployment'
G=H/'aegis-github'
S=R/'state.json'
BASE='aegis-dashboard-v11-5-5-preview'
LABEL='dev.rafaelvale.aegis.managed'
FILES=('shield.sqlite','host.sqlite')
RO=set('/ensaios /monitoring /reports /edge /shield /perimeter /aegis-host/meminfo /aegis-host/rootfs /aegis-host/stat /aegis-host/temperature /aegis-host/uptime /run/secrets/aegis.hash /run/secrets/nextcloud /run/secrets/pihole'.split())
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def cmd(*a):return sp.check_output(a,text=True).strip()
def docker(*a):return cmd('sudo','-n','docker','--host=unix:///var/run/docker.sock',*a)
def inspect(key):
    return json.loads(docker('container','inspect',key))[0]
def env(c,key):
    return next(x.split('=',1)[1] for x in c['Config']['Env'] if x.startswith(key+'='))
def mounts(c):return {m['Destination']:m for m in c['Mounts']}
def hist(c):return Path(mounts(c)['/history']['Source'])
def label(c):return (c['Config'].get('Labels') or {}).get(LABEL)
def get(key):
    c=inspect(key)
    need(c['Id']==key and (c['Name']=='/'+BASE or label(c)=='release'),'Container inesperado')
    need(env(c,'AEGIS_PORT')=='8110' and env(c,'AEGIS_BIND')=='127.0.0.1' and env(c,'AEGIS_ORIGIN').endswith(':8452'),'Porta/origem inesperada')
    m=mounts(c)
    need(set(m)==RO|{'/history'} and m['/history']['RW'] and all(not m[k]['RW'] for k in RO),'Montagens inesperadas')
    return c
def save(s):
    tmp=R/'state.tmp'
    with tmp.open('w') as f:
        json.dump(s,f);f.flush();os.fsync(f.fileno())
    os.replace(tmp,S)
    fd=os.open(R,os.O_RDONLY)
    try:os.fsync(fd)
    finally:os.close(fd)
def snapshot(src,dst):
    dst.mkdir(mode=0o700)
    for name in FILES:
        db=sqlite3.connect((src/name).as_uri()+'?mode=ro',uri=True)
        try:
            dest=sqlite3.connect(dst/name)
            try:
                db.backup(dest)
                need(dest.execute('pragma quick_check').fetchall()==[('ok',)],'SQLite inválido')
                table='shield_v1' if name=='shield.sqlite' else 'host_samples'
                dest.execute('select 1 from '+table+' limit 1')
            finally:dest.close()
        finally:db.close()
def probe(port):
    for path,expected in [('/login',200),('/api/shield/incidents',401)]:
        con=http.client.HTTPConnection('127.0.0.1',port,timeout=3)
        try:
            con.request('GET',path)
            if con.getresponse().status!=expected:return False
        except OSError:return False
        finally:con.close()
    return True
def ready(key,port,after=0):
    end=time.monotonic()+(75 if after else 6)
    while time.monotonic()<end:
        c=inspect(key)
        need(c['State']['Running'],'Container parado')
        if probe(port):
            try:
                db=sqlite3.connect((hist(c)/FILES[0]).as_uri()+'?mode=ro',uri=True)
                try:dns=json.loads(db.execute('select body from shield_v1 where id=1').fetchone()[0])['latest']['dns']
                finally:db.close()
                if dns>after and -5<=time.time()-dns<150:return
            except (sqlite3.Error,TypeError,KeyError,ValueError):pass
        time.sleep(2)
    raise RuntimeError('Falhou a validação HTTP ou a atualização DNS do Shield')
def free(port):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        sock.bind(('127.0.0.1',port))
def uid():return time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(3)
def suites(src):
    # Todas as suites da revisão. Uma lista fixa deixava de fora as mais recentes.
    names=sorted(p.name for p in src.glob('*.test.mjs'))
    need({'experiment.test.mjs','recovery.test.mjs','shield.test.mjs'}<=set(names),'Suites de testes em falta')
    return names
def build(base,ref):
    def git(*args):return cmd('git','-C',G,*args)
    sha=git('rev-parse','--verify','--end-of-options',ref+'^{commit}')
    need(not git('status','--porcelain','--','dashboard'),'Guarda as alterações do dashboard num commit antes de avançar.')
    print('A testar a revisão',sha,flush=True)
    with tempfile.TemporaryDirectory(dir=R) as tmp:
        src=Path(tmp)/'dashboard'
        with tempfile.TemporaryFile() as tar:
            sp.run(['git','-C',G,'archive',sha,'dashboard'],stdout=tar,check=True)
            tar.seek(0)
            sp.run(['tar','-x','-C',tmp],stdin=tar,check=True)
        need(not any(x.is_symlink() for x in src.rglob('*')),'Rever ligações simbólicas')
        # tar inherits 077. Docker COPY assigns root ownership, runtime is UID 1000.
        # Only the three public top-level runtime files need additional read access.
        for item in ('package.json','experiment.mjs','analisar-ensaio.mjs'):
            (src/item).chmod(0o644)
        print('Testes Node',docker('run','--rm','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges:true','--user','1000:1000','--tmpfs','/tmp:rw,noexec,nosuid,size=32m,mode=1777','--mount',f'type=bind,src={src},dst=/src,readonly','-w','/src',base['Image'],'node','--test',*suites(src)).split('ℹ tests')[-1])
        sp.run(['/usr/bin/python3','-I','-B','-c',"import sys,unittest;sys.path.insert(0,'.');unittest.main(module='test_edge')"],cwd=src,check=True)
        image='aegis-release:'+sha[:12]+'-'+secrets.token_hex(3)
        docker('build','--quiet','--label','org.opencontainers.image.revision='+sha,'--label',LABEL+'=build','-t',image,'-f',str(src/'Dockerfile.dashboard'),str(src))
        iid=docker('image','inspect','--format','{{.Id}}',image)
        js='''const fs=require("node:fs");
for (const name of ["package.json","experiment.mjs","analisar-ensaio.mjs","dashboard/server.mjs"])
  fs.accessSync("/app/"+name,fs.constants.R_OK);
import("./analisar-ensaio.mjs").then(()=>console.log("Módulos de arranque legíveis pelo UID 1000"));'''
        print(docker('run','--rm','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges:true','--user','1000:1000','--entrypoint','node',iid,'-e',js))
        return iid
def create(base,image,path,role):
    preview=role=='preview'
    port=8111 if preview else 8110
    origin=env(base,'AEGIS_ORIGIN')[:-4]+('8453' if preview else '8452')
    args=['create','--name','aegis-'+role+'-'+uid(),'--label',LABEL+'='+role,'--network','host','--read-only','--user','1000:1000','--cap-drop','ALL','--security-opt','no-new-privileges:true','--restart','no' if preview else 'unless-stopped','--memory','384m','--pids-limit','128','--tmpfs','/tmp:rw,noexec,nosuid,size=32m,mode=1777','--log-driver','json-file','--log-opt','max-size=10m','--log-opt','max-file=3']
    for k in sorted(RO):
        src=mounts(base)[k]['Source']
        need(Path(src).exists() and ',' not in src,'Montagem indisponível '+k)
        args+=['--mount',f'type=bind,src={src},dst={k},readonly']
    args+=['--mount',f'type=bind,src={path},dst=/history']
    for k,v in dict(BIND='127.0.0.1',PORT=port,ORIGIN=origin,HOST_HISTORY='/history/host.sqlite',SHIELD_DB='/history/shield.sqlite',REPORT_DIR='/reports',PIHOLE=env(base,'AEGIS_PIHOLE')).items():
        args+=['-e',f'AEGIS_{k}={v}']
    return docker(*args,image)
def revision(c):
    return ((c['Config'].get('Labels') or {}).get('org.opencontainers.image.revision') or c.get('Image','?'))[:12]
def event(action,key):
    try:
        c=inspect(key)
        with (R/'history.jsonl').open('a') as f:
            print(json.dumps(dict(utc=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),action=action,container=c['Name'],revision=revision(c))),file=f)
    except Exception:print('Histórico de operações indisponível.',file=sys.stderr)
def health():
    # Avisos sobre o que o dashboard não troca. Não interrompem o doctor.
    problems=0
    def show(*a):
        return dict(x.split('=',1) for x in cmd('systemctl','show',*a).splitlines() if '=' in x)
    for n in ('atmosphere','atmosphere-mqtt'):
        if show('aegis-'+n+'.service','-p','ActiveState').get('ActiveState')!='active':
            problems+=1;print('AVISO serviço parado: aegis-'+n)
    for n in ('aegis-access','aegis-notify','aegis-drill-status','aegis-infrastructure-backup','aegis-cherie-backup','aegis-nextcloud-backup','cherie-backup'):
        if show(n+'.timer','-p','ActiveState').get('ActiveState')!='active':
            problems+=1;print('AVISO temporizador inativo:',n)
        if show(n+'.service','-p','Result').get('Result')!='success':
            problems+=1;print('AVISO última execução falhou:',n)
    # Opcionais: só contam quando estão ligados.
    for n in ('aegis-nexus','aegis-nexus-scan'):
        if show(n+'.timer','-p','ActiveState').get('ActiveState')=='active' and show(n+'.service','-p','Result').get('Result')!='success':
            problems+=1;print('AVISO última execução falhou:',n)
    print('Serviços e backups:',str(problems)+' avisos' if problems else 'sem avisos')
def verdict(x):
    # Decide com o que foi observado. Nunca executa o rollback: só o recomenda.
    bad=[]
    if not x['running']:bad.append('O container parou.')
    if x['oom']:bad.append('Ficou sem memória.')
    if x['restarts']:bad.append(f"Reiniciou {x['restarts']} vez(es).")
    if x['streak']>=3:bad.append(f"Falhou {x['streak']} verificações HTTP seguidas.")
    if bad:return 'REPOR',bad
    doubt=[]
    if x['failed']:doubt.append(f"Falhou {x['failed']} de {x['samples']} verificações HTTP, sem se repetir.")
    if x['dns'] is None or x['dns']>150:doubt.append('O Shield não tem uma leitura DNS recente.')
    if x['errors']:doubt.append(f"O log tem {x['errors']} erro(s) desde o arranque.")
    if x['incidents']:doubt.append('Incidentes abertos depois do arranque: '+', '.join(x['incidents'])+'. Podem não ser desta versão.')
    return ('REVER',doubt) if doubt else ('MANTER',['Sem falhas durante a observação.'])
def ledger(c):
    db=sqlite3.connect((hist(c)/FILES[0]).as_uri()+'?mode=ro',uri=True)
    try:return json.loads(db.execute('select body from shield_v1 where id=1').fetchone()[0])
    finally:db.close()
def verify(s,minutes):
    c=get(s['active'])
    began=calendar.timegm(time.strptime(c['State']['StartedAt'][:19],'%Y-%m-%dT%H:%M:%S'))
    print(f'A observar {c["Name"]} durante {minutes} min. Podes parar com Ctrl+C.',flush=True)
    x=dict(samples=0,failed=0,streak=0);streak=0
    end=time.monotonic()+minutes*60
    while True:
        ok=probe(8110)
        x['samples']+=1
        streak=0 if ok else streak+1
        x['failed']+=not ok
        x['streak']=max(x['streak'],streak)
        if x['streak']>=3 or time.monotonic()>=end:break
        time.sleep(min(15,max(0.1,end-time.monotonic())))
    c=inspect(s['active'])
    x.update(running=c['State']['Running'],oom=c['State']['OOMKilled'],restarts=c['RestartCount'],dns=None,incidents=[])
    try:
        body=ledger(c)
        x['dns']=time.time()-body['latest']['dns']
        x['incidents']=sorted({r['id'].split('.')[0]+'.'+r['id'].split('.')[1] for r in body['rows'] if r['state']=='active' and r['first']>began})
    except (sqlite3.Error,TypeError,KeyError,ValueError,IndexError):pass
    log=sp.run(['sudo','-n','docker','--host=unix:///var/run/docker.sock','logs','--since',c['State']['StartedAt'],s['active']],stdout=sp.PIPE,stderr=sp.STDOUT,timeout=20).stdout.decode(errors='replace')
    x['errors']=sum(any(k in line for k in ('Error:','Shield:','Nexus:','Intelligence:','Autonomy:','EACCES','EROFS')) for line in log.splitlines())
    result,why=verdict(x)
    print(result,'·',f"{x['samples']} verificações, {x['failed']} falhadas")
    for line in why:print(' -',line)
    if result=='REPOR':print('Para voltar à versão anterior: aegis rollback --confirm' if s.get('previous') else 'Sem reserva disponível para rollback.')
    event('verificação '+result.lower(),s['active'])
    return {'MANTER':0,'REVER':3,'REPOR':4}[result]
def retain():
    # Only complete deployment snapshots created by 1.1+. Keep manual backups forever.
    copies=sorted((p for p in R.glob('auto-*') if p.is_dir() and not p.is_symlink() and (p/'.complete').is_file()),reverse=True)
    for path in copies[7:]:
        if time.time()-(path/'.complete').stat().st_mtime<14*86400:continue
        files=list(path.iterdir())
        if any(f.is_symlink() or not f.is_file() or f.name not in (*FILES,'.complete') for f in files):continue
        for f in files:f.unlink()
        path.rmdir()
        print('Cópia automática expirada',path.name)
def stop(key):
    if inspect(key)['State']['Running']:
        docker('stop','-t','30',key)
    state=inspect(key)['State']
    print('Paragem',key[:12],'exit',state['ExitCode'],'OOM',state['OOMKilled'])
    return state['Status']=='exited' and state['ExitCode']==0 and not state['OOMKilled']
def start(key):
    if not inspect(key)['State']['Running']:
        free(8110);docker('start',key)
def recover(s):
    old=s['active']
    get(old)
    if s.get('next'):
        get(s['next']);stop(s['next'])
    start(old)
    need(any(probe(8110) or time.sleep(1) for _ in range(25)),'Verifica a reposição da versão anterior')
    save(dict(active=old,previous=s.get('previous')))
    event('recuperação',old)
    print('Versão anterior reposta. Verifica aegis doctor.')
def switch(s,image=None):
    old=s['active'];base=get(old)
    rollback=image is None
    target=s.get('previous') if rollback else None
    if rollback:
        need(target and not get(target)['State']['Running'],'Sem reserva gerida disponível')
    else:ready(old,8110)
    need(base['State']['Running'],'Versão atual parada')
    tx=dict(s,pending=True,next=target)
    save(tx)
    try:
        event('início de rollback' if rollback else 'início de deploy',old)
        clean=stop(old)
        if not clean:
            need(not inspect(old)['State']['OOMKilled'],'OOM ao parar produção')
            print('Aviso de paragem não limpa. A verificar as bases antes de prosseguir.')
        dst=R/('auto-'+uid())
        snapshot(hist(base),dst)
        (dst/'.complete').touch()
        print('Cópia anterior',dst)
        if not rollback:
            live=R/('history-'+uid())
            snapshot(dst,live)
            target=create(base,image,live,'release')
            tx['next']=target;save(tx)
        at=time.time()
        start(target)
        ready(target,8110,at)
        save(dict(active=target,previous=old))
    except BaseException:
        if target:diagnostic(target)
        event('transição falhou',old)
        recover(tx)
        raise
    event('rollback' if rollback else 'deploy',target)
    print('Versão ativa',get(target)['Name'],env(base,'AEGIS_ORIGIN'))
def diagnostic(key):
    try:
        info=inspect(key)
        st=info['State']
        dest=R/('failure-'+uid()+'.log')
        with dest.open('xb') as f:
            sp.run(['sudo','-n','docker','--host=unix:///var/run/docker.sock','logs','--tail','80',key],stdout=f,stderr=sp.STDOUT,timeout=10)
        text=dest.read_text(errors='replace')
        codes=[x for x in ('EACCES','ENOENT','EADDRINUSE','ERR_MODULE_NOT_FOUND','ERR_INVALID_PACKAGE_CONFIG','ERR_SQLITE_ERROR','EROFS','Shield:','SyntaxError','TypeError') if x in text]
        print('Diagnóstico',info['Name'],'estado',st['Status'],'exit',st['ExitCode'],'OOM',st['OOMKilled'],'sinais',codes)
        print('Log privado',dest,'(não partilhar sem rever)')
    except Exception:print('Não foi possível recolher o diagnóstico.')
def secret(path,ask):
    # Só pede o que falta. Escreve num ficheiro novo, legível apenas pelo dono.
    if path.is_file() and path.stat().st_size:return
    value=ask()
    with open(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600),'w') as f:f.write(value)
def ask_login():
    print('Cria a palavra-passe do dashboard, com pelo menos 16 caracteres.')
    first=getpass.getpass('Palavra-passe: ')
    need(len(first)>=16 and len(first.encode())<=512,'Usa pelo menos 16 caracteres.')
    need(first==getpass.getpass('Repete: '),'Não coincidem.')
    salt=secrets.token_bytes(16)
    return salt.hex()+':'+hashlib.scrypt(first.encode(),salt=salt,n=32768,r=8,p=1,dklen=32,maxmem=64*1024*1024).hex()+'\n'
def sensor():
    for name in sorted(Path('/sys/class/hwmon').glob('hwmon*/temp*_label')):
        try:
            if name.read_text().strip()=='Package id 0':return Path(str(name)[:-6]+'_input').resolve()
        except OSError:pass
def sources(conf):
    # O que o dashboard lê. As fontes opcionais em falta apontam para um ficheiro sem dados.
    empty=conf/'sem-dados'
    cloud=conf/'nextcloud.credentials'
    aegis=H/'aegis'
    return {'/ensaios':aegis/'ensaios','/monitoring':aegis/'monitoring/data','/reports':aegis/'telemetry','/edge':Path('/var/lib/aegis-edge/public'),
        '/shield':Path('/var/lib/aegis-shield'),'/perimeter':Path('/var/lib/aegis-perimeter'),'/aegis-host/meminfo':Path('/proc/meminfo'),
        '/aegis-host/stat':Path('/proc/stat'),'/aegis-host/uptime':Path('/proc/uptime'),'/aegis-host/rootfs':Path('/etc/debian_version'),
        '/aegis-host/temperature':sensor() or empty,'/run/secrets/aegis.hash':conf/'aegis.hash','/run/secrets/pihole':conf/'pihole.password',
        '/run/secrets/nextcloud':cloud if cloud.is_file() else empty}
def init(ref,origin,pihole,history):
    need(not S.exists() and not managed(),'Já existe uma instalação. Usa aegis deploy.')
    need(BASE not in docker('ps','-a','--format','{{.Names}}').split(),'Existe a instalação original. Usa aegis status.')
    need(origin and re.fullmatch(r'https://[A-Za-z0-9.-]+:8452',origin),'Indica --origin https://NOME.ts.net:8452')
    need(pihole and re.fullmatch(r'[0-9]{1,3}(\.[0-9]{1,3}){3}',pihole),'Indica --pihole com o IPv4 onde o Pi-hole responde por DNS.')
    src=Path(history).resolve() if history else None
    need(not src or all((src/x).is_file() for x in FILES),'A pasta de --history não tem shield.sqlite e host.sqlite.')
    free(8110);free(8111)
    conf=H/'.config/aegis';conf.mkdir(mode=0o700,parents=True,exist_ok=True)
    secret(conf/'sem-dados',lambda:'\n')
    secret(conf/'aegis.hash',ask_login)
    secret(conf/'pihole.password',lambda:getpass.getpass('Palavra-passe de aplicação do Pi-hole (oculta): ').strip())
    paths=sources(conf)
    for k in ('/ensaios','/monitoring','/reports'):paths[k].mkdir(mode=0o700,parents=True,exist_ok=True)
    for path in (Path('/var/lib/aegis-edge'),paths['/edge'],paths['/perimeter']):
        if not path.exists():cmd('sudo','-n','install','-d','-o','1000','-g','1000','-m','700',str(path))
    if not paths['/shield'].exists():cmd('sudo','-n','install','-d','-o','root','-g','1000','-m','750',str(paths['/shield']))
    docker('pull','--quiet','node:24-bookworm-slim')
    base={'Image':docker('image','inspect','--format','{{.Id}}','node:24-bookworm-slim'),
        'Config':{'Env':['AEGIS_ORIGIN='+origin,'AEGIS_PIHOLE='+pihole]},'Mounts':[{'Destination':k,'Source':str(v)} for k,v in paths.items()]}
    image=build(base,ref)
    live=R/('history-'+uid())
    if src:snapshot(src,live);print('Histórico restaurado de',src)
    else:live.mkdir(mode=0o700)
    key=create(base,image,live,'release')
    try:
        at=time.time()
        start(key);ready(key,8110,at)
    except BaseException:
        diagnostic(key)
        stop(key);docker('rm',key)
        print('Nada ficou ativo. Corrige o problema e repete aegis init.')
        raise
    save(dict(active=key,previous=None))
    event('primeira instalação',key)
    print('Versão ativa',get(key)['Name'],origin)
    print('Falta publicar o acesso privado: sudo tailscale serve --bg --https=8452 http://127.0.0.1:8110')
def preview(base,image,keep):
    free(8111)
    path=R/('preview-'+uid())
    snapshot(hist(base),path)
    key=create(base,image,path,'preview')
    try:
        at=time.time()
        docker('start',key)
        ready(key,8111,at)
        print('Preview validada em 127.0.0.1:8111')
    except BaseException:
        diagnostic(key)
        stop(key);raise
    if not keep:
        if not stop(key):
            diagnostic(key)
            raise RuntimeError('Preview sem encerramento limpo. Produção preservada.')
        # Read both files again after shutdown, without modifying their contents.
        for name in FILES:
            db=sqlite3.connect((path/name).as_uri()+'?mode=ro',uri=True)
            try:need(db.execute('pragma quick_check').fetchall()==[('ok',)],'SQLite da preview inválido')
            finally:db.close()
        event('preview verificada',key)
        print('Preview encerrada com exit 0 e SQLite íntegro.')
    return key
def managed():
    return docker('ps','-aq','--no-trunc','--filter','label='+LABEL).split()
def cleanup(s,close=False):
    for k in managed():
        if k in (s['active'],s.get('previous')):continue
        c=inspect(k)
        if label(c) not in ('release','preview') or hist(c).parent!=R:continue
        if close and label(c)=='preview':stop(k)
        if not inspect(k)['State']['Running']:
            docker('rm',k);print('Retirado',c['Name'])
    if close:return
    retain()
    tags=docker('image','ls','--filter','label='+LABEL+'=build','--format','{{.Repository}}:{{.Tag}}').split()
    ids=docker('ps','-aq','--no-trunc').split()
    used=images_in_use(ids)
    for tag in tags:
        if not tag.startswith('aegis-release:'):continue
        info=json.loads(docker('image','inspect',tag))[0]
        if info['Id'] not in used and (info['Config'].get('Labels') or {}).get(LABEL)=='build':
            docker('image','rm','--no-prune',tag)

def images_in_use(ids):
    # Um contentor temporário pode desaparecer entre o ps e o inspect.
    used=set()
    for key in ids:
        try:used.add(docker('inspect','--format','{{.Image}}',key))
        except sp.CalledProcessError:pass
    return used
def main():
    parser=argparse.ArgumentParser(description='AEGIS • Debian / dashboard')
    parser.add_argument('action',choices='init status doctor verify deploy rollback backup logs cleanup version preview close recover test history'.split())
    parser.add_argument('ref',nargs='?',default='HEAD')
    parser.add_argument('--confirm',action='store_true')
    for x in ('--origin','--pihole','--history'):parser.add_argument(x,help='só para init')
    a=parser.parse_args();op=a.action
    if op=='history':
        file=R/'history.jsonl'
        if not file.exists():print('Sem operações registadas desde a instalação da v1.1.')
        else:
            for line in file.read_text().splitlines()[-20:]:
                entry=json.loads(line)
                print(entry['utc'],entry['action'],entry['revision'],entry['container'])
        return
    if op=='version':print('AEGIS CLI',V);return
    need(os.getuid()==1000 and os.getgid()==1000 and socket.gethostname().split('.')[0]=='aegis-server','Executar como aegis no servidor original')
    os.umask(0o077);R.mkdir(exist_ok=True)
    lock=(R/'lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    sp.run(['sudo','-v'],check=True)
    if op=='init':
        init(a.ref,a.origin,a.pihole,a.history);return
    if not S.exists():
        need(BASE in docker('ps','-a','--format','{{.Names}}').split(),'Servidor novo. Começa por aegis init.')
        b=inspect(BASE)
        need(b['State']['Running'] and b['Image'].startswith('sha256:328162038dd4'),'Rever versão inicial')
        get(b['Id']);save(dict(active=b['Id'],previous=None))
    s=json.loads(S.read_text())
    if s.get('pending'):
        need(op=='recover','Transição interrompida. Executa aegis recover')
        recover(s);return
    c=get(s['active'])
    if op in ('status','doctor'):
        print('CLI',V,'| revisão ou imagem',revision(c))
        print('Ativa',c['Name'],c['State']['Status'],env(c,'AEGIS_ORIGIN'))
        print('Reserva',get(s['previous'])['Name'] if s.get('previous') else 'disponível após primeiro deploy')
        if op=='doctor':
            ready(c['Id'],8110)
            print('Login 200 • API 401 • Shield com DNS recente')
            for n in ('edge','perimeter','shield-docker','recovery-status'):
                print(n,cmd('systemctl','is-active','aegis-'+n+'.timer'))
            health()
    elif op=='verify':
        minutes=5 if a.ref=='HEAD' else int(a.ref) if a.ref.isdigit() else 0
        need(1<=minutes<=60,'Indica entre 1 e 60 minutos. Exemplo: aegis verify 5')
        sys.exit(verify(s,minutes))
    elif op=='backup':
        dst=R/('snapshot-'+uid());snapshot(hist(c),dst);print(dst)
    elif op=='logs':sp.run(['sudo','-n','docker','--host=unix:///var/run/docker.sock','logs','--tail','50',c['Id']],check=True)
    elif op in ('cleanup','close'):cleanup(s,op=='close')
    elif op=='rollback':
        need(a.confirm,'Retoma a base anterior. As alterações recentes ficam na cópia local. Usa aegis rollback --confirm')
        switch(s)
    elif op=='recover':print('Sem transação pendente.')
    else:
        ready(c['Id'],8110);free(8111)
        image=build(c,a.ref)
        test_key=preview(c,image,op=='preview')
        if op=='test':
            docker('rm',test_key)
            ready(c['Id'],8110)
            print('Teste concluído. Produção preservada.')
        if op=='preview':print('Para acesso privado opcional, verifica se 8453 está livre com sudo tailscale serve status.')
        if op=='deploy':
            sp.run(['sudo','-v'],check=True)
            switch(s,image)
            cleanup(json.loads(S.read_text()))
if __name__=='__main__':
    signal.signal(signal.SIGTERM,lambda *_:sys.exit(1))
    try:main()
    except KeyboardInterrupt:sys.exit('Interrompido.')
    except Exception as e:
        print('AEGIS:',str(e) if isinstance(e,RuntimeError) else type(e).__name__,file=sys.stderr)
        sys.exit(1)
CLI
/usr/bin/python3 -I -B "$tmp/aegis" version
sudo -v
if [[ -e "$target" || -L "$target" ]]; then
  if ! cmp -s "$tmp/aegis" "$target"; then
    [[ -f "$target" && ! -L "$target" && "$(sha256sum "$target" | cut -d' ' -f1)" == "c03b91982a29dfd7e3f292ed97c16b30e9cdb2e2d391546bf85fffd5164d7ff4" ]] || { echo "CLI diferente da 1.4.0 original. Preservada."; exit 1; }
    mkdir -p "$HOME/aegis-deployment"
    cp -n "$target" "$HOME/aegis-deployment/aegis-1.4.0.bak"
    staged=$(sudo mktemp /usr/local/bin/.aegis.XXXXXXXX)
    sudo install -o root -g root -m 755 "$tmp/aegis" "$staged"
    sudo mv -T "$staged" "$target"
  fi
elif command -v aegis >/dev/null; then
  echo "Já existe outro comando aegis. Preservado."; exit 1
else
  sudo install -o root -g root -m 755 "$tmp/aegis" "$target"
fi
if [[ ! -e "$HOME/aegis-deployment/state.json" ]] && ! sudo docker container inspect aegis-dashboard-v11-5-5-preview >/dev/null 2>&1; then
  echo 'CLI instalada num servidor novo. Segue infrastructure/platform/README.md'
  exit 0
fi
"$target" doctor
"$target" backup
echo 'Instalação verificada. Nenhuma troca de produção foi pedida.'
if [[ ${1:-} == --test ]]; then
  "$target" test
  "$target" doctor
  "$target" version
fi
