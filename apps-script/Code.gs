/**
 * @OnlyCurrentDoc  (asks Google for access to this one sheet only, not all your files)
 *
 * Hey Hooman survey: receives answers from heyhooman.in and saves each one as a row
 * in this Google Sheet.
 *   - The 13-question survey (v2, from December 2026) goes to the "Responses v2" tab.
 *   - The earlier 8-question survey (v1) stays in the "Responses" tab.
 *
 * Setup steps are in the repo README. After any change to this file, publish
 * it again with Deploy > Manage deployments > Edit > Version: New version, so
 * the web address stays the same.
 */

const TAIL_HEADERS = ['Phone', 'Email', 'OK to contact', 'Seconds to complete'];

const SURVEYS = {
  'hey-hooman-chennai-v1': {
    sheet: 'Responses',
    headers: ['Submitted at', 'Source', 'Q1 What I miss most', 'Q2 Sounds like me', 'Q3 Found a stress-free place?',
      'Q3 Place they use', 'Q4 Area', 'Q5 Drive time', 'Q6 Would pay for 90 min', 'Q7 How often', ...TAIL_HEADERS],
    answers: (d, a) => [list_(a.q1), list_(a.q2), list_(a.q3), text_(d.existingPlace, 100), list_(a.q4), list_(a.q5), list_(a.q6), list_(a.q7)],
  },
  'hey-hooman-chennai-v2': {
    sheet: 'Responses v2',
    headers: ['Submitted at', 'Source', 'Q1 Sounds like me', 'Q2 Needs more of', 'Q3 What makes walks hard', 'Q4 Where we go now',
      'Q5 Area', 'Q6 Would take me', 'Q7 Just us or friends', 'Q8 Longest drive (one way)',
      'Q9 Price shown', 'Q9 Would book at that price', 'Q10 Most they’d pay', 'Q11 How often', 'Q12 Best times', ...TAIL_HEADERS],
    answers: (d, a) => [
      ...['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'].map(k => list_(a[k])),
      text_(d.priceShown, 12),   // each visitor is shown one random price in Q9
      ...['q9', 'q10', 'q11', 'q12'].map(k => list_(a[k])),
    ],
  },
};

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // Hidden field that people never see. If it is filled in, a bot sent this.
    // Reply as if it worked so the bot does not retry.
    if (data.website) return reply_({ ok: true });

    const survey = SURVEYS[data.survey];
    if (!survey) return reply_({ ok: false, error: 'unknown survey' });

    const row = [
      new Date(),
      text_(data.source, 30),
      ...survey.answers(data, data.answers || {}),
      text_(data.phone, 25),
      text_(data.email, 120),
      data.contactConsent === true ? 'Yes' : 'No',
      Number.isFinite(Number(data.elapsedSec)) ? Math.round(Number(data.elapsedSec)) : '',
    ];

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet_(survey).appendRow(row);
    } finally {
      lock.releaseLock();
    }
    return reply_({ ok: true });
  } catch (err) {
    console.error(err);
    return reply_({ ok: false, error: 'could not save' });
  }
}

// Opening the web address in a browser shows a "running" message, so you can check it is live.
// The results pages ask for the answers with a password:
//   heyhooman.in/results     -> ?view=summary2 (13-question survey)
//   heyhooman.in/results/v1  -> ?view=summary  (earlier 8-question survey)
// Phone numbers and emails are never sent back.
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.view === 'summary' || p.view === 'summary2') {
    const given = String(p.key || '').trim();
    if (!given || !resultsPasswords_().includes(given)) return reply_({ ok: false, error: 'wrong key' });
    return reply_({ ok: true, rows: p.view === 'summary2' ? summaryV2_() : summaryV1_() });
  }
  return reply_({ ok: true, message: 'Hey Hooman survey endpoint is running.' });
}

// Passwords for the results pages, kept in Project Settings > Script Properties (never in this code):
//   RESULTS_KEY   the owner's password
//   RESULTS_KEYS  everyone else's, as name=password pairs separated by commas,
//                 e.g.  vidya=hh-abc123, anushka=hh-def456
// To remove someone's access, delete their pair and save. No redeploy needed.
function resultsPasswords_() {
  const props = PropertiesService.getScriptProperties();
  const list = [String(props.getProperty('RESULTS_KEY') || '').trim()];
  String(props.getProperty('RESULTS_KEYS') || '').split(/[,\n]/).forEach(pair => {
    const pw = pair.includes('=') ? pair.slice(pair.indexOf('=') + 1) : pair;
    list.push(pw.trim());
  });
  return list.filter(Boolean);
}

function readRows_(survey) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(survey.sheet);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, survey.headers.length).getValues();
}

const iso_ = v => Object.prototype.toString.call(v) === '[object Date]' ? v.toISOString() : String(v);
const str_ = v => String(v === undefined || v === null ? '' : v);

function summaryV1_() {
  return readRows_(SURVEYS['hey-hooman-chennai-v1']).map(r => ({
    at: iso_(r[0]),
    source: str_(r[1]),
    q1: str_(r[2]), q2: str_(r[3]), q3: str_(r[4]), place: str_(r[5]),
    q4: str_(r[6]), q5: str_(r[7]), q6: str_(r[8]), q7: str_(r[9]),
    signedUp: Boolean(r[10] || r[11]) && r[12] === 'Yes',
    seconds: r[13] === '' ? null : Number(r[13]),
  }));
}

// Columns: 0 time, 1 source, 2-9 Q1-Q8, 10 price shown, 11-14 Q9-Q12, 15 phone, 16 email, 17 OK to contact, 18 seconds
function summaryV2_() {
  return readRows_(SURVEYS['hey-hooman-chennai-v2']).map(r => {
    const out = { at: iso_(r[0]), source: str_(r[1]) };
    for (let i = 1; i <= 8; i++) out['q' + i] = str_(r[i + 1]);
    out.priceShown = str_(r[10]);
    for (let i = 9; i <= 12; i++) out['q' + i] = str_(r[i + 2]);
    out.signedUp = Boolean(r[15] || r[16]) && r[17] === 'Yes';
    out.seconds = r[18] === '' ? null : Number(r[18]);
    return out;
  });
}

function sheet_(survey) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(survey.sheet);
  if (!sheet) sheet = book.insertSheet(survey.sheet);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(survey.headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, survey.headers.length).setFontWeight('bold');
  }
  return sheet;
}

// Joins a list of chosen answers into one cell, e.g. "The beach, Daycare".
function list_(value) {
  if (!Array.isArray(value)) return '';
  return safe_(value.slice(0, 12).map(v => String(v).slice(0, 100)).join(', '));
}

function text_(value, max) {
  if (value === undefined || value === null) return '';
  return safe_(String(value).trim().slice(0, max));
}

// Stops typed text being read as a formula (and keeps "+91..." phone numbers as text).
function safe_(s) {
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
