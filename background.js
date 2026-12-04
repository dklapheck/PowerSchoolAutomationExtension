'use strict';

// One writer and one active PowerSchool log at a time. Session storage survives
// service-worker suspension, but browser/extension restarts never replay a POST.
const BATCH_KEY = 'ps_ecc_batch_v1';
const SEEN_KEY = 'ps_ecc_batch_seen_v1';
const MAX_AGE = 30 * 60 * 1000;
const PS_ORIGIN = 'https://californiak12.powerschool.com';
let sequence = Promise.resolve();
const serial = task => {
  const result = sequence.then(task);
  sequence = result.catch(() => {});
  return result;
};
const save = batch => chrome.storage.session.set({[BATCH_KEY]: batch});
const forgetPayloads = batch => batch.entries.forEach(entry => { delete entry.url; });

async function readBatch() {
  const batch = (await chrome.storage.session.get(BATCH_KEY))[BATCH_KEY];
  if (batch && Date.now() - batch.updatedAt > MAX_AGE && !['complete', 'stopped', 'expired'].includes(batch.status)) {
    batch.status = 'expired';
    batch.message = 'Batch expired. Check any submitted log before starting another batch.';
    forgetPayloads(batch);
    await save(batch);
  }
  return batch;
}

function decodeHandoff(url) {
  const parsed = new URL(url);
  if (parsed.origin !== PS_ORIGIN || parsed.pathname !== '/teachers/home.html' || parsed.search) {
    throw new Error('A batch entry is not a PowerSchool handoff.');
  }
  const match = /^#(ecc|parent)=([A-Za-z0-9_-]+)$/.exec(parsed.hash);
  if (!match) throw new Error('Only ECC and Parent Contact log handoffs can join this batch.');
  const binary = atob(match[2].replace(/-/g, '+').replace(/_/g, '/'));
  const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
  if (!/^[A-Za-z0-9-]{1,100}$/.test(data.requestId || '') ||
      !/^\d+$/.test(String(data.studentNumber || '')) || !String(data.note || '').trim() ||
      !String(data.date || '').trim()) throw new Error('A batch entry is missing its ID, student, date, or note.');
  delete data.batch;
  return {kind: match[1], data};
}

function workerUrl(entry, batch, token) {
  const {kind, data} = decodeHandoff(entry.url);
  data.batch = {id: batch.id, token, index: batch.index};
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const encoded = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return PS_ORIGIN + '/teachers/home.html#' + kind + '=' + encoded;
}

function publicBatch(batch) {
  if (!batch) return null;
  return {id: batch.id, status: batch.status, message: batch.message || '',
    pauseRequested: !!batch.pauseRequested, index: batch.index,
    entries: batch.entries.map(({label, studentNumber, type, date, status, tabId, reviewUrl}) =>
      ({label, studentNumber, type, date, status, tabId, reviewUrl}))};
}

async function stop(batch, message) {
  batch.status = 'stopped';
  batch.message = message;
  batch.updatedAt = Date.now();
  forgetPayloads(batch);
  await save(batch);
}

async function openNext(batch) {
  if (batch.index >= batch.entries.length) {
    batch.status = 'complete';
    batch.message = 'All logs confirmed on their summary pages. Those tabs are still open.';
    batch.active = null;
    forgetPayloads(batch);
    await save(batch);
    return;
  }
  if (batch.pauseRequested) {
    batch.status = 'paused'; batch.active = null;
    batch.message = 'Paused between entries. Resume when you are ready.';
    await save(batch);
    return;
  }
  const entry = batch.entries[batch.index];
  const token = crypto.randomUUID();
  batch.status = 'running'; batch.message = '';
  batch.active = {token, tabId: null, phase: 'filling'};
  entry.status = 'preparing';
  batch.updatedAt = Date.now();
  // Persist opening intent first. An interrupted worker cannot open a second tab.
  await save(batch);
  try {
    const tab = await chrome.tabs.create({url: workerUrl(entry, batch, token), active: true});
    batch.active.tabId = tab.id; entry.tabId = tab.id;
    await save(batch);
  } catch (_) {
    await stop(batch, 'Could not open the next log. No later entries were started.');
  }
}

function isPowerSchoolSender(sender) {
  try { return sender.frameId === 0 && Number.isInteger(sender.tab?.id) && new URL(sender.url).origin === PS_ORIGIN; }
  catch (_) { return false; }
}
function isController(sender) {
  return sender.url === chrome.runtime.getURL('batch.html');
}

async function startBatch(payload, sender) {
  if (!isPowerSchoolSender(sender)) throw new Error('Start batches from the roster PowerSchool handoff.');
  if (!payload || !/^[A-Za-z0-9-]{1,100}$/.test(payload.id || '') ||
      !Array.isArray(payload.entries) || !payload.entries.length || payload.entries.length > 200 ||
      JSON.stringify(payload).length > 1500000) throw new Error('Invalid or oversized ECC batch.');
  const requests = new Set();
  const entries = payload.entries.map(entry => {
    const {data} = decodeHandoff(entry.url);
    if (requests.has(data.requestId)) throw new Error('The batch contains a repeated log request.');
    requests.add(data.requestId);
    return {url: entry.url, requestId: data.requestId, studentNumber: String(data.studentNumber),
      label: String(entry.label || '').slice(0, 200), type: String(entry.type || data.outcome || 'ECC').slice(0, 100),
      date: String(data.date), status: 'pending'};
  });
  const existing = await readBatch();
  if (existing?.id === payload.id) {
    await chrome.tabs.update(sender.tab.id, {url: chrome.runtime.getURL('batch.html')});
    return {ok: true}; // Opening the same launcher never replays the batch.
  }
  if (existing && ['running', 'paused'].includes(existing.status)) throw new Error('Another ECC batch is active. Finish or stop it first.');
  const seen = (await chrome.storage.session.get(SEEN_KEY))[SEEN_KEY] || [];
  if (seen.includes(payload.id)) throw new Error('This batch has already been started. Use its existing review tabs.');
  const batch = {id: payload.id, entries, index: 0, status: 'running', controllerTabId: sender.tab.id,
    updatedAt: Date.now(), active: null, pauseRequested: false};
  await chrome.storage.session.set({[SEEN_KEY]: [...seen, payload.id].slice(-100), [BATCH_KEY]: batch});
  await chrome.tabs.update(sender.tab.id, {url: chrome.runtime.getURL('batch.html')});
  await openNext(batch);
  return {ok: true};
}

