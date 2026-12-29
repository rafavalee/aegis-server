// TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s) sem dependências externas.
import { createHmac, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(text) {
  let bits = 0, value = 0;
  const bytes = [];
  for (const char of text) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Segredo inválido.');
    value = ((value << 5) | index) & 0xfffff;
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  return Buffer.from(bytes);
}

export function totpCode(key, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// Devolve o intervalo aceite (±30 s) ou null. `used` impede repetir um código.
export function totpStep(secret, code, used = 0, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current - 1, current, current + 1]) {
    if (step > used && timingSafeEqual(Buffer.from(totpCode(base32(secret), step)), Buffer.from(code))) return step;
  }
  return null;
}

// Linha 1: palavra-passe (scrypt). Linha 2 opcional: "totp:<segredo base32>".
export function authRecord(text) {
  const [password, second, ...rest] = text.trim().split('\n').map(line => line.trim());
  const secret = second?.match(/^totp:([A-Z2-7]{32})$/)?.[1];
  if (rest.length || (second !== undefined && !secret)) throw new Error('Ficheiro de autenticação inválido.');
  return { password, secret: secret ?? null };
}
