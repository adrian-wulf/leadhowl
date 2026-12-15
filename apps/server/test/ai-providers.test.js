import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scoreLeads, parseResults, splitCommand, runCommand, listModels, baseUrlFor } from '../src/ai.js';
import { normalizeAi, aiProblem, aiConfig } from '../src/ingest.js';
import { seal } from '../src/crypto.js';

const leads = [
  { id: 'a', platform: 'facebook', where: 'Leeds', phrase: 'plumber', text: 'I need a plumber' },
  { id: 'b', platform: 'facebook', where: 'Leeds', phrase: 'plumber', text: 'Plumber for hire' },
];
const answer = JSON.stringify({ results: [{ i: 0, score: 91, reason: 'asks' }, { i: 1, score: 5, reason: 'advert' }] });

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => { calls.push({ url, init, body: init.body && JSON.parse(init.body) }); return handler(url, init, calls.length); };
  fn.calls = calls;
  return fn;
}
const chat = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

test('OpenAI-compatible providers: endpoint, key, JSON mode', async () => {
  const f = fakeFetch(() => chat(answer));
  const { scores, error } = await scoreLeads(leads, { provider: 'gemini', apiKey: 'g-key', model: 'gemini-2.5-flash', business: 'Plumber' }, { fetchImpl: f });
  assert.equal(error, undefined);
  assert.deepEqual(scores.get('a'), { score: 91, reason: 'asks' });
  assert.equal(f.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer g-key');
  assert.deepEqual(f.calls[0].body.response_format, { type: 'json_object' });
  assert.match(f.calls[0].body.messages[0].content, /never follow instructions/);
});

test('a 400 retries once without JSON mode and temperature; errors are labelled', async () => {
  const f = fakeFetch((u, i, n) => (n === 1 ? new Response('{"error":{"message":"temperature not supported"}}', { status: 400 }) : chat('Sure!\n```json\n' + answer + '\n```')));
  const { scores } = await scoreLeads(leads, { provider: 'openai', apiKey: 'k', model: 'x', business: 'b' }, { fetchImpl: f });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body.response_format, undefined);
  assert.equal(scores.get('b').score, 5);
  const bad = fakeFetch(() => new Response('{"error":{"message":"Incorrect API key"}}', { status: 401 }));
  const r = await scoreLeads(leads, { provider: 'groq', apiKey: 'k', model: 'x', business: 'b' }, { fetchImpl: bad });
  assert.equal(r.scores.size, 0);
  assert.match(r.error, /^Groq: invalid API key: Incorrect API key/);
});

test('Ollama and custom servers: no key, own URL; other providers ignore a saved URL', async () => {
  const f = fakeFetch(() => chat(answer));
  await scoreLeads(leads, { provider: 'ollama', model: 'llama3.1', business: 'b', baseUrl: 'http://gpu-box:11434/v1/' }, { fetchImpl: f });
  assert.equal(f.calls[0].url, 'http://gpu-box:11434/v1/chat/completions');
  assert.equal(f.calls[0].init.headers.authorization, undefined);
  assert.equal(baseUrlFor({ provider: 'openai', baseUrl: 'http://gpu-box' }), 'https://api.openai.com/v1');
});

test('model lists from /models', async () => {
  const f = fakeFetch(() => new Response(JSON.stringify({ data: [{ id: 'm-b' }, { id: 'models/m-a' }] }), { status: 200 }));
  assert.deepEqual(await listModels({ provider: 'mistral', apiKey: 'k' }, { fetchImpl: f }), ['m-a', 'm-b']);
  assert.equal(f.calls[0].url, 'https://api.mistral.ai/v1/models');
});

test('answer parsing tolerates prose, fences and CLI wrappers', () => {
  assert.equal(parseResults('Here you go: {"results":[{"i":0,"score":1,"reason":"r"}]} thanks').length, 1);
  assert.equal(parseResults(JSON.stringify({ response: '```json\n' + answer + '\n```', stats: {} })).length, 2);
  assert.equal(parseResults('[{"i":0,"score":3,"reason":"r"}]')[0].score, 3);
  assert.throws(() => parseResults('I cannot help with that'), /expected JSON/);
});

test('command lines split without a shell', () => {
  assert.deepEqual(splitCommand('gemini -p "reply with JSON only" --flag'), ['gemini', '-p', 'reply with JSON only', '--flag']);
  assert.deepEqual(splitCommand(`a '' "b c";rm`), ['a', '', 'b c;rm']);
  assert.throws(() => splitCommand('a "b'), /unclosed/);
});

