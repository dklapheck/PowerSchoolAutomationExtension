'use strict';
const byId = id => document.getElementById(id);
let lastView = '';
async function refresh(action = 'PS_BATCH_STATUS', extra = {}) {
  try {
    const response = await chrome.runtime.sendMessage({type: action, ...extra});
    if (!response?.ok) throw new Error(response?.error || 'Could not read the batch.');
    const batch = response.batch;
    if (!batch) {
      byId('status').textContent = 'No batch is active in this browser session.';
      for (const id of ['pause', 'resume', 'stop']) byId(id).hidden = true;
      return;
    }
    const saved = batch.entries.filter(e => e.status === 'saved').length;
    byId('status').textContent = saved + ' of ' + batch.entries.length + ' saved and verified. ' +
      (batch.message || (batch.pauseRequested ? 'Will pause after the current entry.' : 'Processing one entry at a time…'));
    byId('pause').hidden = batch.status !== 'running'; byId('pause').disabled = batch.pauseRequested;
    byId('resume').hidden = batch.status !== 'paused';
    byId('stop').hidden = !['running', 'paused'].includes(batch.status);
    const view = JSON.stringify(batch.entries);
    if (view === lastView) return;
    lastView = view; byId('entries').replaceChildren();
    batch.entries.forEach(entry => {
      const row = document.createElement('tr');
      [entry.label + ' — ' + entry.studentNumber, entry.type, entry.date, entry.status].forEach(text => {
        row.insertCell().textContent = text;
      });
      if (entry.status === 'saved') row.className = 'saved';
      const cell = row.insertCell();
      if (Number.isInteger(entry.tabId)) {
        const open = document.createElement('button'); open.textContent = 'Open tab';
        open.onclick = () => refresh('PS_BATCH_FOCUS', {tabId: entry.tabId}); cell.append(open);
      }
      byId('entries').append(row);
    });
  } catch (error) { byId('status').textContent = error.message; }
}
byId('pause').onclick = () => refresh('PS_BATCH_PAUSE');
byId('resume').onclick = () => refresh('PS_BATCH_RESUME');
byId('stop').onclick = () => refresh('PS_BATCH_STOP');
refresh();
setInterval(() => refresh(), 1500);
