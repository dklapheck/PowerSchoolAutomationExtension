'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const NOTE = 'On 9/18/2026, spoke with parent.';

function fixture({
  kind = 'SCC', stored = {}, sessionStored = {},
  original = 'PowerSchool header', note = NOTE, settings, outcome, attemptNumber,
  pathname = '/teachers/log.html', search = '', hash,
  pageOptions = [], pageValue = '', date = '9/18/2026', searchRows = [],
  authenticatedInitially = false, runtime, logRecords = [],
  initialType = '', initialSubtype = '', initialDate = '',
  formValid = true, submitDisabled = false, showSubmit = true, identity = '00123',
  duplicateSubmit = false, savedRecordId, identityInAction = false
} = {}) {
  const elements = new Map();
  const session = new Map(Object.entries(sessionStored));
  const storage = { ...stored };
  const assignments = [];
  const consoleEntries = [];
  const clipboard = [];
  const body = { appendChild(el) { if (el.id) elements.set(el.id, el); } };
  let submits = 0;
  let authenticated = authenticatedInitially;
  let signInObserver = null;
  const longTimers = [];
  let logForm;
  const makeElement = () => ({
    style: {},
    children: [],
    appendChild(el) { this.children.push(el); },
    addEventListener() {},
    remove() { elements.delete(this.id); },
    dispatchEvent() {},
    setAttribute() {},
    getAttribute() { return null; },
    closest: () => logForm,
    scrollIntoView() {},
    focus() {},
    submit() { submits++; }
  });
  function makeSelect(options) {
    const select = makeElement();
    select.value = '';
    select.options = options.map(([value, textContent]) => ({ value, textContent }));
    Object.defineProperty(select, 'selectedOptions', {
      get: () => select.options.filter(option => option.value === select.value)
    });
    return select;
  }
  const logType = makeSelect([['', 'Choose Type'], ['1187', 'Student Contact'], ['SCC_TYPE', 'Student Connection Call']]);
  const subtype = makeSelect([['', 'Choose Subtype'], ['GE:ECC', 'ECC'], ['SCC_PARENT', 'Parent Connection Call']]);
  logType.value = initialType; subtype.value = initialSubtype;
  const pagePicker = makeSelect(pageOptions || []);
  pagePicker.value = pageValue;
  const tagSelect = makeSelect([
    ['', 'Choose Tag'], ['attempt_1', 'Attempt 1 (34)'], ['attempt_2', 'Attempt 2 (35)']
  ]);
  tagSelect.name = 'tag';
  const dateInput = makeElement();
  dateInput.id = 'entryLogDate';
  dateInput.name = 'UF-008005-1';
  dateInput.type = 'text';
  dateInput.value = '';
  const incidentDate = makeElement();
  incidentDate.id = '';
  incidentDate.name = 'UF-008019-1';
  incidentDate.type = 'text';
  incidentDate.value = '';
  const actionDate = makeElement();
  actionDate.id = '';
  actionDate.name = 'UF-008041-1';
  actionDate.type = 'text';
  actionDate.value = '';
  const noteBox = makeElement();
  noteBox.value = original;
  dateInput.value = incidentDate.value = actionDate.value = initialDate;
  const submitButton = {...makeElement(), type: 'submit', name: 'btnSubmit', disabled: submitDisabled, click() {submits++;}};
  const secondSubmit = {...submitButton};
  const identityInput = {name: 'studentfrn', value: identity};
  logForm = {...makeElement(), action: identityInAction ? '/teachers/studentpages/stride_log_summary.html?frn=' + identity : '/teachers/log.html',
    checkValidity: () => formValid,
    querySelectorAll: selector => selector === '#btnSubmit' ? (showSubmit ? (duplicateSubmit ? [submitButton, secondSubmit] : [submitButton]) : [])
      : selector === 'input' ? (identityInAction ? [] : [identityInput])
      : selector === 'input, select' ? [logType, subtype, pagePicker, tagSelect, dateInput, incidentDate, actionDate]
      : selector === 'select' ? [logType, subtype, pagePicker, tagSelect] : []};
  const newLog = {href: '/teachers/log.html?frn=008-1&studentfrn=' + identity,
    getAttribute() {return this.href;}};
  if (savedRecordId) {
    incidentDate.name = 'UF-008019' + savedRecordId.slice(3);
    actionDate.name = 'UF-008041' + savedRecordId.slice(3);
    dateInput.name = 'UF-008005' + savedRecordId.slice(3);
  }
  const schoolPicker = { textContent: 'CAVA-SO' };
  const document = {
    body, documentElement: {}, title: 'New Log',
    getElementById: id => id === 'logtype' ? logType :
      id === 'entryLogDate' ? dateInput :
      id === 'school_picker_teacherSchoolPicker_toggle_btn' && authenticated
        ? schoolPicker : elements.get(id) ?? null,
    querySelector: selector => selector === 'select[name="subtype"]'
      ? subtype : selector === 'textarea[name="UF-008009-1"]' ||
        (savedRecordId && selector === 'textarea[name="UF-008009' + savedRecordId.slice(3) + '"]') ? noteBox
        : selector === 'select[name="page"]' && pageOptions !== null ? pagePicker
          : selector === 'a#btnNew[href*="/teachers/log.html"]' ? newLog : null,
    querySelectorAll: selector => selector === 'input, select'
      ? [logType, subtype, pagePicker, tagSelect, dateInput, incidentDate, actionDate]
      : selector === 'select' ? [logType, subtype, pagePicker, tagSelect]
        : selector === 'tr' ? searchRows
          : selector === 'a[href]' ? logRecords.map(record => {
            const href = typeof record === 'string' ? record : record.url;
            const text = typeof record === 'string' ? 'Contact: ' + NOTE : record.text;
            return {href, getAttribute: () => href, closest: () => ({textContent: text})};
          }) : [],
    createElement: () => makeElement()
  };
  const encoded = Buffer.from(JSON.stringify({
    v: 1, requestId: 'request-1', studentNumber: '12345678', date, note, settings, outcome, attemptNumber
  })).toString('base64url');
  const locationHash = typeof hash === 'string'
    ? hash : '#' + kind.toLowerCase() + '=' + encoded;
  const browserLocation = new URL(pathname + search + locationHash,
    'https://californiak12.powerschool.com');
  browserLocation.assign = url => assignments.push(url);
  class FakeObserver {
    constructor(callback) { this.callback = callback; signInObserver = this; }
    observe() {}
    disconnect() {}
  }
  const context = vm.createContext({
    document, location: browserLocation,
    history: { replaceState(_state, _title, url) {
      browserLocation.href = new URL(url, browserLocation.href).href;
    } },
    sessionStorage: {
      getItem: key => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: key => session.delete(key)
    },
    chrome: {runtime: {sendMessage: async message => runtime ? runtime(message) : {ok: true}}, storage: { local: {
      get: async defaults => ({ ...defaults, ...storage }),
      set: async values => Object.assign(storage, values),
      remove: async keys => {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete storage[key];
      }
    } } },
    Event: class { constructor(type) { this.type = type; } },
    MutationObserver: FakeObserver,
    navigator: { clipboard: { writeText: async value => { clipboard.push(value); } } },
    URL, TextDecoder, Uint8Array, atob, setInterval, clearInterval,
    setTimeout: (fn, ms) => ms === 15000 ? longTimers.push(fn) : setTimeout(fn, ms),
    console: {
      log: (...args) => consoleEntries.push(args),
      error: (...args) => consoleEntries.push(args)
    }
  });
  vm.runInContext(source, context);
  return {
    logType, subtype, noteBox, dateInput, incidentDate, actionDate,
    tagSelect, storage, session, assignments, consoleEntries, clipboard,
    expireSubmission: () => longTimers.forEach(fn => fn()),
    get settingsPanel() { return elements.get('ps-helper-settings-panel'); },
    completeSignIn() {
      authenticated = true;
      signInObserver?.callback([]);
    },
    get button() { return elements.get('ps-ecc-status-button'); },
    get submits() { return submits; }
  };
}

