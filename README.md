# PowerSchool Helper

PowerSchool Helper prepares Demographics, Student Connection Call (SCC), Engagement Check Call (ECC), and Parent Contact workflows inside PowerSchool. It also adds the OR010 shortcut to PowerSchool teacher pages. Individual handoffs leave **Submit** to you. An explicitly started **Archive and Log All ECC** batch submits entries in sequence and keeps each student's log summary open.

Google Sheets is not in the extension manifest. The roster's Apps Script displays an explicit dialog, and the teacher clicks **Open PowerSchool** to open one tab containing a short-lived handoff in the URL hash.

## Installation and updating

1. Download or clone version **3.8.1** from **main**.
2. Open `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select this repository folder.

To update an existing unpacked installation, replace its files with the new repository version, return to the extensions page, and click **Reload**. Confirm the extension shows **3.8.1**. Include `background.js`, `batch.html`, and `batch.js` when updating. Close any looping PowerSchool tabs and start a fresh handoff from a newly generated roster dialog. If multiple copies of PowerSchool Helper are installed, disable the older copies. Updating GitHub alone does not update an installed unpacked extension.

## Archive and submit all ECC entries

This feature also needs the matching `EccBulkDialog.html` from
[12_Roster](https://github.com/dklapheck/12_Roster). Sync that file and
`EccBulk.gs` to the roster's live Apps Script project. The server still archives
only the checked entries, keeps the original notes, and returns individual links.

1. In the roster, choose **Update > Archive and Log All ECC**. Review the checked students, entries, notes, and dates, then click **Archive and Show Links**.
2. Click **Submit all & keep tabs open**. This single click opens the batch progress page and starts the extension. Refreshing the Sheet or opening the archive review does not submit anything.
3. The extension opens one entry, finds the exact student, fills the configured fields, and clicks the form's **Submit** once. If Type/Subtype choices need manual setup, it waits for your choices on that entry.
4. After Submit returns to the student's log summary, it confirms the matching student and a newly created log row containing the prepared note, then starts the next entry. It stays on the summary page and never reopens the saved edit form. Multiple entries for one student remain separate logs and summary tabs. Field choices are checked while preparing the form; this version does not read them back from a saved edit form.
5. Review the saved logs from their summaries. If you want to edit one, open its log link manually and **Submit** your changes. Use **Pause after current entry** before editing other PowerSchool tabs; **Resume** continues with the next unstarted entry. **Stop batch** keeps the open tabs and starts no more entries.

The progress page distinguishes **pending**, **preparing**, **submission
unconfirmed**, **saved**, and **needs attention**. A click is not counted as a
saved log. A missing control, rejected field, ambiguous saved record, student
mismatch, or closed active tab stops the batch. The extension never retries an
uncertain submission automatically. Check the affected tab and use the original
individual links for remaining entries when appropriate; opening a new archive
review can intentionally create duplicate logs for unchanged notes.

Batch state survives service-worker suspension. Inactive batches expire after
30 minutes without a transition. Restarting the browser or reloading the
extension clears the coordinator instead of resuming submissions. Reopening the
same batch launcher in the current browser session cannot submit that batch
again. After a restart, check the saved tabs before deliberately starting another
batch. The batch does not write PowerSchool confirmation back to the roster.

## Demographics workflow

1. In the current roster, select the student's row on Master and choose **Update > Open Student Demographics**. Older rosters may call this **Teacher Tools > Open Demographics**.
2. On a Call form, Apps Script uses the student selected in the form. On Master, it uses the selected student's row.
3. In the dialog, click **Open PowerSchool**.
4. The extension switches to the required school when necessary, searches for the student, and opens Demographics.

Demographics does not create or edit a PowerSchool log.

Version 3.6.2 uses the actual Demographics destination URL, including custom page names, rather than the picker selection. It allows the final Demographics navigation only once per handoff. If PowerSchool redirects somewhere unexpected, the extension clears the pending handoff and displays an error instead of navigating again. You can choose Demographics manually or start a new dialog to retry.

## SCC, ECC, and Parent Contact workflow

1. Choose the appropriate logging action in the roster's **Update** menu. Older rosters may call this **Teacher Tools**.
2. Click **Open PowerSchool** in the Apps Script dialog.
3. If PowerSchool requires authentication, sign in. The pending handoff resumes after the authenticated teacher page loads, including SSO flows that finish in a different browser document or tab.
4. The extension finds the student, opens a new log, applies the supplied Type and Subtype, fills the three configured date fields, selects the applicable Attempt tag, and inserts the note while preserving PowerSchool's template text.
5. Review every field and click **Submit** manually.

The three supported date fields are **Date & Time**, **Incident Date**, and **Action Date**. Only the date portion is supplied. The extension does not fill the time portion or **Action Taken End Date**.

Search results must match the complete Student Number. The extension rejects ambiguous matches and opens the student's information page before navigating to Log Entries. For individual handoffs, finish one log before opening another. The batch coordinator processes one active entry at a time while keeping completed log summary tabs open.

If the supplied Type, Subtype, date field, extra dropdown, or tag is missing, ambiguous, or rejected by PowerSchool, the extension stops, preserves the pending work when appropriate, and displays an error before clicking Submit. A batch that cannot verify a submission also stops and reports that uncertainty.

## PowerSchool Settings table

Each Apps Script handoff reads one workflow row from **PowerSchoolSettings** on the current roster's **Info** tab. Older rosters may call this **Instructions and Settings**:

| Workflow | Type/Subtype | Dates | Attempt tag |
|---|---|---|---|
| SCC Success | SCC success settings | Date & Time, Incident Date, Action Date | None unless configured |
| SCC Attempt | SCC attempt settings | Date & Time, Incident Date, Action Date | Matching Attempt number |
| ECC Conversation | ECC conversation settings | Date & Time, Incident Date, Action Date | None unless configured |
| ECC Attempt | ECC attempt settings | Date & Time, Incident Date, Action Date | Configured tag, if any |
| Parent Contact | Parent contact settings, or manual choices for each log | Date & Time, Incident Date, Action Date | None unless configured |

The handoff may also include a small list of configured dropdown name/value pairs. Current settings take effect on the next dialog; reinstalling the extension is not required. Older handoffs without Type/Subtype settings may use SCC fallback selections remembered in extension storage. Those fallback values can be cleared from **Extension details > Extension options**.

## Parent Contact notes

On Master, enter the note in **Parent Communication** and its date in **Contact Date**. Select the student's row and choose **Update > ECC & Demographics > Log selected student's parent contact**, then click **Open PowerSchool** in the dialog. **Archive and Log All ECC** also offers parent-contact entries with their own links.

Add a **Parent Contact** workflow row to PowerSchoolSettings on Info, directly below the last workflow with no blank row between. Copy the configured date controls and desired Opening Log Text. Enter exact known Log Type and Subtype values, or leave both blank and choose them on each PowerSchool log. Manual Parent Contact choices do not use or overwrite remembered SCC choices.

If the PowerSchool template contains `Note`, the supplied note replaces that placeholder literally, including dollar-sign sequences such as `$&`. Otherwise, the note is appended below the template. The teacher reviews and submits the prepared form.

## Copying manual Type/Subtype choices into Settings

When a workflow row on Info has blank **Log Type value** and **Subtype value**, the extension asks you to choose them in PowerSchool. After you click the blue button, a panel at the bottom right shows the values you chose, for example:

> Settings for the "5+ Attempts" row on Info
> Log Type value: `1187` (Student Contact) · Subtype value: `GE:ECC` (ECC)

Click **Copy** next to each value and paste it into the matching cell of that row, or click **Copy both** and paste into the **Log Type value** cell when **Subtype value** is the column directly to its right. The next handoff then selects them for you. The panel contains no student data; **Dismiss** closes it.

The roster's **5+ Attempts** log uses the Parent Contact handoff, so it fills the same way, but the status button and messages say **5+ Attempts**.

The temporary settings-capture tool was removed in the dialog-handoff releases and remains removed here. Earlier installation instructions that referred to **Capture PowerSchool settings** do not apply to this version; blank Type/Subtype values support manual selection.

## Permissions and privacy

- The content script runs only on `https://californiak12.powerschool.com/teachers/*` and `https://californiak12.powerschool.com/public/*`.
- The extension has no Google Sheets content-script access and does not request the broad `tabs` permission. A background service worker creates only the requested PowerSchool batch tabs and the extension's progress page.
- The only declared permission is `storage`, used for remembered SCC fallback selections, a short-lived individual sign-in recovery backup, and batch coordination in memory-backed `chrome.storage.session`.
- A handoff URL fragment can contain a student number and, for SCC/ECC/Parent Contact, the note and settings. The extension removes the fragment from the visible URL immediately. Pending state stays in the PowerSchool tab's session storage, with an extension-storage recovery backup that is accepted for no more than 30 minutes and deleted when authentication completes, the workflow ends, or an expired backup is next checked.
- The extension does not send roster data to a separate service. Routine preparation messages exclude student numbers and note text.
- Batch notes are carried in the explicit URL-fragment handoff, removed from the visible URL, and held in the coordinator's session storage until that entry is saved, the batch stops, or the batch expires. The coordinator clears queued note payloads on stop/completion. A failed worker tab retains its pending form state for manual review until the tab closes. Batch submissions are authorized by the active tab, request ID, and a per-entry token; a generic `autoSubmit` flag cannot enable submission for individual handoffs.

