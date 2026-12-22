// Pure browser-compatible password hashing & QR token derivation (no Node crypto needed)

const QR_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomHex(byteLen = 16): string {
  const arr = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLen; i += 1) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Deterministic non-crypto fallback mixer (only if crypto.subtle unavailable over plain HTTP)
function fallbackMixHex(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  let h3 = 0x1337c0de ^ input.length;
  let h4 = 0x9e3779b9 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ (ch + i), 2246822507);
    h4 = Math.imul(h4 ^ (ch * 31), 3266489909);
  }
  return [h1, h2, h3, h4]
    .map((x) => (x >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const data = new TextEncoder().encode(input);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return fallbackMixHex(input);
    }
  }
  return fallbackMixHex(input);
}

// Synchronous deterministic hash used for TOTP-style time-bucketed QR codes across devices
export function syncQrTokenForBucket(bucket: number, nonce = 0): string {
  const seed = `HADIR-TPQ-AL-HIJRAH::${bucket}::${nonce}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let code = '';
  let x = h >>> 0;
  for (let i = 0; i < 6; i += 1) {
    x = Math.imul(x ^ (i * 2654435761 + bucket), 2246822507) >>> 0;
    code += QR_CHARS[x % QR_CHARS.length];
  }
  return `HTPQ-${code}`;
}

export function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${randomHex(8)}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomHex(16);
  // Multi-round salted SHA-256
  let digest = await sha256Hex(`${salt}:${password}`);
  for (let i = 0; i < 25; i += 1) {
    digest = await sha256Hex(`${salt}:${digest}:${password}`);
  }
  return `sha256$${salt}$${digest}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  const [, salt, expected] = parts;
  if (!salt || !expected) return false;
  let digest = await sha256Hex(`${salt}:${password}`);
  for (let i = 0; i < 25; i += 1) {
    digest = await sha256Hex(`${salt}:${digest}:${password}`);
  }
  if (digest.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < digest.length; i += 1) {
    diff |= digest.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export function maskEncryptedPassword(storedHash: string): string {
  const parts = storedHash.split('$');
  const algo = parts[0] || 'sha256';
  const suffix = storedHash.slice(-6);
  return `${algo}$••••••••${suffix}`;
}