async function waitFor(predicate, timeout = 2500) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for handoff');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

test('saved SCC selections prepare the parent call and preserve template text', async () => {
  const env = fixture({ stored: {
    sccLogTypeValue: 'SCC_TYPE', sccLogSubtypeValue: 'SCC_PARENT'
  } });
  await waitFor(() => env.button?.textContent === 'SCC ready — review & Submit');
  assert.equal(env.logType.value, 'SCC_TYPE');
  assert.equal(env.subtype.value, 'SCC_PARENT');
  assert.equal(env.noteBox.value, 'PowerSchool header\n\n' + NOTE);
  assert.equal(env.submits, 0);
  assert.equal(env.session.has('ps_ecc_workflow_payload_v1'), false);
  assert.equal(JSON.stringify(env.consoleEntries).includes('12345678'), false);
  assert.equal(JSON.stringify(env.consoleEntries).includes(NOTE), false);
});

test('handoff survives the public sign-in page and resumes after login', async () => {
  const login = fixture({ pathname: '/public/home.html' });
  await waitFor(() => login.button);
  const pending = login.session.get('ps_ecc_workflow_payload_v1');
  assert.ok(pending);
  assert.ok(login.storage.ps_pending_handoff_v1);
  assert.match(login.button.textContent, /handoff saved.*sign in/i);

  const resumed = fixture({
    hash: '',
    sessionStored: { ps_ecc_workflow_payload_v1: pending },
    stored: {
      sccLogTypeValue: 'SCC_TYPE',
      sccLogSubtypeValue: 'SCC_PARENT'
    }
  });
  await waitFor(() => resumed.button?.textContent === 'SCC ready — review & Submit');
  assert.equal(resumed.noteBox.value, 'PowerSchool header\n\n' + NOTE);
  assert.equal(resumed.session.has('ps_ecc_workflow_payload_v1'), false);
});

