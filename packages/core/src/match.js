// Phrase matching, exclusions and intent grading. No dependencies: runs in the service worker, the UI and Node (tests).

export const norm = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l');

export const tokens = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// A phrase word matches a text token when the token starts with its stem. The stem is the word without
// its ending (1 letter for 5–6 letter words, 2 for longer ones), so it catches inflection both ways:
// "opony" -> "opon", "kierowca" -> "kierowcy", "księgową" -> "księgowej" (Polish). Short words must match exactly.
export const stem = (word) => (word.length < 5 ? word : word.slice(0, word.length - (word.length >= 7 ? 2 : 1)));
const wordHit = (token, word) => (word.length < 4 ? token === word : token.startsWith(stem(word)));

const MAX_GAP = 6; // how many extra words may separate the words of a phrase

export function matchPhrase(textTokens, phrase) {
  const words = [...new Set(tokens(phrase))];
  if (!words.length) return false;
  if (words.length === 1) return textTokens.some((t) => wordHit(t, words[0]));

  // Smallest window that contains every word of the phrase (any order).
  const hits = [];
  textTokens.forEach((t, pos) => {
    words.forEach((w, wi) => {
      if (wordHit(t, w)) hits.push([pos, wi]);
    });
  });
  const need = words.length;
  const count = new Array(need).fill(0);
  let have = 0;
  let left = 0;
  for (let right = 0; right < hits.length; right++) {
    if (count[hits[right][1]]++ === 0) have++;
    while (have === need) {
      if (hits[right][0] - hits[left][0] + 1 <= need + MAX_GAP) return true;
      if (--count[hits[left][1]] === 0) have--;
      left++;
    }
  }
  return false;
}

// One word: substring. Several words: all of them anywhere in the text.
export function isExcluded(text, exclusions) {
  const n = norm(text);
  return (exclusions || []).find((ex) => {
    const ws = tokens(ex);
    return ws.length > 0 && ws.every((w) => n.includes(w));
  });
}

// Request signals: the author is looking for a contractor (1st person). 2nd-person forms ("szukasz",
// "potrzebujesz", "need a website?") are a typical ad opening, so they are not here.
const REQUEST = [
  'recommend', 'looking for someone', 'looking for a developer', 'looking for a web', 'looking for an agency',
  'looking for a freelancer', 'looking for a designer', 'looking for a programmer', "i'm looking for", 'i am looking for',
  'we are looking for', "we're looking for", 'i need ', 'we need ', 'need someone', 'need help', 'need to hire',
  'anyone know', 'anybody know', 'does anyone', 'can anyone', 'can someone', 'who can', 'who does', 'any advice',
  'where can i', 'in search of', 'want to hire', 'which tool', 'what tool',
  'polecicie', 'polecacie', 'polecic', 'polecenie', 'ktos poleci', 'szukam', 'szukamy', 'poszukuj', 'potrzebuje ',
  'potrzebujemy', 'potrzebny', 'potrzebna', 'potrzebne', 'ktos zna', 'zna ktos', 'kto robi', 'kto zrobi', 'kto wykona',
  'kto mi zrobi', 'ktos zrobi', 'ktos ogarnie', 'jaka firma', 'jaki wybrac', 'do kogo', 'gdzie znajde', 'gdzie mozna',
  ' zlece ', 'zlecimy', 'jakies namiary', 'namiar na', 'ile kosztuje', 'ile bierze', 'ile by kosztowal',
  // German (umlauts are folded: benötige -> benotige). A leading space marks a word start.
  ' suche ', ' suche:', 'ich suche', 'wir suchen', 'gesucht', 'auf der suche', 'wer kann', 'kann jemand', 'kann mir jemand',
  'kennt jemand', 'kennt ihr', 'empfehlung', 'empfehlen', ' brauche ', 'ich brauche', 'wir brauchen', 'benotige',
  'hat jemand', 'erfahrung mit', 'erfahrungen mit', 'wer macht', 'wer erstellt', 'wer programmiert',
  'gibt es jemand', 'was kostet', 'wie viel kostet', 'wieviel kostet', 'tipps fur', 'ich mochte', 'wir mochten',
  'ich hatte gerne', 'ich wurde gerne',
  'szukam wykonawcy', 'poszukujemy wykonawcy', 'prosze o wycen', 'prosze o oferty', 'prosze o przeslanie', 'zakres prac',
];
// Offer signals: the author sells a service, a product or a group. Weight 2: a plain offer; weight 1: ad tone.
const PROMO = [
  'we offer', 'i offer', 'what i offer', 'our services', 'my services', 'our service', 'dm me', 'dm for', 'inbox me',
  'check out my', '% off', 'discount', 'promo code', 'use code', 'coupon', 'affiliate', 'job opening',
  'apply now', 'link in bio', 'limited time', 'open to work', 'hello i am', 'hi i am', "hi, i'm", 'i am a professional',
  "i'm a professional", 'hire me', 'contact me', 'available for', 'we are a ', 'we design', 'we develop', 'we build',
  'we provide', 'we help', 'we create', 'i build', 'i design', 'i develop', 'i create', 'i help', 'i can design',
  'i can build', 'i work with', 'my fiverr', 'fiverr.com', 'upwork.com', 'wa.me/', 'whatsapp:', 'whatsapp now',
  'our portfolio', 'my portfolio', 'dm for portfolio', 'affordable price', 'special offer', 'mega sale',
  'oferuje', 'oferujemy', 'zapraszam', 'zapraszamy', 'promocja', 'rabat', 'zatrudni', 'nasza oferta', 'moja oferta',
  'swiadcze', 'swiadczymy', 'wykonuje', 'wykonujemy', 'wolne terminy', 'wykonam', ' stworze ', ' tworze ', 'tworzymy',
  ' projektuje ', 'projektujemy', 'wdrazamy', ' zrobie ', ' robie ', 'przygotuje dla', 'przygotuje strony', 'chetnie wezme', 'wezme zlecen',
  'przyjme zlecen', 'przyjmuje zlecen', 'moge tez zrobic', 'chetnie ci', 'chetnie pomoge', 'pomagamy', 'pomoge ci',
  'napisz do mnie', 'napisz priv', 'pisz priv', 'zapraszam na priv', 'w przystepnej cenie',
  'jesli prowadzisz', 'jezeli prowadzisz', 'bez oplat', 'ich biete', 'wir bieten', 'biete ich',
  'biete ', 'unsere leistungen', 'unser angebot', 'jetzt anfragen', 'unverbindlich anfragen', 'besuchen sie',
  'kontaktieren sie', 'melden sie sich', 'wir erstellen', 'ich erstelle', 'erstelle ihre', 'erstelle dir',
  'ich programmiere', 'freie kapazitat', 'stellenangebot', 'wir stellen ein', 'kostenlose beratung',
  'kostenloses erstgesprach', 'festpreis', 'rabattcode', 'schreib mir', 'wir haben uns',
];
// Ad tone: addressing the reader and "your business". Each weighs 1.
const PROMO_SOFT = [
  ' your business', ' your brand', ' your website', ' your app', ' your customers', ' your online', 'for your',
  'szukasz', 'potrzebujesz', 'chcesz ', 'twoja firma', 'twojej firmy', 'twoja strona', 'twojej witryny', 'twoja marka',
  'dein geschaft', 'deine webseite', 'deine website', 'ihr unternehmen', 'ihre webseite', 'ihre website', 'brauchen sie',
  'suchen sie', 'skalieren', 'neukunden', 'portfolio', 'cennik', 'packages', 'hiring', 'spezialisiert', 'more customers', 'grow your', 'boost your', 'take your business',
];