## Testing

From the repository root, run:

```bash
node --test tests/*.test.cjs
```

The automated tests cover Demographics, SCC, ECC, and Parent Contact hash handling; exact Student Number selection; individual sign-in recovery; Demographics navigation; field/date/tag selection; literal note preservation; and manual submission for individual handoffs. Batch tests cover sequential tabs, one-use submission claims, suspension recovery, saved-log verification, duplicate notifications, repeated launchers, pause/resume/stop, uncertainty, closed tabs, expiration, and rejection of unrelated tabs or frames. The manifest test confirms the site scope and unchanged permission list.

These tests use a simulated DOM. They do not prove live Google Sheets behavior, popup-blocker behavior, authenticated PowerSchool end-to-end behavior, or compatibility with the current production PowerSchool DOM. They are not end-to-end tests.

## Manual smoke test

- [ ] Refreshing the Google Sheet opens zero PowerSchool tabs.
- [ ] **Open Demographics** displays one dialog.
- [ ] Clicking **Open PowerSchool** opens exactly one tab.
- [ ] Demographics stays open without repeated navigation, including when its picker shows the previous screen.
- [ ] Refreshing the completed Demographics tab does not start another search or navigation.
- [ ] An unexpected redirect after the final Demographics navigation displays a stopped message and does not retry automatically.
- [ ] Call Entry uses the student selected in the form.
- [ ] One selected Student Number cell on another tab works.
- [ ] SCC Success fills Date & Time, Incident Date, and Action Date and uses the correct settings.
- [ ] SCC Attempt selects the correct Attempt tag.
- [ ] Parent Contact fills its own settings and all three dates; blank Type/Subtype settings request manual choices without reusing SCC choices.
- [ ] A signed-out handoff resumes after authentication in the same tab.
- [ ] Individual Demographics, SCC, ECC, and Parent Contact handoffs never click **Submit**.
- [ ] A newly archived two-entry batch opens one active log at a time, submits each once, confirms the new row and note on the matching student's summary, and leaves both summary tabs open without navigating back to either edit form.
- [ ] Pause holds the next unstarted entry; Resume starts it; Stop keeps open tabs without opening more.
- [ ] Missing fields, a failed save, ambiguous new logs, or a student mismatch stops the batch without a retry.
- [ ] Reopening the same batch launcher or refreshing a completed summary tab does not create another log or open an edit form.

