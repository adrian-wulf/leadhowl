// Encrypts secrets at rest with a key from LEADHOWL_SECRET: proxy passwords, channel and source
// secrets, AI keys and Facebook sessions. A changed LEADHOWL_SECRET makes all of them unreadable.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const key = (secret) => createHash('sha256').update(secret).digest();

/** Thrown by open() when a stored value cannot be decrypted. The message is stable: the panel shows it. */
export class SecretError extends Error {
  constructor() {
    super('stored secret cannot be read: was LEADHOWL_SECRET changed?');
    this.name = 'SecretError';
  }
}

export function seal(plain, secret) {
  if (plain == null || plain === '') return null;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(secret), iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function open(sealed, secret) {
  if (!sealed) return null;
  try {
    const [v, iv, tag, data] = sealed.split('.');
    if (v !== 'v1') throw new Error('Unknown secret format');
    const d = createDecipheriv('aes-256-gcm', key(secret), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    // Wrong key, or a value that was never sealed: one clear error instead of an OpenSSL message.
    throw new SecretError();
  }
}

/**
 * open() for callers that must carry on without the value (other channels, other proxies):
 * { value } on success, { value: null, error } when the stored secret cannot be read.
 */
export function tryOpen(sealed, secret) {
  try {
    return { value: open(sealed, secret), error: null };
  } catch (e) {
    if (!(e instanceof SecretError)) throw e;
    return { value: null, error: e.message };
  }
}
