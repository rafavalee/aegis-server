import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const validPassword = value => typeof value === 'string' && value.length >= 16 && Buffer.byteLength(value) <= 512;
export async function passwordHash(password) {
  if (!validPassword(password)) throw new Error('Usa pelo menos 16 caracteres e até 512 bytes.');
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await derive(password, salt, 32, options)).toString('hex');
}
export function passwordVerifier(record) {
  if (!/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(record)) throw new Error('Ficheiro de autenticação inválido.');
  const [salt, hash] = record.split(':').map(value => Buffer.from(value, 'hex'));
  return async password => validPassword(password) && timingSafeEqual(hash, await derive(password, salt, 32, options));
}