test('handoff resumes after SSO loses tab sessionStorage', async () => {
  const pending = {
    kind: 'DEMOGRAPHICS', requestId: 'request-123', studentNumber: '12345678',
    date: '', note: '', outcome: '', attemptNumber: null, settings: null,
    stepCount: 0, startedAt: Date.now()
  };
  const env = fixture({
    hash: '',
    pathname: '/teachers/home.html',
    authenticatedInitially: true,
    stored: {
      ps_pending_handoff_v1: { savedAt: Date.now(), state: pending }
    }
  });
  await waitFor(() => env.submits === 1);
  assert.ok(env.session.has('ps_ecc_workflow_payload_v1'));
  assert.equal('ps_pending_handoff_v1' in env.storage, false);
});

test('expired SSO recovery backup is discarded', async () => {
  const pending = {
    kind: 'DEMOGRAPHICS', requestId: 'request-123', studentNumber: '12345678',
    date: '', note: '', outcome: '', attemptNumber: null, settings: null,
    stepCount: 0, startedAt: Date.now() - (31 * 60 * 1000)
  };
  const env = fixture({
    hash: '',
    pathname: '/teachers/home.html',
    authenticatedInitially: true,
    stored: {
      ps_pending_handoff_v1: {
        savedAt: Date.now() - (31 * 60 * 1000),
        state: pending
      }
    }
  });
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(env.submits, 0);
  assert.equal(env.session.has('ps_ecc_workflow_payload_v1'), false);
  assert.equal('ps_pending_handoff_v1' in env.storage, false);
});

test('teacher login page keeps the handoff pending until sign-in completes', async () => {
  const env = fixture({ pathname: '/teachers/home.html' });
  await waitFor(() => env.button);
  assert.ok(env.session.get('ps_ecc_workflow_payload_v1'));
  assert.match(env.button.textContent, /sign in.*continue automatically/i);
  assert.equal(env.submits, 0);

  env.completeSignIn();
  await waitFor(() => env.submits === 1);
  assert.ok(env.session.get('ps_ecc_workflow_payload_v1'));
});

test('first SCC handoff waits for teacher selections and remembers them', async () => {
  const env = fixture({ original: 'Call note: Note' });
  await waitFor(() => env.button?.textContent.includes('choose Type & Subtype'));
  assert.equal(env.noteBox.value, 'Call note: Note');
  env.logType.value = 'SCC_TYPE';
  env.subtype.value = 'SCC_PARENT';
  env.button.onclick();
  await waitFor(() => env.button?.textContent === 'SCC ready — review & Submit');
  assert.equal(env.noteBox.value, 'Call note: ' + NOTE);
  assert.equal(env.storage.sccLogTypeValue, 'SCC_TYPE');
  assert.equal(env.storage.sccLogSubtypeLabel, 'Parent Connection Call');
  assert.equal(env.submits, 0);
});

test('missing saved subtype stops before changing the note', async () => {
  const env = fixture({ stored: {
    sccLogTypeValue: 'SCC_TYPE', sccLogSubtypeValue: 'NO_LONGER_AVAILABLE'
  } });
  await waitFor(() => env.button?.textContent === 'SCC automation stopped');
  assert.equal(env.noteBox.value, 'PowerSchool header');
  assert.equal(env.submits, 0);
});

test('ECC still uses its own type, subtype, and Note placeholder', async () => {
  const env = fixture({ kind: 'ECC', original: 'Contact: Note' });
  await waitFor(() => env.button?.textContent === 'ECC ready — review & Submit');
  assert.equal(env.logType.value, '1187');
  assert.equal(env.subtype.value, 'GE:ECC');
  assert.equal(env.noteBox.value, 'Contact: ' + NOTE);
  assert.equal(env.submits, 0);
});

test('Settings handoff overrides remembered SCC choices', async () => {
  const env = fixture({
    stored: { sccLogTypeValue: '1187', sccLogSubtypeValue: 'GE:ECC' },
    outcome: 'SCC Attempt',
    attemptNumber: 2,
    settings: {
      typeValue: 'SCC_TYPE', subtypeValue: 'SCC_PARENT', extraDropdowns: [],
      dateFields: ['entryLogDate', 'UF-008019-1', 'UF-008041-1'],
      tagMap: { 2: 'Attempt 2 (35)' }, tagLabel: ''
    }
  });
  await waitFor(() => env.button?.textContent === 'SCC ready — review & Submit');
  assert.equal(env.logType.value, 'SCC_TYPE');
  assert.equal(env.subtype.value, 'SCC_PARENT');
  assert.equal(env.dateInput.value, '9/18/2026');
  assert.equal(env.incidentDate.value, '9/18/2026');
  assert.equal(env.actionDate.value, '9/18/2026');
  assert.equal(env.tagSelect.value, 'attempt_2');
  assert.equal(env.submits, 0);
});

