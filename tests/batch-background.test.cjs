'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const ORIGIN = 'https://californiak12.powerschool.com';
const CONTROL = 'chrome-extension://helper/batch.html';
const KEY = 'ps_ecc_batch_v1';
const plain = value => JSON.parse(JSON.stringify(value));
const sender = (id = 1, url = ORIGIN + '/teachers/home.html', frameId = 0) => ({tab: {id}, url, frameId});
const controller = () => sender(1, CONTROL);
function payload(count = 2, id = 'review-1') {
  return {id, entries: Array.from({length: count}, (_, i) => ({label: 'Student ' + i, type: i ? 'Parent Contact' : 'Attempt',
    url: ORIGIN + '/teachers/home.html#' + (i ? 'parent=' : 'ecc=') + Buffer.from(JSON.stringify({
      requestId: 'request-' + i, studentNumber: String(100 + i), date: '12/4/2026', note: 'Private note ' + i,
      settings: {typeValue: '1187', subtypeValue: 'GE:ECC'}
    })).toString('base64url')}))};
}
function fixture(storage = {}, tabs = []) {
  let listener, removed; const updates = [];
  const ctx = vm.createContext({URL, TextDecoder, TextEncoder, Uint8Array, atob, btoa, Date,
    crypto: {randomUUID}, chrome: {
      storage: {session: {get: async key => ({[key]: storage[key] && plain(storage[key])}),
        set: async data => Object.assign(storage, plain(data))}},
      runtime: {getURL: file => 'chrome-extension://helper/' + file, onMessage: {addListener: fn => {listener = fn;}}},
      tabs: {create: async info => {const tab = {id: tabs.length + 10, ...plain(info)}; tabs.push(tab); return tab;},
        update: async (id, info) => {updates.push({id, ...plain(info)}); return {id};},
        onRemoved: {addListener: fn => {removed = fn;}}}
    }});
  vm.runInContext(source, ctx);
  const message = (data, from = controller()) => new Promise(resolve => listener(data, from, resolve));
  const active = () => {
    const b = storage[KEY], entry = b.entries[b.index];
    return {batchId: b.id, token: b.active.token, requestId: entry.requestId};
  };
  const worker = () => sender(storage[KEY].active.tabId);
  const claim = () => message({type: 'PS_BATCH_CLAIM', ...active(), studentFrn: '00123'}, worker());
  const saved = () => {
    const url = ORIGIN + '/teachers/studentpages/stride_log_summary.html?frn=00123';
    const logUrl = ORIGIN + '/teachers/log.html?frn=008' + (storage[KEY].index + 100);
    return message({type: 'PS_BATCH_SAVED', ...active(), reviewUrl: url, logUrl, studentFrn: '00123'}, sender(storage[KEY].active.tabId, url));
  };
  return {storage, tabs, updates, message, active, worker, claim, saved,
    close: async id => {removed(id); await new Promise(resolve => setImmediate(resolve));}};
}

test('starts one worker and opens the next only after saved-record verification; all review tabs remain open', async () => {
  const f = fixture();
  assert.equal((await f.message({type: 'PS_BATCH_START', payload: payload()}, sender())).ok, true);
  assert.equal(f.tabs.length, 1); assert.equal(f.updates[0].url, CONTROL);
  const workerData = JSON.parse(Buffer.from(f.tabs[0].url.split('=')[1], 'base64url'));
  assert.equal(workerData.batch.id, 'review-1'); assert.equal(workerData.studentNumber, '100');
  assert.equal((await f.claim()).ok, true);
  assert.equal(f.tabs.length, 1);
  assert.equal((await f.saved()).ok, true); assert.equal(f.tabs.length, 2);
  assert.equal(f.storage[KEY].entries[0].status, 'saved');
  assert.equal(f.storage[KEY].entries[0].reviewUrl, ORIGIN + '/teachers/studentpages/stride_log_summary.html?frn=00123');
  assert.equal(f.storage[KEY].entries[0].url, undefined);
  await f.claim(); await f.saved();
  assert.equal(f.storage[KEY].status, 'complete'); assert.equal(f.tabs.length, 2);
  assert.equal(JSON.stringify(f.storage).includes('Private note'), false);
  assert.equal(f.storage[KEY].entries.every(e => e.status === 'saved' && e.tabId), true);
});

test('claim is durable across worker suspension and duplicate claims cannot submit again', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await f.claim();
  const resumed = fixture(f.storage, f.tabs);
  assert.equal((await resumed.claim()).ok, false);
  assert.equal(resumed.tabs.length, 1);
  await resumed.saved(); assert.equal(resumed.tabs.length, 2);
});

test('duplicate saved notifications do not advance twice or open extra tabs', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload(3)}, sender()); await f.claim();
  const from = f.worker(), old = f.active();
  const reviewUrl = ORIGIN + '/teachers/studentpages/stride_log_summary.html?frn=00123'; from.url = reviewUrl;
  const message = {type: 'PS_BATCH_SAVED', ...old, reviewUrl, logUrl: ORIGIN + '/teachers/log.html?frn=008100', studentFrn: '00123'};
  const replies = await Promise.all([f.message(message, from), f.message(message, from)]);
  assert.equal(replies.filter(r => r.ok).length, 1); assert.equal(f.tabs.length, 2);
});

test('pause waits for the current saved log, resume opens exactly the next entry', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await f.message({type: 'PS_BATCH_PAUSE'}); await f.claim(); await f.saved();
  assert.equal(f.storage[KEY].status, 'paused'); assert.equal(f.tabs.length, 1);
  await f.message({type: 'PS_BATCH_RESUME'}); assert.equal(f.tabs.length, 2);
  assert.equal(f.storage[KEY].status, 'running');
});