/**
 * Rule-based intent grade (no AI). high/medium reach channels whose minimum is "possible"; low does not.
 * A request (1st person) gives +3, a question mark +1, an offer −2 per plain signal and −1 per ad-tone signal.
 * Mixed signals with a weak offer (penalty up to 2) pass: better that a later filter rejects it than a request is lost.
 */
export function gradeIntent(text) {
  const n = ' ' + norm(text).replace(/\s+/g, ' ') + ' ';
  const req = REQUEST.filter((p) => n.includes(p));
  const promo = PROMO.filter((p) => n.includes(p));
  const soft = PROMO_SOFT.filter((p) => n.includes(p));
  const penalty = Math.min(6, promo.length * 2 + soft.length);
  let score = (req.length ? 3 : 0) + (text.includes('?') ? 1 : 0) - penalty;
  if (req.length && penalty <= 2) score = Math.max(score, 1);
  const grade = score >= 3 ? 'high' : score >= 1 ? 'medium' : 'low';
  return { score, grade, signals: [...req, ...promo.map((p) => '−' + p), ...soft.map((p) => '~' + p)].map((s) => s.trim()) };
}

/** Short reason for the grade, for webhook receivers, e.g. "request: szukam, polecicie · offer: portfolio". */
export function intentReason(intent) {
  const sig = intent?.signals || [];
  const req = sig.filter((s) => !/^[−~]/.test(s));
  const promo = sig.filter((s) => /^[−~]/.test(s)).map((s) => s.slice(1));
  const parts = [];
  if (req.length) parts.push('request: ' + req.join(', '));
  if (promo.length) parts.push('offer: ' + promo.join(', '));
  return parts.join(' · ') || 'no signals';
}

// Returns null (no match, or excluded) or { phrase, intent }.
export function evaluate(text, cfg) {
  if (!text || text.length < 8) return null;
  const tt = tokens(text);
  const phrase = (cfg.phrases || []).find((p) => matchPhrase(tt, p));
  if (!phrase) return null;
  if (isExcluded(text, cfg.exclusions)) return null;
  return { phrase, intent: gradeIntent(text) };
}

export const GRADE_RANK = { low: 0, medium: 1, high: 2 };
