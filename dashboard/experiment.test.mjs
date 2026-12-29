import assert from 'node:assert/strict';
import test from 'node:test';
import { demo, dependencies, replay } from './experiment.mjs';

test('mantém o Pi-hole separado durante uma falha da cadeia MariaDB–Nextcloud', () => {
  const result = replay(demo, dependencies, 1000);
  assert.deepEqual(result.independent.map(incident => incident.root),
    ['mariadb', 'nextcloud', 'pihole']);
  assert.deepEqual(result.correlated.map(incident => incident.root),
    ['mariadb', 'pihole']);
  assert.deepEqual(result.correlated[0].events, demo.slice(0, 2));
});

test('preserva uma falha local do Nextcloud mesmo com a MariaDB em falha', () => {
  const observations = [demo[0], { ...demo[1], signal: 'local' }];
  const result = replay(observations, dependencies, 1000);
  assert.equal(result.correlated.length, 2);
});

test('mantém um incidente próprio quando ambas as dependências são candidatas', () => {
  const redis = { ...demo[0], service: 'redis' };
  const result = replay([demo[0], redis, demo[1]], dependencies, 1000);
  assert.equal(result.correlated.length, 3);
});

test('exclui dependências recuperadas ou fora da janela', () => {
  const recovered = { ...demo[0], state: 'up', at: 1100 };
  assert.equal(replay([demo[0], recovered, demo[1]], dependencies, 1000).correlated.length, 2);
  assert.equal(replay(demo.slice(0, 2), dependencies, 100).correlated.length, 2);
});

test('ignora repetições da mesma falha e abre novo incidente após recuperação', () => {
  const down = demo[0];
  const observations = [down, { ...down, at: 1100 },
    { ...down, state: 'up', at: 1200 }, { ...down, at: 1300 }];
  const result = replay(observations, dependencies, 1000);
  assert.equal(result.independent.length, 2);
  assert.equal(result.correlated.length, 2);
});

test('ensaio sobreposto de 3/12: a correlação junta duas causas conhecidas', async (t) => {
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { analisarEnsaio } = await import('./analisar-ensaio.mjs');
  const file = new URL('../experiments/overlap/trace-20261203.json', import.meta.url);
  // O deploy testa só a pasta dashboard; os dados do ensaio ficam fora dela.
  if (!fs.existsSync(file)) return t.skip('dados do ensaio fora desta cópia');
  const trace = JSON.parse(fs.readFileSync(file));
  const dir = fs.mkdtempSync(join(tmpdir(), 'aegis-overlap-'));
  try {
    const db = new DatabaseSync(join(dir, 'observations.sqlite'));
    db.exec('CREATE TABLE observations(' + trace.columns.join(',') + ')');
    const insert = db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?)');
    for (const row of trace.observations) insert.run(...row);
    db.close();
    fs.writeFileSync(join(dir, 'actions.tsv'), trace.actions.map(a => a.join('\t')).join('\n'));
    const result = analisarEnsaio(dir);
    assert.equal(result.independent.length, 2);
    assert.equal(result.correlated.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Correlação assinala a falha que persiste depois de a causa recuperar',()=>{
  const map={nextcloud:['mariadb']};
  const at=(service,state,time)=>({service,state,signal:service==='mariadb'?'local':'dependency',at:time});
  const start=[at('mariadb','down',0),at('nextcloud','down',1000),at('mariadb','up',5000)];
  const short=replay([...start,at('nextcloud','down',30000)],map,10000).correlated;
  assert.equal(short.length,1);
  assert.equal(short[0].unexplained,undefined);
  const long=replay([...start,at('nextcloud','down',70000)],map,10000).correlated;
  assert.equal(long.length,1);
  assert.equal(long[0].unexplained,true);
});
