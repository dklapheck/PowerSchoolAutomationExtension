# Changelog

Repository history and prior documentation are the source for the entries below.

## 3.8.1 — 2026-12-04

- After submitting a batch log, stay on the student's log summary page. Confirm the matching student and newly created row containing the prepared note, then start the next entry without reopening the saved edit form.
- Keep the summary tabs open and retain one-use submission claims, pause/resume/stop, and failure handling. Field choices remain checked before submission; saved edit forms are no longer reopened for readback.
- Add regression checks that completion and refresh never navigate back to an edit form, and that summary/student/note mismatches stop the batch.

## 3.8.0 — 2026-12-04

- Add an explicit **Submit all & keep tabs open** batch handoff from the roster archive dialog. A session-backed coordinator opens one log at a time, clicks Submit once, and starts the next only after reopening and verifying the newly saved record. Saved edit tabs remain open.
- Verify the student context, note, Type/Subtype, configured dates, extra dropdowns, and tag. Stop on failed or ambiguous confirmation without automatically retrying a submission.
- Add a progress page with saved/unconfirmed/pending states, pause after the current entry, resume, and stop. Preserve open tabs and prevent duplicate claims or repeated launchers from replaying entries during the browser session.
- Retain manual submission for individual ECC, SCC, and Parent Contact links. Keep the existing site scope and `storage` permission; do not add Sheets injection or the broad `tabs` permission.
- Requires the matching `EccBulkDialog.html` from 12_Roster. Source archives and PowerSchool saved-log verification remain separate operations.

## 3.7.1 — 2026-11-20

- After Log Type and Subtype are chosen by hand (blank Settings), show a panel with the chosen values and Copy buttons, to paste into that workflow's PowerSchoolSettings row on Info. **Copy both** puts a tab between them so one paste fills two side-by-side cells. The panel holds no student data.
- A Parent Contact handoff that names another workflow (the roster's **5+ Attempts** log) shows that name on the status button and in messages.

## 3.7.0 — 2026-11-19

- Combine the dialog-handoff 3.6.2 architecture and login/Demographics fixes with the parent-contact update on main.
- Retain explicit roster dialog links, PowerSchool-only content-script access, and removal of the Sheets watcher, background launcher, and temporary settings-capture tool.
- Add Parent Contact handoffs with workflow-specific settings or manual choices, three configured dates, preserved templates, and no automated submission.
- Recover Parent Contact handoffs after SSO loses the original tab's session storage.
- Retain exact Student Number matching and navigation through the student's information page before Log Entries.
- Insert note text literally, including dollar-sign replacement tokens, while excluding student numbers and note text from routine preparation console entries.

## 3.6.2 — 2026-09-22

- Recognize custom Demographics destinations using the actual screen link, with relative-URL resolution and normalized query ordering. Do not trust a stale dropdown selection.
- Recognize the standard Demographics page even when its screen picker is absent.
- Persist the final Demographics navigation attempt before leaving the document. After arrival, complete the handoff or stop with an explanation; never repeat that navigation or restart the search after an unexpected redirect.
- Wait for the sign-in recovery backup to be cleared before authenticated navigation.
- Added regression tests for custom URLs, stale selections, missing pickers, multi-document arrival, redirects to Contacts/Home/a different student, and refresh after completion or failure.

## 3.6.1 — 2026-09-22

- Restored pending handoffs after SSO when the authenticated page loses the original tab's session storage.
- Prevented Demographics from repeatedly navigating to the page that is already open when PowerSchool's screen picker reports stale selection state.

## 3.6.0 — 2026-09-22

- Replaced Google Sheets toast/DOM handoff detection with an explicit Apps Script dialog link.
- Removed Google Sheets content-script access, frame/polling logic, background tab launching, approved-sheet storage, and their obsolete tests.
- Removed the temporary PowerSchool settings-capture tool and its stored-capture UI.
- Retained PowerSchool hash processing, authentication resume, Demographics navigation, SCC/ECC preparation, configured dates and tags, note preservation, and manual submission.

## 3.5.2 — 2026-09-21

- Improved detection of missed Google Sheets handoff toasts and intentional retry handling.
- Added live-region fallback and short cross-frame duplicate-guard tests.

## 3.5.1 — 2026-09-21

- Prevented handoff replay after a Sheets reload.
- Deduplicated reports from multiple Google Sheets frames.

## 3.5.0 — 2026-09-21

- Applied configured Date & Time, Incident Date, and Action Date fields.
- Added SCC Attempt-number tag selection and tests.

## 3.4.2 — 2026-09-21

- Matched canonical Attempt labels to PowerSchool labels containing parenthetical codes.
- Added capture support and tests for coded Attempt options.

## 3.4.1 — 2026-09-21

- Added value-free date-field and Attempt-tag diagnostics to the temporary capture tool.

## 3.4.0 — 2026-09-21

- Read Type, Subtype, optional dropdown, date, and tag settings from roster handoffs.
- Added support for Sheets editor frames, including inherited `about:blank` frames.

## 3.3.6 — 2026-09-21

- Added explicit support and tests for Chrome `about:blank` Sheets handoff frames.

## 3.3.5 — 2026-09-21

- Persisted handoff deduplication across background-worker restarts.

## 3.3.4 — 2026-09-20

- Extended cross-frame deduplication for the lifetime of a visible handoff toast.

## 3.3.3 — 2026-09-20

- Added multi-frame and toast-region handoff detection with polling fallback tests.

## 3.3.2 — 2026-09-20

- Removed reliance on Google Sheets page DOM globals in the watcher.

## 3.3.1 — 2026-09-20

- Added the 6Roster workbook to the extension's then-current default approved sheets.

## 3.2.3 — 2026-09-19

- Preserved pending handoffs through PowerSchool sign-in and resumed them after authentication.
- Added Demographics navigation from Call Entry.

## 3.1.1 — 2026-09-18

- Improved ECC handoff status reporting and split-toast detection.

