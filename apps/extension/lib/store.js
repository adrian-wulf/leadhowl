// All state lives in chrome.storage.local. Each lead has its own key "L:<id>",
// so the UI and the background scan do not overwrite each other's changes.

export const DEFAULTS = {
  lang: '', // '' = follow the browser; 'pl' | 'en'
  phrases: [],
  exclusions: [],
  autoScan: true,
  intervalMin: 20,
  lookbackHours: 72,
  scanMode: 'window', // 'window' = separate background window, 'tab' = inactive tab
  scrolls: 3,
  parallel: 2, // windows scanning at once (1–4)
  // The extension reads Facebook groups only; other sources run on the server.
  sources: {
    facebook: { on: true, groups: [] }, // [{ id, name }]
  },
  // Collector mode: send raw posts to a Leadhowl server instead of matching locally.
  server: { on: false, url: '', token: '', name: '' },
  alerts: { desktop: true, minGrade: 'low', tgToken: '', tgChat: '', webhook: '' },
};

const merge = (base, over) => {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object' && !Array.isArray(base[k])
      ? merge(base[k], v)
      : v;
  }
  return out;
};

// Fills in the defaults. A config saved by an older version may carry sources this version
// no longer reads: they are dropped, so nothing unknown is ever switched on.
export function withDefaults(stored) {
  const cfg = merge(DEFAULTS, stored);
  const src = cfg.sources && typeof cfg.sources === 'object' ? cfg.sources : {};
  cfg.sources = Object.fromEntries(Object.keys(DEFAULTS.sources).map((k) => [k, src[k] ?? DEFAULTS.sources[k]]));
  return cfg;
}

export async function getConfig() {
  const { config } = await chrome.storage.local.get('config');
  return withDefaults(config);
}
export const setConfig = (config) => chrome.storage.local.set({ config });

export const leadKey = (id) => 'L:' + id;

export async function getLeads() {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).filter(([k]) => k.startsWith('L:')).map(([, v]) => v);
}
export async function hasLeads(ids) {
  const found = await chrome.storage.local.get(ids.map(leadKey));
  return new Set(Object.values(found).map((l) => l.id));
}
export const putLeads = (leads) =>
  chrome.storage.local.set(Object.fromEntries(leads.map((l) => [leadKey(l.id), l])));
export async function patchLead(id, patch) {
  const k = leadKey(id);
  const cur = (await chrome.storage.local.get(k))[k];
  if (cur) await chrome.storage.local.set({ [k]: { ...cur, ...patch } });
}
export async function clearLeads() {
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('L:')));
}

export const getKey = async (k, fallback) => (await chrome.storage.local.get(k))[k] ?? fallback;
export const setKey = (k, v) => chrome.storage.local.set({ [k]: v });
