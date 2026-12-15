// Startup checks on the environment. Kept apart from main.js so tests can import them
// without starting the server.
import { httpUrl } from './version.js';

export const MIN_SECRET_LENGTH = 24;
const HOW = 'generate one with: openssl rand -hex 32';

// Words a value copied from an example is made of, longest first so "changeme" goes before "me".
const STOCK_WORDS = ['placeholder', 'changeme', 'leadhowl', 'password', 'example', 'replace', 'default', 'change', 'secret', 'random', 'string', 'passwd', 'please', 'token', 'value', 'admin', 'your', 'here', 'this', 'with', 'long', 'test', 'todo', 'api', 'key', 'xxx', 'me', 'my'];

/** True for values such as "change-me-change-me-change-me" or one character repeated. */
export function looksLikePlaceholder(value) {
  let rest = String(value).toLowerCase();
  for (const w of STOCK_WORDS) rest = rest.replaceAll(w, '');
  // Little left besides stock words and separators, or hardly any variety at all.
  return rest.replace(/[^\p{L}\p{N}]/gu, '').length < MIN_SECRET_LENGTH / 2 || new Set(String(value)).size < 6;
}

/**
 * Why a token or the encryption secret cannot be used (null = it can).
 * LEADHOWL_API_TOKEN opens everything and LEADHOWL_SECRET is the only protection of a database dump,
 * so a short or copied value is refused at start.
 */
export function secretProblem(name, value) {
  const v = String(value ?? '');
  if (v.length < MIN_SECRET_LENGTH) return `${name} is too short: use at least ${MIN_SECRET_LENGTH} characters (${HOW})`;
  if (looksLikePlaceholder(v)) return `${name} looks like a placeholder: set a random value (${HOW})`;
  return null;
}

/** LEADHOWL_SOURCE_URL is optional; when set it must be an http(s) link (it is shown in the panel footer). */
export function sourceUrlProblem(value) {
  if (value === undefined || String(value).trim() === '') return null;
  return httpUrl(value) ? null : 'LEADHOWL_SOURCE_URL must be an http(s) link to the source code, e.g. https://github.com/you/leadhowl';
}