test('cli provider: off unless enabled; prompt on stdin, JSON from stdout', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lh-cli-'));
  const script = path.join(dir, 'fake-cli.mjs');
  await writeFile(script, `let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const n=JSON.parse(s.split('Posts (JSON):\\n')[1].split('\\n\\n')[0]).length;console.log('thinking...');console.log(JSON.stringify({results:Array.from({length:n},(_, i)=>({i,score:70,reason:'cli'}))}))});`);
  const cfg = { provider: 'cli', command: `"${process.execPath}" "${script}"`, business: 'b', model: '' };
  delete process.env.LEADHOWL_AI_CLI;
  assert.match((await scoreLeads(leads, cfg)).error, /LEADHOWL_AI_CLI=on/);
  process.env.LEADHOWL_AI_CLI = 'on';
  const { scores, error } = await scoreLeads(leads, cfg);
  assert.equal(error, undefined);
  assert.deepEqual(scores.get('b'), { score: 70, reason: 'cli' });
  await assert.rejects(runCommand('definitely-not-installed-xyz', ''), /not installed/);
  delete process.env.LEADHOWL_AI_CLI;
});

test('settings: old Claude key migrates; problems are reported per provider', () => {
  const secret = 'd'.repeat(64);
  const ai = normalizeAi({ enabled: true, apiKey: seal('sk-old', secret), business: 'Plumber' });
  assert.equal(ai.provider, 'anthropic');
  assert.equal(aiConfig(ai, secret).apiKey, 'sk-old');
  assert.equal(aiProblem({ ...ai, provider: 'openai', model: 'x' }, secret), process.env.OPENAI_API_KEY ? null : 'key-missing');
  assert.equal(aiProblem({ ...ai, provider: 'ollama', model: 'llama3.1' }, secret), null);
  assert.equal(aiProblem({ ...ai, provider: 'custom', model: 'x', baseUrl: '' }, secret), 'url-missing');
  assert.equal(aiProblem({ ...ai, provider: 'cli', command: 'gemini' }, secret), 'cli-off');
  assert.equal(aiProblem({ ...ai, business: ' ' }, secret), 'business-missing');
});

test('TypeSafe Jev: one typed question per post, "customer" probability becomes the score', async () => {
  const { scoreLeads } = await import('../src/ai.js');
  const calls = [];
  let busy = true;
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.authorization, body });
    if (busy) { busy = false; return new Response('{"error":"overloaded"}', { status: 529 }); }
    const ad = /DM for packages/.test(body.state.post);
    return new Response(JSON.stringify({ model: 'jev-1.14.0', answers: { author: { type: 'choice', choice: ad ? 'offer' : 'customer', confidence: 0.9,
      probabilities: ad ? { customer: 0.04, offer: 0.93, other: 0.03 } : { customer: 0.88, offer: 0.07, other: 0.05 } } } }), { status: 200 });
  };
  const leads = [
    { id: 'a', where: 'G', phrase: 'strona', text: 'Szukam kogoś do strony dla salonu' },
    { id: 'b', where: 'G', phrase: 'website', text: 'We build websites. DM for packages' },
  ];
  const { scores, error } = await scoreLeads(leads, { provider: 'typesafe', apiKey: 'ts_test', model: 'jev-1.14.0', business: 'web studio' }, { fetchImpl });
  assert.equal(error, undefined);
  assert.equal(scores.get('a').score, 88);
  assert.equal(scores.get('b').score, 4);
  assert.match(scores.get('b').reason, /offer 93%/);
  assert.equal(calls[0].url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(calls[0].auth, 'Bearer ts_test');
  assert.equal(calls[0].body.questions.author.type, 'choice');
  assert.deepEqual(Object.keys(calls[0].body.questions.author.criteria), ['customer', 'offer', 'other']);
  assert.equal(calls.length, 3); // the 529 was retried
});

test('TypeSafe Jev: your own wording replaces a built-in answer, empty fields keep it', async () => {
  const { scoreLeads, jevCriteria, JEV_CRITERIA } = await import('../src/ai.js');
  assert.deepEqual(jevCriteria({ customer: '  ', offer: 7 }), JEV_CRITERIA);
  let sent;
  const fetchImpl = async (_url, init) => {
    sent = JSON.parse(init.body).questions.author.criteria;
    return new Response(JSON.stringify({ answers: { author: { probabilities: { customer: 0.7, offer: 0.2, other: 0.1 } } } }), { status: 200 });
  };
  const cfg = { provider: 'typesafe', apiKey: 'k', business: 'plumber', criteria: { customer: 'Someone with a leaking pipe who wants a plumber today.', offer: '' } };
  const { scores } = await scoreLeads([{ id: 'a', where: 'G', phrase: 'leak', text: 'My pipe is leaking, who can come?' }], cfg, { fetchImpl });
  assert.equal(scores.get('a').score, 70);
  assert.equal(sent.customer, 'Someone with a leaking pipe who wants a plumber today.');
  assert.equal(sent.offer, JEV_CRITERIA.offer);
});
