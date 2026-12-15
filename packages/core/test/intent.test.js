import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeIntent, intentReason } from '../src/match.js';

// Real requests must never be graded low: a later stage (AI filter or a bot behind a webhook) can still reject them.
const REQUESTS = [
  'Szukam kogoś, kto zrobi stronę internetową dla mojego salonu. Polecicie kogoś?',
  'Kto mi zrobi stronę na WordPressie? Ile to kosztuje?',
  'Potrzebuję sklepu internetowego, ktoś coś poleci?',
  'Poszukujemy wykonawcy aplikacji do rezerwacji wizyt. Proszę o wycenę i portfolio.',
  'Szukam osoby do stworzenia strony internetowej na platformie WIX.',
  'Czy ktoś ogarnie automatyzację faktur? Zapłacę.',
  'Suche einen Webdesigner für meine Homepage, Empfehlungen?',
  'Kennt jemand einen guten Programmierer für eine App?',
  'Wer kann mir eine Webseite erstellen? Brauche das bis Ende Januar.',
  'Ich möchte eine Buchungsseite für mein Studio, wer kann das?',
  'Looking for a developer to build a booking website, any recommendations?',
  'I need someone to fix my Shopify store, can anyone help?',
  'Mam firmę budowlaną i potrzebuję strony z portfolio realizacji. Ktoś poleci?',
  // Other trades: the signals are about who is asking, not about what for.
  'Can anyone recommend a plumber? The boiler is leaking again.',
  'I need an accountant for a small limited company, who do you use?',
  'Polecicie księgową dla jednoosobowej działalności? Ile kosztuje obsługa miesięcznie?',
  'Poszukuję fotografa na ślub w czerwcu, okolice Krakowa.',
];
const OFFERS = [
  'Need a modern website for your business? We design and develop fast websites. DM for portfolio & packages',
  'Tworzę strony internetowe dla firm w przystępnej cenie. Napisz do mnie!',
  'Szukasz wykonawcy strony? W naszym studio projektujemy i wdrażamy strony. Zapraszam na priv.',
  'Chętnie wezmę zlecenie na poprawki na stronie. Mogę też zrobić od zera prostą stronę.',
  'Hi, I am a professional WordPress developer. Hire me! My fiverr: fiverr.com/x',
  'HOSTING OFFER 2026 – FREE DOMAIN + EXTRA 20% OFF! Use code SAVE20',
  'Webdesign zum Festpreis ✔ Jetzt unverbindlich anfragen und Angebot erhalten',
  'Ich biete Webdesign an, freie Kapazitäten ab Januar. Schreib mir.',
  'Dein Geschäft auf 7-stellig skalieren? Wir haben uns auf Neukunden spezialisiert.',
  'Emergency plumber, 24/7 call-outs. We offer free quotes, contact me today!',
  "Hi, I'm a wedding photographer with free dates this summer. Check out my portfolio, DM me for packages.",
  'Biuro rachunkowe oferuje pełną księgowość. Prowadzisz firmę? Napisz do mnie!',
  'Fotograf ślubny, wolne terminy na ten sezon. Zapraszam na priv po cennik.',
];

test('requests (PL/DE/EN) are medium or high', () => {
  for (const r of REQUESTS) assert.notEqual(gradeIntent(r).grade, 'low', r);
});

test('service offers and ads are low', () => {
  for (const o of OFFERS) assert.equal(gradeIntent(o).grade, 'low', o);
});

test('a request with one weak offer word still passes (doubt is left to the next filter)', () => {
  assert.notEqual(gradeIntent('Szukam programisty, wyślijcie portfolio').grade, 'low');
});

test('intentReason names request and offer signals', () => {
  assert.equal(intentReason(gradeIntent('Szukam programisty, wyślijcie portfolio')), 'request: szukam · offer: portfolio');
  assert.equal(intentReason({ signals: [] }), 'no signals');
});
