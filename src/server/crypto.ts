// Portable cryptography (works in Node and in the browser demo).
// SHA-256 and scrypt come from @noble/hashes (audited, MIT, pure JS).
import { sha256 as nobleSha256 } from '@noble/hashes/sha256';
import { scrypt } from '@noble/hashes/scrypt';
import { bytesToHex } from '@noble/hashes/utils';

const enc = new TextEncoder();

export function sha256(data: string | Uint8Array): string {
  return bytesToHex(nobleSha256(typeof data === 'string' ? enc.encode(data) : data));
}

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

function uuidV4(): string {
  // crypto.randomUUID() only exists on HTTPS/localhost; plain-HTTP LAN installs need this.
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function uuid(): string {
  return uuidV4();
}

export function toBase64(u8: Uint8Array): string {
  const B = (globalThis as any).Buffer;
  if (B) return B.from(u8).toString('base64');
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const B = (globalThis as any).Buffer;
  if (B) return new Uint8Array(B.from(s, 'base64'));
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64Url(u8: Uint8Array): string {
  return toBase64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const SCRYPT = { N: 16384, r: 8, p: 1 };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scrypt(enc.encode(password.normalize('NFKC')), salt, { ...SCRYPT, dkLen: 64 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${toBase64(salt)}$${toBase64(hash)}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = fromBase64(hashB64);
  const got = scrypt(enc.encode(password.normalize('NFKC')), fromBase64(saltB64), { N: Number(n), r: Number(r), p: Number(p), dkLen: expected.length });
  return constantTimeEqual(expected, got);
}