## Troubleshooting

- **The dialog does not appear:** confirm that the Apps Script project is the dialog-handoff version, refresh the Sheet, and retry with a valid student or SCC/ECC selection.
- **The button does not open a tab:** allow the user-initiated PowerSchool link if the browser blocks it, then click the button again from a newly generated dialog.
- **PowerSchool opens but does not continue:** reload the unpacked extension and start a fresh handoff. The extension keeps a short-lived recovery backup for SSO redirects.
- **Demographics keeps reloading:** confirm **3.8.1** is loaded, disable any older duplicate PowerSchool Helper installations, close the looping tabs, and open a newly generated dialog. This version includes the 3.6.2 fix that stops after an unexpected final-navigation redirect; use **Copy error** if that message appears.
- **A field cannot be selected:** verify the current values in the roster's PowerSchool Settings table and compare them with the live PowerSchool form.
- **A batch says submission unconfirmed:** inspect that tab and its saved logs before submitting anything manually. The extension will not retry the click or start the next entry.
- **The batch button is missing:** sync `EccBulkDialog.html` from 12_Roster to live Apps Script, reload the Sheet, and generate a new archive review.
- **An error panel appears:** read whether the form stopped before submission or whether a submission is unconfirmed, then check the current PowerSchool tab.

See [CHANGELOG.md](CHANGELOG.md) for version history.