async function handle(message, sender) {
  if (message.type === 'PS_BATCH_START') return startBatch(message.payload, sender);
  const batch = await readBatch();
  if (isController(sender)) {
    if (message.type === 'PS_BATCH_STATUS') return {ok: true, batch: publicBatch(batch)};
    if (!batch) throw new Error('There is no batch in this browser session.');
    if (message.type === 'PS_BATCH_PAUSE' && batch.status === 'running') {
      batch.pauseRequested = true; batch.updatedAt = Date.now(); await save(batch);
    } else if (message.type === 'PS_BATCH_RESUME' && batch.status === 'paused') {
      batch.pauseRequested = false; batch.updatedAt = Date.now(); await openNext(batch);
    } else if (message.type === 'PS_BATCH_STOP') {
      await stop(batch, 'Stopped. Open tabs were kept. Pending entries were not started.');
    } else if (message.type === 'PS_BATCH_FOCUS' && Number.isInteger(message.tabId) &&
        batch.entries.some(e => e.tabId === message.tabId)) {
      await chrome.tabs.update(message.tabId, {active: true});
    }
    return {ok: true, batch: publicBatch(batch)};
  }
  // A content-script handshake can bind a tab created just before the worker
  // was suspended, without opening another tab or replaying a submission.
  if (isPowerSchoolSender(sender) && batch?.status === 'running' && batch.active?.tabId === null &&
      batch.active.phase === 'filling' && message.batchId === batch.id && message.token === batch.active.token &&
      message.requestId === batch.entries[batch.index]?.requestId) {
    batch.active.tabId = sender.tab.id; batch.entries[batch.index].tabId = sender.tab.id; await save(batch);
  }
  if (!isPowerSchoolSender(sender) || !batch || message.batchId !== batch.id ||
      message.token !== batch.active?.token || batch.active.tabId !== sender.tab.id ||
      message.requestId !== batch.entries[batch.index]?.requestId) {
    return {ok: false, error: 'This tab is not the active batch entry. Nothing was submitted.'};
  }
  const entry = batch.entries[batch.index];
  if (message.type === 'PS_BATCH_GUARD') {
    return {ok: batch.status === 'running' && batch.active.phase === 'filling'};
  }
  if (message.type === 'PS_BATCH_CLAIM') {
    if (batch.status !== 'running' || batch.active.phase !== 'filling') return {ok: false, error: 'This entry cannot be submitted again.'};
    if (!/^001\d+$/.test(message.studentFrn || '')) throw new Error('The student submission context is missing.');
    batch.active.studentFrn = message.studentFrn;
    batch.active.phase = 'submitting'; entry.status = 'submission unconfirmed';
    batch.updatedAt = Date.now(); await save(batch);
    return {ok: true};
  }
  if (message.type === 'PS_BATCH_SAVED') {
    const review = new URL(message.reviewUrl);
    const log = new URL(message.logUrl);
    if (batch.active.phase !== 'submitting' || review.origin !== PS_ORIGIN ||
        review.href !== new URL(sender.url).href || message.studentFrn !== batch.active.studentFrn ||
        review.pathname.toLowerCase() !== '/teachers/studentpages/stride_log_summary.html' ||
        review.searchParams.get('frn') !== batch.active.studentFrn ||
        log.origin !== PS_ORIGIN || log.pathname.toLowerCase() !== '/teachers/log.html' ||
        !/^008\d+$/.test(log.searchParams.get('frn') || '') ||
        Number(log.searchParams.get('frn').slice(3)) <= 0 ||
        (log.searchParams.has('studentfrn') && log.searchParams.get('studentfrn') !== batch.active.studentFrn)) {
      throw new Error('The saved log could not be verified.');
    }
    entry.status = 'saved'; entry.reviewUrl = review.href; delete entry.url;
    batch.index++; batch.updatedAt = Date.now(); batch.active = null;
    await save(batch);
    if (batch.status === 'running') await openNext(batch);
    return {ok: true};
  }
  if (message.type === 'PS_BATCH_FAILED') {
    entry.status = batch.active.phase === 'submitting' ? 'submission unconfirmed' : 'needs attention';
    await stop(batch, 'Stopped at entry ' + (batch.index + 1) + '. Check its tab; no automatic retry was made.');
    return {ok: true};
  }
  return {ok: false, error: 'Unsupported batch action.'};
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!String(message?.type || '').startsWith('PS_BATCH_')) return false;
  serial(() => handle(message, sender)).then(respond, error => respond({ok: false, error: error.message}));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId => {
  serial(async () => {
    const batch = await readBatch();
    if (batch?.status === 'running' && batch.active?.tabId === tabId) {
      batch.entries[batch.index].status = batch.active.phase === 'submitting' ? 'submission unconfirmed' : 'closed';
      await stop(batch, 'The active log tab was closed. Later entries were not started.');
    }
  }).catch(() => {});
});