test('blank SCC Settings prompt manual choices despite remembered selections', async () => {
  const env = fixture({
    stored: { sccLogTypeValue: '1187', sccLogSubtypeValue: 'GE:ECC' },
    settings: { typeValue: '', subtypeValue: '', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent.includes('choose Type & Subtype'));
  assert.equal(env.noteBox.value, 'PowerSchool header');
  assert.equal(env.submits, 0);
});

test('unavailable configured choice leaves ECC note untouched', async () => {
  const env = fixture({ kind: 'ECC', original: 'Contact: Note',
    settings: { typeValue: '1187', subtypeValue: 'old_subtype', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent === 'ECC automation stopped');
  assert.equal(env.noteBox.value, 'Contact: Note');
  assert.equal(env.submits, 0);
});

test('demographics handoff opens the Demographics option from a student screen', async () => {
  const env = fixture({
    kind: 'DEMOGRAPHICS',
    pathname: '/teachers/studentpages/contacts.html',
    pageOptions: [
      ['/teachers/studentpages/contacts.html?frn=123', 'Contacts'],
      ['/teachers/studentpages/demographics.html?frn=123', 'Demographics']
    ],
    pageValue: '/teachers/studentpages/contacts.html?frn=123'
  });
  await waitFor(() => env.assignments.length === 1);
  assert.equal(env.assignments[0],
    '/teachers/studentpages/demographics.html?frn=123');
  assert.ok(env.session.has('ps_ecc_workflow_payload_v1'));
  assert.equal(env.submits, 0);
});

test('demographics handoff finishes without opening or editing a log', async () => {
  const demographicsUrl = '/teachers/studentpages/demographics.html?frn=123';
  const env = fixture({
    kind: 'DEMOGRAPHICS',
    pathname: '/teachers/studentpages/demographics.html',
    pageOptions: [[demographicsUrl, 'Demographics']],
    pageValue: demographicsUrl
  });
  await waitFor(() =>
    env.button?.textContent === 'Demographics open — review student information'
  );
  assert.equal(env.assignments.length, 0);
  assert.equal(env.session.has('ps_ecc_workflow_payload_v1'), false);
  assert.equal(env.noteBox.value, 'PowerSchool header');
  assert.equal(env.submits, 0);
});

function searchRow(text, href, label = 'View Student Info') {
  const link = {textContent: label, href, getAttribute: () => href};
  return {textContent: text, querySelectorAll: () => [link]};
}

for (const kind of ['ECC', 'SCC', 'PARENT', 'DEMOGRAPHICS']) {
  test(kind + ' selects the exact Student Number and visits student information before log navigation', async () => {
    const selected = '/teachers/studentpages/contacts.html?frn=00123&sectionid=7';
    const env = fixture({kind, pathname: '/teachers/studentSearchResults.html', searchRows: [
      searchRow('Other Student 912345678', '/teachers/studentpages/contacts.html?frn=00999'),
      searchRow('Other Student 123456789', '/teachers/studentpages/contacts.html?frn=00888'),
      searchRow('Intended Student 12345678', selected)
    ]});
    await waitFor(() => env.assignments.length === 1);
    assert.deepEqual(env.assignments, [selected]);
    assert.doesNotMatch(env.assignments[0], /stride_log_summary/);
    assert.equal(env.submits, 0);
    assert.equal(env.noteBox.value, 'PowerSchool header');
    assert.ok(env.session.has('ps_ecc_workflow_payload_v1'));
  });
}

test('duplicate exact search results stop without choosing a student or preparing a log', async () => {
  const env = fixture({kind: 'ECC', pathname: '/teachers/studentSearchResults.html', searchRows: [
    searchRow('Student A 12345678', '/teachers/studentpages/contacts.html?frn=00123'),
    searchRow('Student B 12345678', '/teachers/studentpages/contacts.html?frn=00456')
  ]});
  await waitFor(() => env.button?.textContent === 'ECC automation stopped');
  assert.match(env.session.get('ps_helper_last_error_v1'), /More than one search result/);
  assert.equal(env.assignments.length, 0);
  assert.equal(env.submits, 0);
  assert.equal(env.noteBox.value, 'PowerSchool header');
});

test('a matched row without a student-information link cannot use an unrelated link as fallback', async () => {
  const env = fixture({kind: 'ECC', pathname: '/teachers/studentSearchResults.html', searchRows: [
    searchRow('Student 12345678', '/teachers/reports.html', 'Report')
  ]});
  await waitFor(() => env.button?.textContent === 'ECC automation stopped');
  assert.equal(env.assignments.length, 0);
  assert.equal(env.submits, 0);
});

test('Parent Contact handoff uses Settings, fills dates, keeps the template, and never submits', async () => {
  const env = fixture({
    kind: 'PARENT',
    stored: { sccLogTypeValue: '1187', sccLogSubtypeValue: 'GE:ECC' },
    outcome: 'Parent Contact',
    settings: {
      typeValue: 'SCC_TYPE', subtypeValue: 'SCC_PARENT', extraDropdowns: [],
      dateFields: ['entryLogDate', 'UF-008019-1', 'UF-008041-1'], tagMap: {}, tagLabel: ''
    }
  });
  await waitFor(() => env.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(env.logType.value, 'SCC_TYPE');
  assert.equal(env.subtype.value, 'SCC_PARENT');
  assert.equal(env.dateInput.value, '9/18/2026');
  assert.equal(env.incidentDate.value, '9/18/2026');
  assert.equal(env.actionDate.value, '9/18/2026');
  assert.equal(env.noteBox.value, 'PowerSchool header\n\n' + NOTE);
  assert.equal(env.submits, 0);
  assert.equal(env.session.has('ps_ecc_workflow_payload_v1'), false);
});

test('Parent Contact replaces a Note placeholder when the template has one', async () => {
  const env = fixture({
    kind: 'PARENT', original: 'Parent contact: Note',
    settings: { typeValue: '1187', subtypeValue: 'SCC_PARENT', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(env.noteBox.value, 'Parent contact: ' + NOTE);
});

for (const kind of ['PARENT', 'ECC', 'SCC']) {
  test(kind + ' inserts dollar-sign sequences in notes literally', async () => {
    const note = "Parent wrote: $& $` $' $$ and $25.";
    const env = fixture({kind, original: 'Contact: Note — reviewed', note,
      settings: {typeValue: '1187', subtypeValue: 'SCC_PARENT', extraDropdowns: []}});
    const label = kind === 'PARENT' ? 'Parent Contact' : kind;
    await waitFor(() => env.button?.textContent === label + ' ready — review & Submit' ||
      env.button?.textContent === label + ' automation stopped');
    assert.equal(env.noteBox.value, 'Contact: ' + note + ' — reviewed');
    assert.equal(env.button.textContent, label + ' ready — review & Submit');
    assert.equal(env.submits, 0);
  });
}

test('blank Parent Contact Settings ask for manual choices and do not remember them', async () => {
  const env = fixture({
    kind: 'PARENT',
    stored: { sccLogTypeValue: '1187', sccLogSubtypeValue: 'GE:ECC' },
    settings: { typeValue: '', subtypeValue: '', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent === 'Parent Contact: choose Type & Subtype, then click here');
  assert.equal(env.noteBox.value, 'PowerSchool header');
  env.logType.value = 'SCC_TYPE';
  env.subtype.value = 'SCC_PARENT';
  env.button.onclick();
  await waitFor(() => env.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(env.storage.sccLogTypeValue, '1187');
  assert.equal(env.storage.sccLogSubtypeValue, 'GE:ECC');
  assert.equal(env.submits, 0);
});

test('unavailable Parent Contact choice stops before changing the note', async () => {
  const env = fixture({
    kind: 'PARENT',
    settings: { typeValue: '1187', subtypeValue: 'missing_subtype', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent === 'Parent Contact automation stopped');
  assert.equal(env.noteBox.value, 'PowerSchool header');
  assert.equal(env.submits, 0);
});

test('Parent Contact survives sign-in and resumes with its own settings', async () => {
  const settings = {typeValue: 'SCC_TYPE', subtypeValue: 'SCC_PARENT', extraDropdowns: []};
  const login = fixture({kind: 'PARENT', pathname: '/public/home.html', settings});
  const pending = login.session.get('ps_ecc_workflow_payload_v1');
  assert.equal(JSON.parse(pending).kind, 'PARENT');
  const resumed = fixture({hash: '', sessionStored: {ps_ecc_workflow_payload_v1: pending}});
  await waitFor(() => resumed.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(resumed.noteBox.value, 'PowerSchool header\n\n' + NOTE);
  assert.equal(resumed.session.has('ps_ecc_workflow_payload_v1'), false);
  assert.equal(resumed.submits, 0);
});

test('Parent Contact recovers after SSO loses sessionStorage and clears its backup', async () => {
  const settings = {typeValue: 'SCC_TYPE', subtypeValue: 'SCC_PARENT', extraDropdowns: [],
    dateFields: ['entryLogDate', 'UF-008019-1', 'UF-008041-1']};
  const login = fixture({kind: 'PARENT', pathname: '/public/home.html', settings});
  await waitFor(() => login.button);
  assert.equal(login.storage.ps_pending_handoff_v1.state.kind, 'PARENT');
  const resumed = fixture({hash: '', stored: login.storage});
  await waitFor(() => resumed.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(resumed.logType.value, 'SCC_TYPE');
  assert.equal(resumed.subtype.value, 'SCC_PARENT');
  assert.equal(resumed.noteBox.value, 'PowerSchool header\n\n' + NOTE);
  for (const control of [resumed.dateInput, resumed.incidentDate, resumed.actionDate]) {
    assert.equal(control.value, '9/18/2026');
  }
  assert.equal(resumed.session.has('ps_ecc_workflow_payload_v1'), false);
  assert.equal('ps_pending_handoff_v1' in resumed.storage, false);
  assert.equal(JSON.stringify(resumed.consoleEntries).includes('12345678'), false);
  assert.equal(JSON.stringify(resumed.consoleEntries).includes(NOTE), false);
  assert.equal(resumed.submits, 0);
});

test('demographics route finishes even when the screen picker reports another page', async () => {
  const demographicsUrl = '/teachers/studentpages/demographics.html?frn=123';
  const env = fixture({
    kind: 'DEMOGRAPHICS',
    pathname: '/teachers/studentpages/demographics.html',
    pageOptions: [
      ['/teachers/studentpages/contacts.html?frn=123', 'Contacts'],
      [demographicsUrl, 'Demographics']
    ],
    pageValue: '/teachers/studentpages/contacts.html?frn=123'
  });
  await waitFor(() =>
    env.button?.textContent === 'Demographics open — review student information'
  );
  assert.equal(env.assignments.length, 0);
  assert.equal(env.session.has('ps_ecc_workflow_payload_v1'), false);
});

const WORKFLOW_KEY = 'ps_ecc_workflow_payload_v1';
const READY_DEMOGRAPHICS = 'Demographics open — review student information';
const CONTACTS_URL = '/teachers/studentpages/contacts.html?frn=123';
const CUSTOM_DEMOGRAPHICS_URL = '/teachers/studentpages/custom_student_info.html?frn=123&sectionid=456';
const SCREEN_OPTIONS = [[CONTACTS_URL, 'Contacts'], [CUSTOM_DEMOGRAPHICS_URL, 'Demographics']];

test('custom Demographics URL is recognized with a stale picker and reordered query', async () => {
  const env = fixture({
    kind: 'DEMOGRAPHICS',
    pathname: '/teachers/studentpages/custom_student_info.html',
    search: '?sectionid=456&frn=123',
    pageOptions: [[CONTACTS_URL, 'Contacts'],
      ['custom_student_info.html?frn=123&sectionid=456#details', 'Demographics']],
    pageValue: CONTACTS_URL
  });
  await waitFor(() => env.button?.textContent === READY_DEMOGRAPHICS);
  assert.deepEqual(env.assignments, []);
  assert.equal(env.session.has(WORKFLOW_KEY), false);
  assert.equal(env.submits, 0);
});

test('standard Demographics page finishes without a screen picker', async () => {
  const env = fixture({
    kind: 'DEMOGRAPHICS', pathname: '/teachers/studentpages/demographics.html',
    pageOptions: null
  });
  await waitFor(() => env.button?.textContent === READY_DEMOGRAPHICS);
  assert.deepEqual(env.assignments, []);
  assert.equal(env.session.has(WORKFLOW_KEY), false);
});

test('a stale Demographics selection on Contacts does not falsely report success', async () => {
  const env = fixture({
    kind: 'DEMOGRAPHICS', pathname: '/teachers/studentpages/contacts.html',
    search: '?frn=123', pageOptions: SCREEN_OPTIONS, pageValue: CUSTOM_DEMOGRAPHICS_URL
  });
  await waitFor(() => env.assignments.length === 1);
  assert.notEqual(env.button?.textContent, READY_DEMOGRAPHICS);
});

test('Demographics navigation completes across documents and refresh does not restart it', async () => {
  const first = fixture({
    kind: 'DEMOGRAPHICS', pathname: '/teachers/studentpages/contacts.html',
    search: '?frn=123', pageOptions: SCREEN_OPTIONS, pageValue: CONTACTS_URL
  });
  await waitFor(() => first.assignments.length === 1);
  const arrived = fixture({
    hash: '', pathname: '/teachers/studentpages/custom_student_info.html',
    search: '?frn=123&sectionid=456', pageOptions: null,
    sessionStored: Object.fromEntries(first.session), stored: first.storage
  });
  await waitFor(() => arrived.button?.textContent === READY_DEMOGRAPHICS);
  assert.deepEqual(arrived.assignments, []);
  assert.equal(arrived.session.has(WORKFLOW_KEY), false);
  assert.equal('ps_pending_handoff_v1' in arrived.storage, false);
  assert.equal(arrived.noteBox.value, 'PowerSchool header');
  assert.equal(arrived.submits, 0);

  const refreshed = fixture({
    hash: '', pathname: '/teachers/studentpages/custom_student_info.html',
    search: '?frn=123&sectionid=456', pageOptions: SCREEN_OPTIONS, pageValue: CONTACTS_URL,
    sessionStored: Object.fromEntries(arrived.session), stored: arrived.storage
  });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(refreshed.assignments, []);
  assert.equal(refreshed.submits, 0);
  assert.equal(refreshed.button, undefined);
});

for (const destination of ['contacts', 'home', 'wrong-student']) {
  test('Demographics redirect to ' + destination + ' stops instead of navigating again', async () => {
    const first = fixture({
      kind: 'DEMOGRAPHICS', pathname: '/teachers/studentpages/contacts.html',
      search: '?frn=123', pageOptions: SCREEN_OPTIONS, pageValue: CONTACTS_URL
    });
    await waitFor(() => first.assignments.length === 1);
    const returned = fixture({
      hash: '',
      pathname: destination === 'home' ? '/teachers/home.html'
        : destination === 'wrong-student' ? '/teachers/studentpages/custom_student_info.html'
          : '/teachers/studentpages/contacts.html',
      search: destination === 'wrong-student' ? '?frn=999&sectionid=456' : '?frn=123',
      authenticatedInitially: true, pageOptions: SCREEN_OPTIONS, pageValue: CONTACTS_URL,
      sessionStored: Object.fromEntries(first.session), stored: first.storage
    });
    await waitFor(() => returned.button?.textContent === 'Demographics automation stopped');
    assert.deepEqual(returned.assignments, []);
    assert.equal(returned.submits, 0);
    assert.equal(returned.session.has(WORKFLOW_KEY), false);
    assert.equal('ps_pending_handoff_v1' in returned.storage, false);
    assert.match(returned.session.get('ps_helper_last_error_v1'), /reload loop/i);

    const refreshed = fixture({
      hash: '', pathname: '/teachers/home.html', authenticatedInitially: true,
      sessionStored: Object.fromEntries(returned.session), stored: returned.storage
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(refreshed.assignments, []);
    assert.equal(refreshed.submits, 0);
  });
}

const textOf = element => [element.textContent || '', ...(element.children || []).map(textOf)].join('');
const buttonsOf = element => [...(element.children || []).flatMap(child =>
  child.type === 'button' ? [child] : buttonsOf(child))];

test('manual choices show the values to paste into the Info row, under the workflow name', async () => {
  const env = fixture({
    kind: 'PARENT', outcome: '5+ Attempts',
    settings: { typeValue: '', subtypeValue: '', extraDropdowns: [] }
  });
  await waitFor(() => env.button?.textContent === '5+ Attempts: choose Type & Subtype, then click here');
  env.logType.value = '1187';
  env.subtype.value = 'GE:ECC';
  env.button.onclick();
  await waitFor(() => env.button?.textContent === '5+ Attempts ready — review & Submit');
  const panel = env.settingsPanel, text = textOf(panel);
  assert.match(text, /Settings for the "5\+ Attempts" row on Info/);
  assert.match(text, /Log Type value: 1187 \(Student Contact\)/);
  assert.match(text, /Subtype value: GE:ECC \(ECC\)/);
  assert.doesNotMatch(text, /12345678|spoke with parent/, 'no student data in the panel');
  const buttons = buttonsOf(panel);
  await buttons.find(b => b.textContent === 'Copy both (side-by-side cells)').onclick();
  await buttons.filter(b => b.textContent === 'Copy')[1].onclick();
  assert.deepEqual(env.clipboard, ['1187\tGE:ECC', 'GE:ECC']);
  assert.equal(env.submits, 0);
});

test('configured Settings show no copy panel; an unknown workflow name falls back to Parent Contact', async () => {
  const env = fixture({kind: 'PARENT', outcome: '<b>x</b>',
    settings: {typeValue: '1187', subtypeValue: 'SCC_PARENT', extraDropdowns: []}});
  await waitFor(() => env.button?.textContent === 'Parent Contact ready — review & Submit');
  assert.equal(env.settingsPanel, undefined);
});


const BATCH_WORKFLOW_KEY = 'ps_ecc_workflow_payload_v1';
function batchState(patch = {}) {
  return {kind: 'ECC', requestId: 'request-1', studentNumber: '12345678', studentFrn: '00123',
    date: '9/18/2026', note: NOTE, outcome: 'ECC Attempt', attemptNumber: null, stepCount: 0,
    settings: {typeValue: '1187', subtypeValue: 'GE:ECC', dateFields: ['entryLogDate', 'UF-008019-1', 'UF-008041-1']},
    priorLogIds: ['00811'], batch: {id: 'review-1', token: 'worker-token', index: 0}, ...patch};
}
const withState = state => ({hash: '', sessionStored: {[BATCH_WORKFLOW_KEY]: JSON.stringify(state)}});
const newLogQuery = '?frn=008-1&studentfrn=00123';
const oldLogUrl = '/teachers/log.html?frn=00811&studentfrn=00123';
const savedLogUrl = '/teachers/log.html?frn=00812&studentfrn=00123';

test('batch submits once, confirms the new record on the summary, and never reopens its edit page', async () => {
  const messages = [], runtime = async m => {messages.push(m); return {ok: true};};
  const first = fixture({...withState(batchState()), search: newLogQuery, original: 'Contact: Note', runtime, duplicateSubmit: true});
  await waitFor(() => first.submits === 1);
  assert.deepEqual(messages.map(m => m.type), ['PS_BATCH_GUARD', 'PS_BATCH_CLAIM']);
  assert.equal(messages[1].studentFrn, '00123');
  const submitting = JSON.parse(first.session.get(BATCH_WORKFLOW_KEY));
  assert.equal(submitting.phase, 'submitting');

  const summary = fixture({...withState(submitting), runtime,
    pathname: '/teachers/studentpages/stride_log_summary.html', search: '?frn=00123',
    logRecords: [oldLogUrl, savedLogUrl, savedLogUrl]});
  await waitFor(() => summary.button?.textContent === 'Saved — log summary kept open');
  assert.deepEqual(summary.assignments, []);
  assert.equal(summary.submits, 0);
  assert.equal(summary.session.has(BATCH_WORKFLOW_KEY), false);
  const saved = messages.filter(m => m.type === 'PS_BATCH_SAVED');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].reviewUrl, 'https://californiak12.powerschool.com/teachers/studentpages/stride_log_summary.html?frn=00123');
  assert.equal(saved[0].logUrl, 'https://californiak12.powerschool.com' + savedLogUrl);
  const refreshed = fixture({hash: '', sessionStored: Object.fromEntries(summary.session),
    pathname: '/teachers/studentpages/stride_log_summary.html', search: '?frn=00123', runtime});
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(refreshed.submits, 0); assert.deepEqual(refreshed.assignments, []);
  assert.equal(messages.filter(m => m.type === 'PS_BATCH_CLAIM').length, 1);
  assert.equal(messages.filter(m => m.type === 'PS_BATCH_SAVED').length, 1);
});

for (const [label, options] of [
  ['another student', {search: '?frn=008-1&studentfrn=00199', identity: '00199'}],
  ['existing saved log', {search: '?frn=00812&studentfrn=00123'}],
  ['missing Submit', {showSubmit: false}],
  ['disabled Submit', {submitDisabled: true}],
  ['a required field', {formValid: false}]
]) {
  test('batch stops before clicking Submit for ' + label, async () => {
    const messages = [];
    const env = fixture({...withState(batchState()), search: newLogQuery, original: 'Contact: Note', ...options,
      runtime: async m => {messages.push(m); return {ok: true};}});
    await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
    assert.equal(env.submits, 0); assert.equal(messages.some(m => m.type === 'PS_BATCH_CLAIM'), false);
    assert.equal(messages.some(m => m.type === 'PS_BATCH_FAILED'), true);
    if (label === 'another student' || label === 'existing saved log') assert.equal(env.noteBox.value, 'Contact: Note');
  });
}

test('background denial stops an inactive batch tab before it changes the form', async () => {
  const env = fixture({...withState(batchState()), search: newLogQuery, original: 'Contact: Note',
    runtime: async () => ({ok: false, error: 'This tab is not active.'})});
  await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
  assert.equal(env.noteBox.value, 'Contact: Note'); assert.equal(env.submits, 0);
});

test('reloading an unconfirmed submission stops without clicking again', async () => {
  const state = batchState({phase: 'submitting'});
  const env = fixture({...withState(state), search: newLogQuery, original: 'Contact: ' + NOTE});
  await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
  assert.equal(env.submits, 0);
  assert.match(env.session.get('ps_helper_last_error_v1'), /will not submit again/);
});

test('a submission timeout reports uncertainty instead of retrying', async () => {
  const env = fixture({...withState(batchState()), search: newLogQuery, original: 'Contact: Note'});
  await waitFor(() => env.submits === 1);
  env.expireSubmission();
  assert.equal(env.button.textContent, 'Batch stopped — check this log');
  assert.equal(env.submits, 1);
});

test('ambiguous new saved logs stop before picking an arbitrary record', async () => {
  const env = fixture({...withState(batchState({phase: 'submitting'})),
    pathname: '/teachers/studentpages/stride_log_summary.html', search: '?frn=00123',
    logRecords: [oldLogUrl, savedLogUrl, '/teachers/log.html?frn=00813&studentfrn=00123']});
  await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
  assert.equal(env.assignments.length, 0); assert.equal(env.submits, 0);
  assert.match(env.session.get('ps_helper_last_error_v1'), /More than one new log/);
});

for (const [label, changes] of [
  ['note', {logRecords: [oldLogUrl, {url: savedLogUrl, text: 'Different saved note'}]}],
  ['student summary', {search: '?frn=00199'}],
  ['linked student', {logRecords: [oldLogUrl, '/teachers/log.html?frn=00812&studentfrn=00199']}]
]) {
  test('summary ' + label + ' mismatch stops without opening an edit form or advancing', async () => {
    const messages = [];
    const state = batchState({phase: 'submitting', prepared: {note: 'Contact: ' + NOTE}});
    const env = fixture({...withState(state),
      pathname: '/teachers/studentpages/stride_log_summary.html', search: '?frn=00123',
      logRecords: [oldLogUrl, savedLogUrl], ...changes,
      runtime: async m => {messages.push(m); return {ok: true};}});
    await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
    assert.equal(messages.some(m => m.type === 'PS_BATCH_SAVED'), false);
    assert.equal(env.submits, 0); assert.deepEqual(env.assignments, []);
  });
}

test('legacy edit-verification state never triggers another navigation or submission', async () => {
  const env = fixture({...withState(batchState({phase: 'verifying', savedLogId: '00812'})),
    search: '?frn=00812', savedRecordId: '00812', identityInAction: true});
  await waitFor(() => env.button?.textContent === 'Batch stopped — check this log');
  assert.deepEqual(env.assignments, []); assert.equal(env.submits, 0);
});

test('batch launcher strips its hash and sends one batch message without filling or submitting a log', async () => {
  const messages = [], data = {id: 'review-1', entries: []};
  const env = fixture({hash: '#eccbatch=' + Buffer.from(JSON.stringify(data)).toString('base64url'),
    runtime: async m => {messages.push(m); return {ok: true};}});
  await waitFor(() => messages.length === 1);
  assert.equal(messages[0].type, 'PS_BATCH_START');
  assert.equal(env.submits, 0); assert.equal(env.session.has(BATCH_WORKFLOW_KEY), false);
  assert.equal(env.noteBox.value, 'PowerSchool header');
});

test('an ordinary handoff cannot enable automatic submission with an autoSubmit flag', async () => {
  const data = {requestId: 'ordinary', studentNumber: '12345678', date: '9/18/2026', note: NOTE, autoSubmit: true};
  const env = fixture({kind: 'ECC', original: 'Contact: Note',
    hash: '#ecc=' + Buffer.from(JSON.stringify(data)).toString('base64url')});
  await waitFor(() => env.button?.textContent === 'ECC ready — review & Submit');
  assert.equal(env.submits, 0);
});

