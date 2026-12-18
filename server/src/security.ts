import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { config } from './config.js';
import { equal, hash } from './http.js';

async function derive(password: string, salt: string) {
  return new Promise<string>((resolve,reject) => {
    scryptCallback(password,salt,64,{ N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key.toString('hex')));
  });
}
export async function encryptPassword(password: string) {
  const salt = randomBytes(24).toString('hex');
  return salt + '.' + await derive(password,salt);
}
export async function matchesPassword(password: string, encoded?: string) {
  const [salt, expected] = encoded?.split('.') ?? ['where2buy-dummy-salt','0'.repeat(128)];
  return equal(await derive(password,salt),expected) && Boolean(encoded);
}
export function sealMfa(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',Buffer.from(hash(config.SESSION_SECRET ?? ''),'hex'),iv);
  const data = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(part => part.toString('hex')).join('.');
}
export function openMfa(encoded: string) {
  const [iv,tag,data] = encoded.split('.').map(part => Buffer.from(part,'hex'));
  const decipher = createDecipheriv('aes-256-gcm',Buffer.from(hash(config.SESSION_SECRET ?? ''),'hex'),iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8');
}
export function totpStep(secret: string, code: string, now = Date.now()) {
  if (!/^\d{6}$/.test(code) || !/^[A-Z2-7]{32,128}$/.test(secret)) return undefined;
  const bits = Array.from(secret, character => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character).toString(2).padStart(5,'0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte,2)));
  const current = Math.floor(now / 30000);
  for (const step of [current,current-1,current+1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac('sha1',key).update(counter).digest();
    const offset = mac[mac.length - 1] & 15;
    const expected = ((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6,'0');
    if (equal(code,expected)) return step;
  }
}
