(() => {
  'use strict';

  // ============================================================
  // PowerSchool Helper v3
  //
  // Security / behavior:
  // - Runs only on PowerSchool teacher pages.
  // - Reads no cookies or passwords.
  // - Makes no outside network requests.
  // - Handoff payloads are removed from the URL immediately and kept in
  //   PowerSchool sessionStorage with a short-lived sign-in recovery backup.
  // - Individual handoffs remain manual. Only the active, explicitly started
  //   ECC batch can claim one Submit, then verify the saved record.
  // ============================================================

  const SONOMA_CODE = 'CAVA-SO';
  const SONOMA_NAME = 'California Virtual Academies @ Sonoma';

  const OR010_SECTION_ID = '37151';
  const OR010_SECTION_NAME =
    'OR010SYNA02-ORN010 Online Learning 6-12-S1SHA15HR';

  const OR010_PENDING_KEY = 'ps_or010_pending';
  const OR010_ATTEMPT_KEY = 'ps_or010_switch_attempts';
  const OR010_BUTTON_ID = 'ps-or010-homeroom-button';

  const ECC_STORAGE_KEY = 'ps_ecc_workflow_payload_v1';
  const PENDING_HANDOFF_STORAGE_KEY = 'ps_pending_handoff_v1';
  const PENDING_HANDOFF_MAX_AGE_MS = 30 * 60 * 1000;
  const ECC_BUTTON_ID = 'ps-ecc-status-button';
  const ECC_MAX_STEPS = 12;
  const SCC_TYPE_KEY = 'sccLogTypeValue';
  const SCC_SUBTYPE_KEY = 'sccLogSubtypeValue';
  const SCC_TYPE_LABEL_KEY = 'sccLogTypeLabel';
  const SCC_SUBTYPE_LABEL_KEY = 'sccLogSubtypeLabel';

  const ERROR_PANEL_ID = 'ps-helper-error-panel';
  const SETTINGS_PANEL_ID = 'ps-helper-settings-panel';
  const ERROR_STORAGE_KEY = 'ps_helper_last_error_v1';
  let eccWorkflowRunning = false;
  let signInObserver = null;

  // PowerSchool ECC form values discovered on the live form.
  const ECC_LOG_TYPE_VALUE = '1187';   // Student Contact
  const ECC_SUBTYPE_VALUE = 'GE:ECC';  // GE:ECC Enduring Con. Call
  const ECC_NOTE_SELECTOR = 'textarea[name="UF-008009-1"]';

  // ============================================================
  // GENERAL HELPERS
  // ============================================================

  function normalize(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function waitFor(getter, timeout = 10000, interval = 100, rejectErrors = false) {
    return new Promise((resolve, reject) => {
      const start = Date.now();

      const timer = setInterval(() => {
        let result = null;

        try {
          result = getter();
        } catch (error) {
          if (rejectErrors) {
            clearInterval(timer);
            reject(error);
            return;
          }
          // Keep waiting.
        }

        if (result) {
          clearInterval(timer);
          resolve(result);
          return;
        }

        if (Date.now() - start >= timeout) {
          clearInterval(timer);
          reject(
            new Error('Timed out waiting for the PowerSchool page.')
          );
        }
      }, interval);
    });
  }

  function fireEvents(element) {
    element.dispatchEvent(
      new Event('input', { bubbles: true })
    );

    element.dispatchEvent(
      new Event('change', { bubbles: true })
    );
  }

  function showPersistentError(title, message) {
    const record = {
      title: String(title || 'PowerSchool Helper Error'),
      message: String(message || 'Unknown error'),
      time: new Date().toLocaleString()
    };

    sessionStorage.setItem(
      ERROR_STORAGE_KEY,
      JSON.stringify(record)
    );

    let panel = document.getElementById(ERROR_PANEL_ID);

    if (!panel) {
      panel = document.createElement('div');
      panel.id = ERROR_PANEL_ID;

      Object.assign(panel.style, {
        position: 'fixed',
        left: '16px',
        bottom: '16px',
        zIndex: '2147483647',
        width: 'min(620px, calc(100vw - 32px))',
        maxHeight: '45vh',
        overflow: 'auto',
        padding: '12px',
        border: '2px solid #9c2f2f',
        borderRadius: '8px',
        background: '#fff7f7',
        color: '#222',
        fontFamily: 'Arial, sans-serif',
        boxShadow: '0 4px 16px rgba(0,0,0,0.3)'
      });

      document.body.appendChild(panel);
    }

    panel.innerHTML = '';

    const heading = document.createElement('div');
    heading.textContent = record.title + ' · ' + record.time;
    Object.assign(heading.style, {
      fontWeight: '700',
      marginBottom: '8px',
      color: '#8b1f1f'
    });

    const text = document.createElement('pre');
    text.textContent = record.message;
    Object.assign(text.style, {
      whiteSpace: 'pre-wrap',
      userSelect: 'text',
      margin: '0 0 10px 0',
      fontFamily: 'Consolas, monospace',
      fontSize: '12px'
    });

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy error';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(
          record.title + '\n' + record.time + '\n\n' + record.message
        );
        copy.textContent = 'Copied';
      } catch (_) {
        text.focus?.();
        window.getSelection()?.selectAllChildren(text);
      }
    };

    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Dismiss';
    close.style.marginLeft = '8px';
    close.onclick = () => {
      sessionStorage.removeItem(ERROR_STORAGE_KEY);
      panel.remove();
    };

    panel.appendChild(heading);
    panel.appendChild(text);
    panel.appendChild(copy);
    panel.appendChild(close);
  }

  function restorePersistentError() {
    const raw = sessionStorage.getItem(ERROR_STORAGE_KEY);
    if (!raw) return;

    try {
      const record = JSON.parse(raw);
      showPersistentError(record.title, record.message);
    } catch (_) {
      sessionStorage.removeItem(ERROR_STORAGE_KEY);
    }
  }

  // Shown after Type/Subtype were chosen by hand, so the teacher can paste the
  // values into the workflow's PowerSchoolSettings row on Info and skip the
  // manual step next time. Contains no student data.
  function showSettingsPanel(workflow, choices) {
    document.getElementById(SETTINGS_PANEL_ID)?.remove();
    const panel = document.createElement('div');
    panel.id = SETTINGS_PANEL_ID;
    Object.assign(panel.style, {
      position: 'fixed', right: '16px', bottom: '16px', zIndex: '2147483647',
      width: 'min(460px, calc(100vw - 32px))', padding: '12px',
      border: '2px solid #174a75', borderRadius: '8px', background: '#f3f8fd',
      color: '#222', fontFamily: 'Arial, sans-serif', fontSize: '13px',
      boxShadow: '0 4px 16px rgba(0,0,0,0.3)'
    });
    const heading = document.createElement('div');
    heading.textContent = 'Settings for the "' + workflow + '" row on Info';
    Object.assign(heading.style, { fontWeight: '700', marginBottom: '6px', color: '#174a75' });
    panel.appendChild(heading);
    const help = document.createElement('div');
    help.textContent = 'Paste these into Log Type value and Subtype value to skip choosing them next time.';
    help.style.marginBottom = '8px';
    panel.appendChild(help);
    const copyButton = (text, value) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.style.marginRight = '6px';
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(value);
          button.textContent = 'Copied';
        } catch (_) {
          button.textContent = 'Copy failed: select the value instead';
        }
      };
      return button;
    };
    for (const [name, value, shown] of [
      ['Log Type value', choices.typeValue, choices.typeText],
      ['Subtype value', choices.subtypeValue, choices.subtypeText]
    ]) {
      const row = document.createElement('div');
      row.style.margin = '4px 0';
      const code = document.createElement('code');
      code.textContent = value;
      Object.assign(code.style, { userSelect: 'all', fontFamily: 'Consolas, monospace',
        background: '#fff', padding: '1px 4px', border: '1px solid #c5d6e8' });
      const span = text => {
        const element = document.createElement('span');
        element.textContent = text;
        return element;
      };
      row.appendChild(span(name + ': '));
      row.appendChild(code);
      row.appendChild(span(shown ? ' (' + shown + ') ' : ' '));
      row.appendChild(copyButton('Copy', value));
      panel.appendChild(row);
    }
    const actions = document.createElement('div');
    actions.style.marginTop = '8px';
    // A tab between the values fills two side-by-side cells in one paste.
    actions.appendChild(copyButton('Copy both (side-by-side cells)', choices.typeValue + '\t' + choices.subtypeValue));
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Dismiss';
    close.onclick = () => panel.remove();
    actions.appendChild(close);
    panel.appendChild(actions);
    document.body.appendChild(panel);
    return panel;
  }

  // ============================================================
  // SCHOOL PICKER
  // ============================================================

  function getSchoolPicker() {
    return document.getElementById(
      'school_picker_teacherSchoolPicker_toggle_btn'
    );
  }

  function currentSchoolIsSonoma() {
    const picker = getSchoolPicker();

    if (!picker) return false;

    const text = normalize(picker.textContent);

    return (
      text.includes(SONOMA_CODE) ||
      text.includes(SONOMA_NAME)
    );
  }

  async function switchToSonoma() {
    const picker = await waitFor(
      () => getSchoolPicker()
    );

    if (picker.getAttribute('aria-expanded') !== 'true') {
      picker.click();
    }

    const sonomaOption = await waitFor(() => {
      const options = [
        ...document.querySelectorAll('li[role="menuitem"]')
      ];

      return (
        options.find(item =>
          normalize(item.textContent).includes(SONOMA_CODE)
        ) ||
        options.find(item =>
          normalize(item.textContent).includes(SONOMA_NAME)
        )
      );
    });

    console.log(
      '[PowerSchool Helper] Switching to Sonoma:',
      normalize(sonomaOption.textContent)
    );

    sonomaOption.click();
  }

  // ============================================================
  // OR010 HOMEROOM SHORTCUT
  // ============================================================

  function alreadyOnOR010() {
    const label = [
      ...document.querySelectorAll('b')
    ].find(
      el => normalize(el.textContent) === 'Teacher Section:'
    );

    if (!label || !label.nextElementSibling) {
      return false;
    }

    return normalize(
      label.nextElementSibling.textContent
    ).includes(OR010_SECTION_NAME);
  }

  function getOR010Button() {
    return document.getElementById(OR010_BUTTON_ID);
  }

  function setOR010Button(text, disabled = false) {
    const button = getOR010Button();

    if (!button) return;

    button.textContent = text;
    button.disabled = disabled;
    button.style.opacity = disabled ? '0.72' : '1';
    button.style.cursor = disabled ? 'wait' : 'pointer';
  }

  function clearOR010Pending() {
    sessionStorage.removeItem(OR010_PENDING_KEY);
    sessionStorage.removeItem(OR010_ATTEMPT_KEY);
  }

  function submitOR010Search() {
    clearOR010Pending();

    setOR010Button('Opening OR010…', true);

    const fields = {
      timeframe: 'Current',
      teacherSectionID: OR010_SECTION_ID,
      selectedSectionIds: OR010_SECTION_ID,
      sectionName: OR010_SECTION_NAME,
      from: 'ds'
    };

    const form = document.createElement('form');

    form.method = 'POST';
    form.action = '/teachers/studentSearchResults.html';
    form.style.display = 'none';

    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');

      input.type = 'hidden';
      input.name = name;
      input.value = value;

      form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();
  }

  async function continueOR010Workflow() {
    try {
      if (alreadyOnOR010()) {
        clearOR010Pending();
        setOR010Button('OR010 Homeroom ✓');
        return;
      }

      setOR010Button('Checking school…', true);

      await waitFor(
        () => getSchoolPicker()
      );

      if (currentSchoolIsSonoma()) {
        submitOR010Search();
        return;
      }

      const attempts =
        Number(
          sessionStorage.getItem(OR010_ATTEMPT_KEY) || '0'
        ) + 1;

      sessionStorage.setItem(
        OR010_ATTEMPT_KEY,
        String(attempts)
      );

      if (attempts > 3) {
        throw new Error(
          'Could not switch PowerSchool to Sonoma.'
        );
      }

      setOR010Button('Switching to Sonoma…', true);
      await switchToSonoma();

    } catch (error) {
      clearOR010Pending();
      setOR010Button('OR010: Could not open');

      console.error('[PowerSchool OR010]', error);

      showPersistentError(
        'OR010 shortcut could not finish',
        error?.message || String(error)
      );
    }
  }

  function createOR010Button() {
    if (document.getElementById(OR010_BUTTON_ID)) {
      return;
    }

    const button = document.createElement('button');

    button.id = OR010_BUTTON_ID;
    button.type = 'button';
    button.textContent = alreadyOnOR010()
      ? 'OR010 Homeroom ✓'
      : 'Open OR010 Homeroom';

    Object.assign(button.style, {
      position: 'fixed',
      left: '16px',
      top: '16px',
      zIndex: '2147483646',
      minHeight: '40px',
      padding: '9px 13px',
      border: '1px solid #174a75',
      borderRadius: '6px',
      background: '#1d5f91',
      color: '#ffffff',
      fontFamily: 'Arial, sans-serif',
      fontSize: '13px',
      fontWeight: '700',
      cursor: 'pointer',
      boxShadow: '0 2px 7px rgba(0,0,0,0.25)'
    });

    button.addEventListener('click', () => {
      sessionStorage.setItem(OR010_PENDING_KEY, 'yes');
      sessionStorage.setItem(OR010_ATTEMPT_KEY, '0');
      continueOR010Workflow();
    });

    document.body.appendChild(button);
  }

  // ============================================================
  // ECC PAYLOAD
  // ============================================================

  function decodeBase64Url(text) {
    let base64 = text
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    while (base64.length % 4) {
      base64 += '=';
    }

    const binary = atob(base64);

    const bytes = Uint8Array.from(
      binary,
      c => c.charCodeAt(0)
    );

    return new TextDecoder().decode(bytes);
  }

  function importPowerSchoolPayloadFromHash() {
    const hash = location.hash || '';
    const handoff = [
      { marker: '#demographics=', kind: 'DEMOGRAPHICS' },
      { marker: '#scc=', kind: 'SCC' },
      { marker: '#parent=', kind: 'PARENT' },
      { marker: '#ecc=', kind: 'ECC' }
    ].find(candidate => hash.startsWith(candidate.marker));
    if (!handoff) return null;

    const kind = handoff.kind;
    const encoded = hash.slice(handoff.marker.length);

    // Remove the student/note payload from the visible URL immediately.
    history.replaceState(
      null,
      document.title,
      location.pathname + location.search
    );

    try {
      const payload = JSON.parse(
        decodeBase64Url(encoded)
      );

      const studentNumber = String(
        payload.studentNumber || ''
      ).trim();

      const date = String(
        payload.date || ''
      ).trim();

      const note = String(
        payload.note || ''
      ).trim();

      if (!/^\d+$/.test(studentNumber)) {
        throw new Error(
          'Invalid or missing student number.'
        );
      }

      if (kind !== 'DEMOGRAPHICS' && !note) {
        throw new Error(
          'The ' + kind + ' note is empty.'
        );
      }

      const state = {
        kind,
        batch: payload.batch && typeof payload.batch === 'object'
          ? {id: String(payload.batch.id || ''), token: String(payload.batch.token || ''), index: payload.batch.index}
          : null,
        requestId: String(payload.requestId || '').trim(),
        studentNumber,
        date,
        note,
        outcome: String(payload.outcome || '').trim(),
        attemptNumber: Number(payload.attemptNumber || 0) || null,
        settings: payload.settings && typeof payload.settings === 'object'
          ? {
              typeValue: String(payload.settings.typeValue || '').trim(),
              subtypeValue: String(payload.settings.subtypeValue || '').trim(),
              extraDropdowns: Array.isArray(payload.settings.extraDropdowns)
                ? payload.settings.extraDropdowns : [],
              dateFields: Array.isArray(payload.settings.dateFields)
                ? payload.settings.dateFields.map(value => String(value || '').trim()).filter(Boolean)
                : [],
              dateField: String(payload.settings.dateField || '').trim(),
              tagMap: payload.settings.tagMap && typeof payload.settings.tagMap === 'object' &&
                !Array.isArray(payload.settings.tagMap) ? payload.settings.tagMap : {},
              tagLabel: String(payload.settings.tagLabel || '').trim()
            }
          : null,
        stepCount: 0,
        startedAt: Date.now()
      };

      sessionStorage.setItem(
        ECC_STORAGE_KEY,
        JSON.stringify(state)
      );

      return state;

    } catch (error) {
      console.error(
        '[PowerSchool ' + kind + '] Could not read handoff payload.',
        error
      );

      showPersistentError(
        kind + ' handoff could not be read',
        error?.message || String(error)
      );

      return null;
    }
  }

  function loadECCState() {
    const raw = sessionStorage.getItem(ECC_STORAGE_KEY);

    if (!raw) return null;

    try {
      return JSON.parse(raw);
    } catch (_) {
      sessionStorage.removeItem(ECC_STORAGE_KEY);
      return null;
    }
  }

  function saveECCState(state) {
    sessionStorage.setItem(
      ECC_STORAGE_KEY,
      JSON.stringify(state)
    );
  }

  function persistPendingHandoff_(state) {
    return chrome.storage.local.set({
      [PENDING_HANDOFF_STORAGE_KEY]: {
        savedAt: Date.now(),
        state: state
      }
    }).catch(() => {
      // sessionStorage remains the same-tab fallback.
    });
  }

  async function restorePendingHandoff_() {
    try {
      const stored = await chrome.storage.local.get({
        [PENDING_HANDOFF_STORAGE_KEY]: null
      });
      const record = stored[PENDING_HANDOFF_STORAGE_KEY];
      const state = record && record.state;
      const age = Date.now() - Number(record?.savedAt || 0);
      if (!state || age < 0 || age > PENDING_HANDOFF_MAX_AGE_MS ||
          !/^\d+$/.test(String(state.studentNumber || '')) ||
          !['DEMOGRAPHICS', 'SCC', 'ECC', 'PARENT'].includes(state.kind)) {
        if (record) await chrome.storage.local.remove(PENDING_HANDOFF_STORAGE_KEY);
        return null;
      }
      sessionStorage.setItem(ECC_STORAGE_KEY, JSON.stringify(state));
      // Claim this backup so another post-login tab cannot replay it.
      await chrome.storage.local.remove(PENDING_HANDOFF_STORAGE_KEY);
      return state;
    } catch (_) {
      return null;
    }
  }

  function clearECCState() {
    const batch = loadECCState()?.batch;
    sessionStorage.removeItem(ECC_STORAGE_KEY);
    if (!batch) chrome.storage.local.remove(PENDING_HANDOFF_STORAGE_KEY).catch(() => {});
  }

  async function batchMessage(state, type, extra = {}) {
    const result = await chrome.runtime.sendMessage({type, batchId: state.batch.id,
      token: state.batch.token, requestId: state.requestId, ...extra});
    if (!result?.ok) throw new Error(result?.error || 'The batch stopped. Nothing was retried.');
    return result;
  }

  async function importBatchFromHash() {
    if (!location.hash.startsWith('#eccbatch=')) return false;
    const encoded = location.hash.slice('#eccbatch='.length);
    history.replaceState(null, document.title, location.pathname + location.search);
    if (encoded.length > 2000000 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('Invalid ECC batch handoff.');
    const result = await chrome.runtime.sendMessage({type: 'PS_BATCH_START',
      payload: JSON.parse(decodeBase64Url(encoded))});
    if (!result?.ok) throw new Error(result?.error || 'Could not start the ECC batch.');
    return true;
  }

  function assertBatchStudent(state, form) {
    if (!/^001\d+$/.test(state.studentFrn || '')) throw new Error('The batch has no verified student context.');
    const current = new URL(location.href);
    const supplied = current.searchParams.get(form ? 'studentfrn' : 'frn');
    const hidden = form ? [...form.querySelectorAll('input')].filter(c => c.name?.toLowerCase() === 'studentfrn') : [];
    // Saved edit links contain only the log FRN. PowerSchool binds the student
    // in the form's summary destination instead of a hidden studentfrn field.
    const action = form ? new URL(form.action || location.href, location.href) : null;
    const actionStudent = action?.origin === location.origin &&
      action.pathname.toLowerCase() === '/teachers/studentpages/stride_log_summary.html'
      ? action.searchParams.get('frn') : null;
    if (hidden.length > 1 || (supplied && supplied !== state.studentFrn) ||
        (actionStudent && actionStudent !== state.studentFrn) ||
        hidden.some(c => c.value !== state.studentFrn) || (!supplied && !hidden.length && !actionStudent)) {
      throw new Error('PowerSchool student context does not match this batch entry.');
    }
  }

  function savedLogLinks() {
    const records = new Map();
    for (const link of document.querySelectorAll('a[href]')) {
      const url = new URL(link.getAttribute('href'), location.href);
      const id = url.searchParams.get('frn') || '';
      if (url.origin === location.origin && url.pathname.toLowerCase() === '/teachers/log.html' &&
          /^008\d+$/.test(id) && Number(id.slice(3)) > 0) records.set(id, {id, url: url.href});
    }
    return [...records.values()];
  }

  function savedFieldName(name, logId) {
    // New UF controls use record -1; saved controls use the numeric log ID.
    return /^UF-\d{6}-1$/.test(name) ? name.slice(0, -2) + logId.slice(3) : name;
  }

  async function verifySavedBatchLog(state) {
    if (state.phase === 'submitting') {
      if (!location.pathname.toLowerCase().endsWith('/teachers/studentpages/stride_log_summary.html')) {
        throw new Error('Submit did not return to Log Entries. Check this tab; the extension will not submit again.');
      }
      assertBatchStudent(state);
      if (!Array.isArray(state.priorLogIds)) throw new Error('The original log list was not recorded.');
      const record = await waitFor(() => {
        const fresh = savedLogLinks().filter(record => !state.priorLogIds.includes(record.id));
        if (fresh.length > 1) throw new Error('More than one new log appeared. Check the saved log manually.');
        return fresh[0];
      }, 10000, 100, true);
      state.phase = 'verifying'; state.savedLogId = record.id;
      saveECCState(state);
      location.assign(record.url);
      return;
    }
    if (new URL(location.href).searchParams.get('frn') !== state.savedLogId) throw new Error('PowerSchool opened a different saved log.');
    const logType = await waitFor(() => document.getElementById('logtype'));
    const note = await waitFor(() => document.querySelector('textarea[name="' + savedFieldName('UF-008009-1', state.savedLogId) + '"]'));
    const form = note.closest('form');
    if (!form) throw new Error('The saved log form is unavailable.');
    assertBatchStudent(state, form);
    if (logType.value !== state.prepared.typeValue ||
        document.querySelector('select[name="subtype"]')?.value !== state.prepared.subtypeValue ||
        normalize(note.value) !== normalize(state.prepared.note)) {
      throw new Error('The saved log does not match the prepared note or contact choices. Check it manually.');
    }
    const controls = [...form.querySelectorAll('input, select')];
    for (const name of state.prepared.dateFields) {
      const savedName = savedFieldName(name, state.savedLogId);
      const matches = controls.filter(c => c.name === savedName || c.id === savedName);
      if (matches.length !== 1 || comparableDate(matches[0].value) !== comparableDate(state.date)) {
        throw new Error('The saved log date could not be verified.');
      }
    }
    for (const {name, value} of state.settings?.extraDropdowns || []) {
      const savedName = savedFieldName(name, state.savedLogId);
      const matches = controls.filter(c => c.name === savedName || c.id === savedName);
      if (matches.length !== 1 || matches[0].value !== value) throw new Error('A saved dropdown could not be verified.');
    }
    if (state.prepared.tagLabel) await selectConfiguredTag(logType, state.prepared.tagLabel, true);
    await batchMessage(state, 'PS_BATCH_SAVED', {reviewUrl: location.href, studentFrn: state.studentFrn});
    clearECCState();
    setECCButton('Saved & verified — review or edit this log', 'ready');
  }

  async function submitBatchLog(state, note, selections, dateFields, tagLabel) {
    const form = note.closest('form');
    if (!form) throw new Error('The PowerSchool log form is unavailable.');
    assertBatchStudent(state, form);
    const id = new URL(location.href).searchParams.get('frn') || '';
    if (/^008\d+$/.test(id) && Number(id.slice(3)) > 0) throw new Error('Refusing to automatically submit an existing log.');
    if (!Array.isArray(state.priorLogIds)) throw new Error('The original log list was not recorded.');
    const buttons = [...form.querySelectorAll('#btnSubmit')];
    const submit = buttons.find(button => !button.disabled && button.getAttribute('aria-disabled') !== 'true');
    // PowerSchool repeats the same Submit control above and below the form.
    // Accept equivalent controls for this form, then click only the first one.
    const signature = button => JSON.stringify([button.name || '', button.value || '',
      ...['formaction', 'formmethod', 'formtarget'].map(name => button.getAttribute(name))]);
    if (!submit || buttons.some(button => button.closest('form') !== form ||
        String(button.type).toLowerCase() !== 'submit' || signature(button) !== signature(submit))) {
      throw new Error('PowerSchool Submit is missing, ambiguous, or disabled.');
    }
    const action = new URL(form.action || location.href, location.href);
    if (action.origin !== location.origin || !action.pathname.toLowerCase().startsWith('/teachers/')) {
      throw new Error('The log form has an unexpected submission destination.');
    }
    for (const name of ['formaction', 'formmethod', 'formtarget']) {
      if (submit.getAttribute(name)) throw new Error('PowerSchool Submit overrides the expected form submission.');
    }
    if (form.checkValidity && !form.checkValidity()) throw new Error('PowerSchool requires another field before submitting.');
    state.prepared = {typeValue: selections.typeValue, subtypeValue: selections.subtypeValue,
      note: String(note.value), dateFields: [...new Set(dateFields)], tagLabel};
    state.phase = 'submitting';
    saveECCState(state);
    // The durable claim happens before the click. Refreshes, duplicate events,
    // and uncertain responses cannot claim another submission for this entry.
    await batchMessage(state, 'PS_BATCH_CLAIM', {studentFrn: state.studentFrn});
    setECCButton('Submitting log — waiting to verify the saved entry');
    submit.click();
    setTimeout(() => {
      if (loadECCState()?.phase === 'submitting') failECC('Submission has not been confirmed. Check this tab before doing anything else. No retry was made.');
    }, 15000);
  }

  // A Parent Contact handoff can carry another workflow's name (for example
  // "5+ Attempts" from the roster), which the status button then shows.
  function getWorkflowLabel(kind, outcome) {
    const named = String(outcome || '').trim();
    if (kind === 'PARENT' && /^[A-Za-z0-9 +&()\/.-]{1,40}$/.test(named)) return named;
    return kind === 'DEMOGRAPHICS' ? 'Demographics' :
      kind === 'PARENT' ? 'Parent Contact' : kind;
  }

  // ============================================================
  // ECC STATUS BUTTON — TOP LEFT
  // ============================================================

  function getECCButton() {
    return document.getElementById(ECC_BUTTON_ID);
  }

  function setECCButton(text, mode = 'working') {
    let button = getECCButton();

    if (!button) {
      button = document.createElement('button');

      button.id = ECC_BUTTON_ID;
      button.type = 'button';

      Object.assign(button.style, {
        position: 'fixed',
        left: '16px',
        top: '64px',
        zIndex: '2147483647',
        minHeight: '40px',
        padding: '9px 13px',
        border: '1px solid #555',
        borderRadius: '6px',
        color: '#ffffff',
        fontFamily: 'Arial, sans-serif',
        fontSize: '13px',
        fontWeight: '700',
        boxShadow: '0 2px 7px rgba(0,0,0,0.25)'
      });

      document.body.appendChild(button);
    }

    button.textContent = text;

    if (mode === 'ready') {
      button.style.background = '#217346';
      button.style.cursor = 'default';
      button.disabled = true;

    } else if (mode === 'setup') {
      button.style.background = '#174a75';
      button.style.cursor = 'pointer';
      button.disabled = false;

    } else if (mode === 'error') {
      button.style.background = '#9c2f2f';
      button.style.cursor = 'pointer';
      button.disabled = false;

    } else {
      button.style.background = '#6b5a16';
      button.style.cursor = 'wait';
      button.disabled = true;
    }
  }

  function failECC(message) {
    const pending = loadECCState();
    if (pending?.batch) {
      batchMessage(pending, 'PS_BATCH_FAILED').catch(() => {});
      pending.phase = 'failed'; saveECCState(pending);
      setECCButton('Batch stopped — check this log', 'setup');
      showPersistentError('ECC batch stopped', message + '\n\nLater entries were not started. Check this log before continuing manually.');
      return;
    }
    const failed = loadECCState();
    const kind = getWorkflowLabel(failed?.kind || 'ECC', failed?.outcome);
    console.error('[PowerSchool ' + kind + ']', message);

    clearECCState();
    setECCButton(kind + ' automation stopped', 'error');

    const button = getECCButton();

    if (button) {
      button.onclick = () => button.remove();
    }

    showPersistentError(
      kind + ' automation stopped before submitting anything',
      message + '\n\nYou can continue manually in PowerSchool.'
    );
  }

  // ============================================================
  // STUDENT SEARCH
  // ============================================================

  function submitStudentNumberSearch(studentNumber) {
    const form = document.createElement('form');

    form.method = 'POST';
    form.action = '/teachers/studentSearchResults.html';
    form.style.display = 'none';

    const fields = {
      studentPrefLast: '',
      studentPrefFirst: '',
      stunum: studentNumber,
      gradeLevel: '',
      timeframe: 'Current',
      from: 'ds'
    };

    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');

      input.type = 'hidden';
      input.name = name;
      input.value = value;

      form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();
  }

  function findStudentRow(studentNumber) {
    // Student Numbers are identifiers: never accept another student's longer
    // number because it happens to contain the requested digits.
    if (!/^\d+$/.test(studentNumber)) throw new Error('Invalid student number.');
    const exactNumber = new RegExp('(^|\\D)' + studentNumber + '(?!\\d)');
    const matches = [
      ...document.querySelectorAll('tr')
    ].filter(row => exactNumber.test(normalize(row.textContent)));
    if (matches.length > 1) {
      throw new Error('More than one search result matches Student Number ' + studentNumber + '. Select the student manually before logging.');
    }
    return matches[0] || null;
  }

  function findStudentInfoLink(row) {
    if (!row) return null;

    const links = [
      ...row.querySelectorAll('a[href]')
    ];

    return (
      links.find(a =>
        normalize(a.textContent)
          .toLowerCase()
          .includes('view student info')
      ) ||
      links.find(a =>
        /studentpages|student\.html|frn=/i.test(
          a.getAttribute('href') || ''
        )
      ) ||
      null
    );
  }

  // ============================================================
  // STUDENT SCREEN -> LOG ENTRIES FALLBACK
  // ============================================================

  function getLogEntriesUrl() {
    const screenPicker = document.querySelector(
      'select[name="page"]'
    );

    if (!screenPicker) {
      return null;
    }

    const logOption = [
      ...screenPicker.options
    ].find(option =>
      normalize(option.textContent) === 'Log Entries'
    );

    return logOption?.value || null;
  }

  function isSamePowerSchoolScreen(url) {
    try {
      const target = new URL(url, location.href);
      const current = new URL(location.href);
      // Resolve relative links against this document, ignore fragments, and
      // normalize query ordering. Keep query values (especially frn) intact.
      target.searchParams.sort();
      current.searchParams.sort();
      return target.origin === current.origin &&
        target.pathname.toLowerCase() === current.pathname.toLowerCase() &&
        target.search === current.search;
    } catch (_) {
      return false;
    }
  }

  function getDemographicsScreen() {
    // This page can be rendered without the navigation picker.
    if (location.pathname.toLowerCase()
      .endsWith('/teachers/studentpages/demographics.html')) {
      return { isCurrent: true, url: '' };
    }

    const screenPicker = document.querySelector(
      'select[name="page"]'
    );
    if (!screenPicker) return null;

    const option = [
      ...screenPicker.options
    ].find(candidate =>
      normalize(candidate.textContent).toLowerCase() === 'demographics'
    );
    if (!option) return null;

    // PowerSchool can keep the previous selection on both Contacts and
    // Demographics. The option's destination is authoritative, not selection.
    return {
      isCurrent: !!option.value && isSamePowerSchoolScreen(option.value),
      url: option.value || ''
    };
  }

  function finishDemographics() {
    clearECCState();
    setECCButton('Demographics open — review student information', 'ready');
  }

  // ============================================================
  // LOG ENTRIES -> NEW LOG
  // ============================================================

  function getNewLogUrl() {
    const newLogLink = document.querySelector(
      'a#btnNew[href*="/teachers/log.html"]'
    );

    if (
      newLogLink &&
      newLogLink.getAttribute('href')
    ) {
      return newLogLink.getAttribute('href');
    }

    // Fallback if PowerSchool changes the element ID.
    const fallback = [
      ...document.querySelectorAll('a[href]')
    ].find(a => {
      const text = normalize(a.textContent);
      const href = a.getAttribute('href') || '';

      return (
        text === 'New' &&
        href.includes('/teachers/log.html') &&
        href.includes('studentfrn=')
      );
    });

    return fallback?.getAttribute('href') || null;
  }

  // ============================================================
  // FILL ECC OR STUDENT CONNECTION CALL LOG
  // ============================================================

  async function getSccSelections(logType, manualOnly = false, label = 'SCC') {
    if (!manualOnly) {
      // Compatibility for older Apps Script handoffs without Settings values.
      const saved = await chrome.storage.local.get({
        [SCC_TYPE_KEY]: '',
        [SCC_SUBTYPE_KEY]: ''
      });
      if (saved[SCC_TYPE_KEY] && saved[SCC_SUBTYPE_KEY]) {
        return {
          typeValue: saved[SCC_TYPE_KEY],
          subtypeValue: saved[SCC_SUBTYPE_KEY],
          manual: false
        };
      }
    }

    // The first time, the teacher chooses this school's SCC options in
    // PowerSchool. Do not guess values from ECC or from another school.
    setECCButton(label + ': choose Type & Subtype, then click here', 'setup');
    return new Promise(resolve => {
      getECCButton().onclick = () => {
        const subtype = document.querySelector('select[name="subtype"]');
        const typeOption = logType.selectedOptions[0];
        const subtypeOption = subtype?.selectedOptions[0];
        if (!logType.value || !subtype?.value ||
            typeOption?.disabled || subtypeOption?.disabled) {
          showPersistentError(label + ' selections needed',
            'Choose the ' + (label === 'SCC' ? 'Student Connection Call' : label) +
            ' Log Type and Subtype in PowerSchool, then click the blue ' + label + ' button.');
          return;
        }
        getECCButton().onclick = null;
        resolve({
          typeValue: logType.value,
          subtypeValue: subtype.value,
          manual: true
        });
      };
    });
  }

  function selectExtraDropdowns(logType, extraDropdowns) {
    const scope = logType.closest?.('form') || document;
    for (const entry of extraDropdowns) {
      const name = String(entry?.name || '');
      const value = String(entry?.value || '');
      if (!/^[A-Za-z0-9_:-]{1,80}$/.test(name) || !value ||
          /student|pupil|person|parent|guardian|contact|teacher|staff|school|section|course|email|phone|address|frn|date|month|day|year|calendar|time/i.test(name)) {
        throw new Error('An additional dropdown in Settings has an unsupported field name.');
      }
      const target = [...scope.querySelectorAll('select')].find(select =>
        (select.name === name || select.id === name) &&
        select !== logType && select.name !== 'subtype'
      );
      if (!target || ![...target.options].some(option => option.value === value)) {
        throw new Error('PowerSchool dropdown ' + name + ' or its configured choice is unavailable.');
      }
      target.value = value;
      fireEvents(target);
      if (target.value !== value) throw new Error('PowerSchool did not accept dropdown ' + name + '.');
    }
  }

  function comparableDate(value) {
    const text = String(value || '').trim();
    let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (match) {
      return `${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
    }
    match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
  }

  function setConfiguredLogDate(logType, fieldName, requestedDate) {
    const name = String(fieldName || '').trim();
    const expected = comparableDate(requestedDate);
    if (!/^[A-Za-z0-9_:-]{1,80}$/.test(name) || !expected) {
      throw new Error('The configured PowerSchool log-date field or requested date is invalid.');
    }

    const scope = logType.closest?.('form') || document;
    const matches = [...scope.querySelectorAll('input, select')].filter(control =>
      control.id === name || control.name === name
    );
    if (matches.length !== 1) {
      throw new Error('PowerSchool log-date field ' + name +
        (matches.length ? ' is ambiguous.' : ' is unavailable.'));
    }

    const control = matches[0];
    const value = String(control.type || '').toLowerCase() === 'date'
      ? expected : String(requestedDate).trim();
    control.value = value;
    fireEvents(control);
    if (comparableDate(control.value) !== expected) {
      throw new Error('PowerSchool did not accept the requested log date.');
    }
  }

  function labelForControl(control, scope) {
    if (control.labels?.length) return normalize(control.labels[0].textContent);
    if (control.id) {
      const label = [...scope.querySelectorAll('label')].find(item =>
        item.htmlFor === control.id || item.getAttribute?.('for') === control.id
      );
      if (label) return normalize(label.textContent);
    }
    return normalize(control.getAttribute?.('aria-label'));
  }

  function tagLabelMatches(visibleText, configuredLabel) {
    const visible = normalize(visibleText);
    const configured = normalize(configuredLabel);
    if (visible === configured) return true;

    const attempt = /^Attempt\s+([1-6])$/i.exec(configured);
    if (!attempt) return false;
    const visibleAttempt = /^Attempt\s+([1-6])(?:\s*\([^)]+\))?$/i.exec(visible);
    return !!visibleAttempt && visibleAttempt[1] === attempt[1];
  }

  async function selectConfiguredTag(logType, configuredLabel, verifyOnly = false) {
    const label = normalize(configuredLabel);
    if (!label) return;
    const scope = logType.closest?.('form') || document;
    const matches = [];

    for (const select of scope.querySelectorAll('select')) {
      for (const option of select.options || []) {
        if (tagLabelMatches(option.textContent, label)) {
          matches.push({
            choose() { select.value = option.value; fireEvents(select); },
            selected() { return select.value === option.value; }
          });
        }
      }
    }

    for (const control of scope.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
      if (tagLabelMatches(labelForControl(control, scope), label)) {
        matches.push({
          choose() { if (!control.checked) control.click(); },
          selected() { return !!control.checked; }
        });
      }
    }

    for (const option of scope.querySelectorAll('[role="option"], [role="menuitemcheckbox"]')) {
      if (tagLabelMatches(option.textContent, label)) {
        matches.push({
          choose() { option.click(); },
          selected() {
            const state = option.getAttribute?.('aria-selected') ??
              option.getAttribute?.('aria-checked');
            return state == null || state === 'true';
          }
        });
      }
    }

    if (matches.length !== 1) {
      throw new Error('PowerSchool tag "' + label + '" ' +
        (matches.length ? 'is ambiguous.' : 'is unavailable.'));
    }
    if (!verifyOnly) matches[0].choose();
    await wait(100);
    if (!matches[0].selected()) {
      throw new Error('PowerSchool did not accept tag "' + label + '".');
    }
  }

  async function fillECCLog(state) {
    const kind = state.kind === 'SCC' || state.kind === 'PARENT' ? state.kind : 'ECC';
    const label = getWorkflowLabel(kind, state.outcome);
    setECCButton(
      `Preparing ${label} log · ${state.studentNumber}`
    );

    const logType = await waitFor(
      () => document.getElementById('logtype')
    );

    const settings = state.settings;
    const configured = settings?.typeValue && settings?.subtypeValue;
    let selections;
    if (configured) {
      selections = { typeValue: settings.typeValue, subtypeValue: settings.subtypeValue, manual: false };
    } else if (kind === 'SCC') {
      selections = await getSccSelections(logType, !!settings);
    } else if (kind === 'PARENT') {
      // No built-in Parent Contact values: blank Settings means choose manually
      // on this log. These choices are not remembered.
      selections = await getSccSelections(logType, true, label);
    } else if (settings) {
      throw new Error('Set both ECC Log Type and Subtype values in Instructions and Settings.');
    } else {
      selections = { typeValue: ECC_LOG_TYPE_VALUE, subtypeValue: ECC_SUBTYPE_VALUE, manual: false };
    }

    if (!selections.manual) {
      if (![...logType.options].some(option => option.value === selections.typeValue)) {
        throw new Error(label + ' Log Type is unavailable. ' +
          (settings ? 'Update the value in Instructions and Settings.' :
            kind === 'SCC' ? 'Clear saved SCC selections in Extension options and choose again.' : 'Nothing was overwritten.'));
      }
      logType.value = selections.typeValue;
      fireEvents(logType);
      // PowerSchool may rebuild/update dependent fields.
      await wait(500);
    }

    const subtype = await waitFor(
      () => document.querySelector('select[name="subtype"]')
    );
    if (![...subtype.options].some(option => option.value === selections.subtypeValue)) {
      throw new Error(label + ' Log Subtype is unavailable. ' +
        (settings ? 'Update the value in Instructions and Settings.' :
          kind === 'SCC' ? 'Clear saved SCC selections in Extension options and choose again.' : 'Nothing was overwritten.'));
    }
    subtype.value = selections.subtypeValue;
    fireEvents(subtype);

    if (settings?.extraDropdowns?.length) {
      await wait(300);
      selectExtraDropdowns(logType, settings.extraDropdowns);
    }

    const dateFields = settings?.dateFields?.length
      ? settings.dateFields
      : settings?.dateField ? [settings.dateField] : [];
    if (dateFields.length && !state.date) {
      throw new Error('The handoff did not include a date for the configured PowerSchool date fields.');
    }
    for (const dateField of [...new Set(dateFields)]) {
      setConfiguredLogDate(logType, dateField, state.date);
    }

    const mappedTag = state.attemptNumber
      ? String(settings?.tagMap?.[String(state.attemptNumber)] || '').trim()
      : '';
    if (state.outcome === 'SCC Attempt' && settings?.tagMap &&
        Object.keys(settings.tagMap).length && !mappedTag) {
      throw new Error('No PowerSchool tag is configured for Attempt ' + state.attemptNumber + '.');
    }
    const tagLabel = mappedTag || settings?.tagLabel || '';
    if (tagLabel) {
      await selectConfiguredTag(logType, tagLabel);
    }

    if (logType.value !== selections.typeValue || subtype.value !== selections.subtypeValue) {
      throw new Error('PowerSchool did not accept the expected ' + label + ' Log Type/Subtype.');
    }

    // Give the subtype's Log Entry Text template time to populate.
    const noteBox = await waitFor(
      () => document.querySelector(ECC_NOTE_SELECTOR)
    );

    let templatedNoteBox = noteBox;

    if (kind === 'ECC') {
      try {
        templatedNoteBox = await waitFor(
          () => {
            const box = document.querySelector(ECC_NOTE_SELECTOR);

            return (
              box && /\bNote\b/.test(String(box.value || ''))
                ? box
                : null
            );
          },
          5000,
          100
        );
      } catch (_) {
        templatedNoteBox = noteBox;
      }
    } else {
      await wait(500);
      templatedNoteBox = document.querySelector(ECC_NOTE_SELECTOR) || noteBox;
    }

    const originalLogText = String(
      templatedNoteBox.value || ''
    );

    // ECC requires its known Note placeholder. SCC and Parent Contact preserve
    // any other PowerSchool template text and append the note for review.
    if (kind === 'ECC' && !/\bNote\b/.test(originalLogText)) {
      throw new Error(
        'The Log Entry Text did not contain the expected "Note" placeholder. ' +
        'Nothing was overwritten.'
      );
    }

    templatedNoteBox.value = /\bNote\b/.test(originalLogText)
      ? originalLogText.replace(/\bNote\b/, () => state.note)
      : (originalLogText.trim()
        ? originalLogText.trimEnd() + '\n\n' + state.note
        : state.note);

    fireEvents(templatedNoteBox);

    // A subtype change may rebuild the controls or reset the note field.
    await wait(200);
    if (logType.value !== selections.typeValue ||
        document.querySelector('select[name="subtype"]')?.value !== selections.subtypeValue ||
        !String(document.querySelector(ECC_NOTE_SELECTOR)?.value || '').includes(state.note)) {
      throw new Error('PowerSchool changed the ' + label + ' log after it was prepared. Review the form manually.');
    }

    if (kind === 'SCC' && selections.manual) {
      await chrome.storage.local.set({
        [SCC_TYPE_KEY]: selections.typeValue,
        [SCC_SUBTYPE_KEY]: selections.subtypeValue,
        [SCC_TYPE_LABEL_KEY]: logType.selectedOptions[0]?.textContent?.trim() || '',
        [SCC_SUBTYPE_LABEL_KEY]: subtype.selectedOptions[0]?.textContent?.trim() || ''
      });
    }

    const selectedLogType =
      logType.selectedOptions[0]?.textContent?.trim() || '';

    const selectedSubtype =
      subtype.selectedOptions[0]?.textContent?.trim() || '';

    console.log('[PowerSchool ' + label + '] Prepared:', {
      date: state.date,
      logType: selectedLogType,
      subtype: selectedSubtype
    });

    if (selections.manual) {
      showSettingsPanel(kind === 'SCC' ? 'SCC Success / SCC Attempt' : state.outcome || label, {
        typeValue: selections.typeValue, subtypeValue: selections.subtypeValue,
        typeText: selectedLogType, subtypeText: selectedSubtype
      });
    }

    if (state.batch) {
      await submitBatchLog(state, templatedNoteBox, selections, dateFields, tagLabel);
      return;
    }

    // Clear individual student/note payload before teacher review.
    clearECCState();

    templatedNoteBox.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });

    templatedNoteBox.focus();

    setECCButton(
      label + ' ready — review & Submit',
      'ready'
    );

    // Individual handoffs never click Submit.
  }

  // ============================================================
  // MAIN ECC WORKFLOW
  // ============================================================

  function pauseForPowerSchoolSignIn(kind) {
    setECCButton(
      kind + ' saved — sign in; this tab will continue automatically',
      'setup'
    );

    const button = getECCButton();
    if (button) button.onclick = () => continueECCWorkflow();
    if (signInObserver) return;

    signInObserver = new MutationObserver(() => {
      if (!getSchoolPicker()) return;
      signInObserver.disconnect();
      signInObserver = null;
      // Let the current DOM mutation finish before resuming the workflow.
      setTimeout(() => continueECCWorkflow(), 0);
    });
    signInObserver.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    // Cover the narrow race where the authenticated shell appeared between
    // the initial check and observer installation.
    if (getSchoolPicker()) {
      signInObserver.disconnect();
      signInObserver = null;
      setTimeout(() => continueECCWorkflow(), 0);
    }
  }

  async function continueECCWorkflow() {
    if (eccWorkflowRunning) return;
    eccWorkflowRunning = true;

    try {
    const state = loadECCState();

    if (!state) {
      return;
    }
    if (state.batch) {
      if (state.phase === 'failed') return;
      try {
        if (state.phase === 'submitting' || state.phase === 'verifying') {
          await verifySavedBatchLog(state);
          return;
        }
        await batchMessage(state, 'PS_BATCH_GUARD');
      } catch (error) {
        failECC(error?.message || String(error));
        return;
      }
    }

    const kind = ['DEMOGRAPHICS', 'SCC', 'PARENT'].includes(state.kind)
      ? state.kind : 'ECC';
    const workflowLabel = getWorkflowLabel(kind, state.outcome);
    const path = location.pathname.toLowerCase();
    const isWorkflowPage =
      path.endsWith('/teachers/log.html') ||
      path.includes('/teachers/studentpages/') ||
      path.endsWith('/teachers/studentsearchresults.html');

    // A handoff can arrive at the PowerSchool sign-in screen. Do not count
    // sign-in redirects as workflow steps or clear the payload after the old
    // 10-second page timeout. Wait for the authenticated teacher shell, while
    // sessionStorage carries the handoff through same-tab navigation.
    if (!isWorkflowPage && !getSchoolPicker()) {
      pauseForPowerSchoolSignIn(workflowLabel);
      return;
    }

    // Authentication is complete. Same-origin PowerSchool navigation keeps
    // sessionStorage, so the cross-tab SSO backup is no longer needed.
    if (!state.batch) await chrome.storage.local.remove(PENDING_HANDOFF_STORAGE_KEY).catch(() => {});

    state.stepCount = Number(state.stepCount || 0) + 1;
    saveECCState(state);

    if (state.stepCount > ECC_MAX_STEPS) {
      failECC('Too many navigation steps occurred.');
      return;
    }

    try {
      console.log('[PowerSchool ECC] Continuing workflow:', {
        path: location.pathname,
        step: state.stepCount
      });

      // The final Demographics navigation is allowed once per handoff. This
      // marker survives document loads, including redirects back to Home or
      // Contacts. Never restart the search or reassign the destination here.
      if (kind === 'DEMOGRAPHICS' && state.demographicsNavigationUrl) {
        const target = new URL(state.demographicsNavigationUrl);
        const current = new URL(location.href);
        const sameStudent = !target.searchParams.has('frn') ||
          target.searchParams.get('frn') === current.searchParams.get('frn');
        if (sameStudent && (isSamePowerSchoolScreen(target.href) ||
            getDemographicsScreen()?.isCurrent)) {
          finishDemographics();
        } else {
          throw new Error('PowerSchool did not stay on the requested Demographics screen. ' +
            'Automatic navigation has stopped to prevent a reload loop. ' +
            'Choose Demographics manually, or start a new Teacher Tools dialog to try again.');
        }
        return;
      }

      // --------------------------------------------------------
      // 1. CREATE NEW LOG FORM
      // --------------------------------------------------------
      if (path.endsWith('/teachers/log.html')) {
        if (kind === 'DEMOGRAPHICS') {
          throw new Error('PowerSchool opened a log form instead of student Demographics.');
        }
        if (state.batch) {
          const form = document.querySelector(ECC_NOTE_SELECTOR)?.closest('form');
          if (!form) throw new Error('The new log form is unavailable.');
          assertBatchStudent(state, form);
          const recordId = new URL(location.href).searchParams.get('frn') || '';
          if (/^008\d+$/.test(recordId) && Number(recordId.slice(3)) > 0) {
            throw new Error('PowerSchool opened an existing log instead of a new log. Nothing was changed.');
          }
          if (!Array.isArray(state.priorLogIds)) throw new Error('The original log list was not recorded.');
        }
        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · preparing log`
        );

        await fillECCLog(state);
        return;
      }

      // --------------------------------------------------------
      // 2. LOG ENTRIES SUMMARY -> NEW
      // --------------------------------------------------------
      if (
        kind !== 'DEMOGRAPHICS' &&
        path.includes(
          '/teachers/studentpages/stride_log_summary.html'
        )
      ) {
        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · finding New`
        );

        const newLogUrl = await waitFor(
          () => getNewLogUrl(),
          10000,
          100
        );

        if (state.batch) {
          assertBatchStudent(state);
          const target = new URL(newLogUrl, location.href);
          if (target.origin !== location.origin || target.searchParams.get('studentfrn') !== state.studentFrn) {
            throw new Error('The new log link belongs to a different student.');
          }
          state.priorLogIds = savedLogLinks().map(record => record.id);
          saveECCState(state);
        }

        console.log(
          '[PowerSchool ECC] New Log URL:',
          newLogUrl
        );

        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · opening New Log`
        );

        location.assign(newLogUrl);
        return;
      }

      // --------------------------------------------------------
      // 3. ANY STUDENT SCREEN FALLBACK
      // Contacts, Demographics, etc.
      // --------------------------------------------------------
      if (path.includes('/teachers/studentpages/')) {
        if (kind === 'DEMOGRAPHICS') {
          setECCButton(
            `Demographics · ${state.studentNumber} · opening screen`
          );

          const demographics = await waitFor(
            () => getDemographicsScreen(),
            10000,
            100
          );
          if (demographics.isCurrent) {
            finishDemographics();
            return;
          }
          if (!demographics.url) {
            throw new Error('PowerSchool did not provide a Demographics screen URL.');
          }

          const target = new URL(demographics.url, location.href);
          if (target.origin !== location.origin ||
              !target.pathname.toLowerCase().startsWith('/teachers/studentpages/')) {
            throw new Error('PowerSchool did not provide a valid student Demographics screen URL.');
          }
          state.demographicsNavigationUrl = target.href;
          saveECCState(state); // Persist the attempt before the document unloads.
          location.assign(demographics.url);
          return;
        }

        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · finding Log Entries`
        );

        const logEntriesUrl = await waitFor(
          () => getLogEntriesUrl(),
          10000,
          100
        );

        console.log(
          '[PowerSchool ECC] Log Entries URL:',
          logEntriesUrl
        );

        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · opening Log Entries`
        );

        location.assign(logEntriesUrl);
        return;
      }

      // --------------------------------------------------------
      // 4. STUDENT SEARCH RESULTS
      // Open PowerSchool's own student-information link first instead of
      // assuming a constructed summary URL establishes the submission context.
      // --------------------------------------------------------
      if (
        path.endsWith('/teachers/studentsearchresults.html')
      ) {
        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · finding student`
        );

        const row = await waitFor(
          () => findStudentRow(state.studentNumber),
          10000,
          100,
          true
        );

        const studentLink = findStudentInfoLink(row);

        if (!studentLink) {
          throw new Error(
            'The correct student was found, but PowerSchool did not expose a student-information link.'
          );
        }

        if (state.batch) {
          const target = new URL(studentLink.href, location.href);
          if (target.origin !== location.origin || !target.pathname.toLowerCase().startsWith('/teachers/studentpages/') ||
              !/^001\d+$/.test(target.searchParams.get('frn') || '')) {
            throw new Error('PowerSchool did not provide a verifiable student-information link.');
          }
          state.studentFrn = target.searchParams.get('frn');
          saveECCState(state);
        }

        // Force same-tab navigation so workflow state survives. The next
        // student page supplies its own Log Entries or Demographics link.
        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · opening student`
        );

        location.assign(studentLink.href);
        return;
      }

      // --------------------------------------------------------
      // 5. BEFORE SEARCHING: ENSURE SONOMA
      // --------------------------------------------------------
      setECCButton(
          `${workflowLabel} · ${state.studentNumber} · checking Sonoma`
      );

      await waitFor(
        () => getSchoolPicker(),
        10000,
        100
      );

      if (!currentSchoolIsSonoma()) {
        setECCButton(
          `${workflowLabel} · ${state.studentNumber} · switching to Sonoma`
        );

        await switchToSonoma();
        return; // PowerSchool reloads.
      }

      // --------------------------------------------------------
      // 6. SEARCH BY STUDENT NUMBER
      // --------------------------------------------------------
      setECCButton(
          `${workflowLabel} · ${state.studentNumber} · searching student`
      );

      submitStudentNumberSearch(state.studentNumber);

    } catch (error) {
      failECC(
        error?.message || String(error)
      );
    }
    } finally {
      eccWorkflowRunning = false;
    }
  }

  // ============================================================
  // STARTUP
  // ============================================================

  const isTeacherPage = location.pathname.toLowerCase()
    .startsWith('/teachers/');

  if (isTeacherPage) {
    createOR010Button();
    restorePersistentError();

    if (
      sessionStorage.getItem(OR010_PENDING_KEY) === 'yes'
    ) {
      continueOR010Workflow();
    }
  }

  async function startPowerSchoolHandoff_() {
    if (location.hash.startsWith('#eccbatch=')) { await importBatchFromHash(); return; }
    const imported = importPowerSchoolPayloadFromHash();
    if (imported && !imported.batch) await persistPendingHandoff_(imported);

    // Some SSO flows finish in a different tab or browser document, which
    // loses sessionStorage. Restore the most recent short-lived handoff from
    // extension storage and remove that backup as soon as it is claimed.
    const pending = loadECCState() || await restorePendingHandoff_();

    if (!isTeacherPage) {
      if (pending) {
        const kind = getWorkflowLabel(pending.kind || 'ECC', pending.outcome);
        setECCButton(
          kind + ' handoff saved — sign in to continue'
        );
      }
      return;
    }

    if (pending) continueECCWorkflow();
  }

  startPowerSchoolHandoff_().catch(error => {
    showPersistentError(
      'PowerSchool handoff could not start',
      (error?.message || 'Could not read the handoff.') + '\nReload this PowerSchool tab and try the Teacher Tools action again.'
    );
  });
})();