test('stop before submit rejects a claim; stop after click can record a save but cannot start another entry', async () => {
  const first = fixture(); await first.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await first.message({type: 'PS_BATCH_STOP'}); assert.equal((await first.claim()).ok, false);
  const second = fixture(); await second.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await second.claim(); await second.message({type: 'PS_BATCH_STOP'}); await second.saved();
  assert.equal(second.tabs.length, 1); assert.equal(second.storage[KEY].status, 'stopped');
});

test('a failure or closed active tab stops the batch without retrying or closing review tabs', async () => {
  for (const afterClaim of [false, true]) {
    const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
    if (afterClaim) await f.claim();
    await f.message({type: 'PS_BATCH_FAILED', ...f.active()}, f.worker());
    assert.equal(f.storage[KEY].status, 'stopped'); assert.equal(f.tabs.length, 1);
    assert.equal(f.storage[KEY].entries[0].status, afterClaim ? 'submission unconfirmed' : 'needs attention');
  }
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await f.close(f.worker().tab.id); assert.equal(f.storage[KEY].status, 'stopped'); assert.equal(f.tabs.length, 1);
});

test('reopening a batch cannot replay it; another batch cannot overlap it', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  await f.message({type: 'PS_BATCH_START', payload: payload()}, sender(9)); assert.equal(f.tabs.length, 1);
  assert.equal((await f.message({type: 'PS_BATCH_START', payload: payload(1, 'review-2')}, sender())).ok, false);
  await f.message({type: 'PS_BATCH_STOP'});
  await f.message({type: 'PS_BATCH_START', payload: payload(1, 'review-2')}, sender());
  assert.equal((await f.message({type: 'PS_BATCH_START', payload: payload()}, sender())).ok, false);
});

test('wrong tabs, frames, sites, tokens, and requests cannot claim a submission', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  for (const [patch, from] of [
    [{}, sender(999)], [{}, sender(f.worker().tab.id, ORIGIN + '/teachers/home.html', 1)],
    [{}, sender(f.worker().tab.id, 'https://example.com/')], [{token: 'wrong'}, f.worker()],
    [{requestId: 'wrong'}, f.worker()]
  ]) assert.equal((await f.message({type: 'PS_BATCH_CLAIM', ...f.active(), studentFrn: '00123', ...patch}, from)).ok, false);
  assert.equal((await f.claim()).ok, true);
});

test('saved notification requires a real saved log URL in the same student/tab and follows a claim', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  assert.equal((await f.saved()).ok, false); await f.claim();
  const reviewUrl = ORIGIN + '/teachers/studentpages/stride_log_summary.html?frn=00199';
  assert.equal((await f.message({type: 'PS_BATCH_SAVED', ...f.active(), reviewUrl,
    logUrl: ORIGIN + '/teachers/log.html?frn=008100', studentFrn: '00199'},
    sender(f.worker().tab.id, reviewUrl))).ok, false);
  assert.equal(f.tabs.length, 1);
});

test('completion accepts only the matching summary page and rejects edit-form or unrelated log URLs', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender()); await f.claim();
  const summary = ORIGIN + '/teachers/studentpages/stride_log_summary.html?frn=00123';
  const log = ORIGIN + '/teachers/log.html?frn=008100';
  for (const [reviewUrl, logUrl] of [
    [log, log],
    [summary.replace('00123', '00199'), log],
    [summary, 'https://example.com/teachers/log.html?frn=008100'],
    [summary, log + '&studentfrn=00199']
  ]) {
    const result = await f.message({type: 'PS_BATCH_SAVED', ...f.active(), reviewUrl, logUrl, studentFrn: '00123'},
      sender(f.worker().tab.id, reviewUrl));
    assert.equal(result.ok, false); assert.equal(f.tabs.length, 1);
  }
  assert.equal((await f.saved()).ok, true); assert.equal(f.tabs.length, 2);
});

test('invalid or repeated entries fail before any tab is created', async () => {
  for (const mutate of [
    p => {p.entries[0].url = 'https://example.com/#ecc=data';},
    p => {p.entries[0].url = p.entries[0].url.replace('#ecc=', '#scc=');},
    p => {p.entries.push(p.entries[0]);}, p => {p.entries = [];}
  ]) {
    const f = fixture(), p = payload(); mutate(p);
    assert.equal((await f.message({type: 'PS_BATCH_START', payload: p}, sender())).ok, false);
    assert.equal(f.tabs.length, 0);
  }
});

test('expired batches discard note payloads and cannot claim or auto-resume', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  f.storage[KEY].updatedAt = Date.now() - 31 * 60 * 1000;
  assert.equal((await f.claim()).ok, false);
  assert.equal(f.storage[KEY].status, 'expired');
  assert.equal(f.storage[KEY].entries.some(e => e.url), false);
  assert.equal(f.tabs.length, 1);
});

test('an opening interrupted before tab-ID persistence binds its authorized tab instead of duplicating it', async () => {
  const f = fixture(); await f.message({type: 'PS_BATCH_START', payload: payload()}, sender());
  const tabId = f.worker().tab.id; f.storage[KEY].active.tabId = null;
  const resumed = fixture(f.storage, f.tabs);
  const reply = await resumed.message({type: 'PS_BATCH_GUARD', ...resumed.active()}, sender(tabId));
  assert.equal(reply.ok, true); assert.equal(resumed.storage[KEY].active.tabId, tabId); assert.equal(f.tabs.length, 1);
});
