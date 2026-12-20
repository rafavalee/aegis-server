import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function summarize(data, receipt, now = Date.now()/1000) {
  const { measured, timer, result, archive, count, snapshots } = data;
  const time = t => Number.isSafeInteger(t) && t > 0 && t <= now+60;
  if (!time(measured) || !time(archive.published) || typeof timer !== 'boolean' ||
      !['failed','success','unknown'].includes(result) || !Number.isSafeInteger(count) ||
      !Number.isSafeInteger(archive.bytes) || archive.bytes < 0 ||
      !/^[a-f0-9]{64}$/.test(archive.digest) || typeof archive.verified !== 'boolean' ||
      !Array.isArray(snapshots) || snapshots.length !== Math.min(count,20)) throw Error('Invalid report');
  const history = snapshots.map(({id,at,full}) => {
    if (typeof id !== 'string' || !/^[a-f0-9]{8}$/.test(id) || !time(at) || typeof full !== 'boolean') throw Error('Invalid snapshot');
    return {id,at,full};
  });
  const alerts = [];
  if (now-measured > 3600) alerts.push('Recolha desatualizada há mais de uma hora.');
  if (!timer) alerts.push('Agendamento inativo no ASUS.');
  if (result === 'failed') alerts.push('A última execução do serviço falhou.');
  if (!archive.verified) alerts.push('Falha na verificação SHA-256 do arquivo.');
  if (now-archive.published > 30*3600) alerts.push('Arquivo com mais de 30 horas.');
  if (!history[0]?.full) alerts.push('Sem cópia completa no snapshot mais recente.');
  if (history[0]?.at > archive.published+1) alerts.push('Existe um snapshot posterior ao arquivo publicado.');
  const pc = time(receipt?.at) && archive.verified && receipt.digest === archive.digest ? receipt.at : null;
  return {measured,result,alerts,count,history,pc,bytes:archive.bytes,published:archive.published,verified:archive.verified,timer};
}

export function recovery(dir) {
  const read = name => JSON.parse(readFileSync(join(dir,name),'utf8'));
  let receipt;
  try { receipt = read('cherie-pc.json'); } catch { /* Optional receipt */ }
  return summarize(read('recovery.json'), receipt);
}
