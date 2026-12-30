import { $, $$, html, icon, mount, delegate, raw } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { openModal, withLoading } from '../components/modal.js';
import { errorBox } from '../components/forms.js';
import { toast } from '../components/toast.js';
import { openChallengeForm } from './challenges.js';
import DATA from './rebirthData.js';
import { textOf } from './rebirth.js';

/* Turns parts of the plan (including the owner's edits) into a challenge or timetable slots. */
const blocks = (key) => DATA.find((s) => s.key === key).blocks;
const tableOf = (sec, test) => blocks(sec).find((b) => b.k === 'table' && b.head && test(b));
const cell = (b, r, c) => textOf(`${b.id}-r${r}c${c}`, b.rows[r][c]);
const task = (title, points = 10) => ({ title: title.slice(0, 80), points });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function challengePresets() {
  const content = tableOf('content', (b) => b.head[0] === 'Day');
  const topics = [0, 3].flatMap((c) => content.rows.map((_, r) => cell(content, r, c + 1)));
  const days = blocks('days').filter((b) => b.k === 'day');
  const first = tableOf('week1', (b) => b.head[1] === 'Kaam');
  const code = blocks('mindset').filter((b) => /^p32-/.test(b.id) && /^\d\./.test(b.t || ''));
  const habits = blocks('roadmap').find((b) => b.k === 'grid');
  const list = [
    { label: '30-day content challenge', info: 'Har din ka topic saath', preset: { name: '30-day content challenge', description: 'Rebirth 2027: roz ek content', startDate: '2027-01-01', totalDays: 30, passPercent: 100, tasks: [task('Aaj ka content publish')], dayNotes: topics } },
    { label: 'First 30 Days (Day by Day)', info: '31 din, har din ke deliverables', preset: { name: 'First 30 Days — January', description: 'Day-by-day plan', startDate: '2027-01-01', totalDays: days.length, passPercent: 70, tasks: days[0].f.map(([l]) => task(l)), dayNotes: days.map((d) => [textOf(`${d.id}-h`, d.title), ...d.f.map(([l, t], i) => `${l}: ${textOf(`${d.id}-${i}`, t)}`)].join('\n').slice(0, 2000)) } },
    { label: 'First week quick start', info: '7 din', preset: { name: 'First Week Quick Start', description: 'Pehle hafte ka maqsad: 7 din aana', startDate: '2027-01-01', totalDays: 7, passPercent: 100, tasks: [task('Aaj ka kaam complete')], dayNotes: first.rows.map((_, r) => `${cell(first, r, 0)}: ${cell(first, r, 1)}\nDone jab: ${cell(first, r, 2)}`) } },
    { label: 'Discipline Code (365 days)', info: '7 wade, har din', preset: { name: 'Shahbaz Discipline Code', description: 'Main Shahbaz hoon. Aaj main:', startDate: '2027-01-01', totalDays: 365, passPercent: 80, tasks: code.map((b) => task(textOf(b.id, b.t).replace(/^\d\.\s*/, ''))) } },
  ];
  MONTHS.forEach((m, i) => list.push({ label: `${m} habits`, info: '10 daily habits', preset: { name: `${m} 2027 habits`, description: 'Monthly habit tracker', startDate: `2027-${String(i + 1).padStart(2, '0')}-01`, totalDays: new Date(Date.UTC(2027, i + 1, 0)).getUTCDate(), passPercent: 70, tasks: habits.rows.map((r, n) => task(textOf(`${habits.id}-r${n}`, r))) } }));
  return list;
}

export function openChallengeImport() {
  const list = challengePresets();
  const m = openModal({ title: 'Import challenge', size: 'narrow', mobile: 'sheet', body: html`<p class="hint">Ek challenge chunein. Banne se pehle naam, din aur tasks edit kar sakte hain.</p><div class="rb-pick">${list.map((p, i) => html`<button type="button" data-p="${i}"><b>${p.label}</b><span>${p.info}</span></button>`)}</div>` });
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    m.close();
    openChallengeForm({ preset: list[b.dataset.p].preset, onSaved: (c) => { location.hash = `#/challenges?id=${c.id}`; } });
  });
}

/* ---- timetable ---- */
const ALL = [0, 1, 2, 3, 4, 5, 6];
const pad = (t) => t.trim().padStart(5, '0');
const hm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const slot = (startTime, endTime, title, note = '', days = ALL) => ({ startTime, endTime, title: title.slice(0, 100), note: note.slice(0, 300), days });

function daily() {
  const t = tableOf('schedule', (b) => b.head[0] === 'Time');
  const rows = t.rows.map((_, r) => [cell(t, r, 0), cell(t, r, 1), cell(t, r, 2)]).filter(([time]) => /^\d/.test(time));
  return rows.map(([time, title, min], i) => {
    const [a, b] = time.split(/[–-]/);
    return slot(pad(a), b ? pad(b) : rows[i + 1] ? pad(rows[i + 1][0].split(/[–-]/)[0]) : '23:59', title, /^\d+$/.test(min) ? `Productive: ${min} min` : '');
  });
}
/** Busy / deadline / low-energy plans only give durations, so the blocks are laid one after another from 7:00. */
function flexible(col) {
  const t = tableOf('schedule', (b) => b.head[0] === 'Block');
  let at = 7 * 60; const out = [];
  t.rows.forEach((_, r) => {
    const name = cell(t, r, 0); const val = cell(t, r, col); const min = parseInt(val, 10);
    if (name === 'Total' || !min) return;
    out.push(slot(hm(at), hm(at + min), name, val)); at += min + 10;
  });
  return out;
}
function ramadan() {
  const t = tableOf('schedule', (b) => b.head[0] === 'Waqt');
  const note = (r) => cell(t, r, 0);
  return [['05:30', '07:00', 'Web learning', 0], ['07:00', '08:15', 'AI', 0], ['11:00', '11:45', 'English', 1], ['11:45', '12:45', 'Client work', 1], ['12:45', '13:15', 'Revision', 1],
    ['15:00', '15:30', 'Outreach', 2], ['15:30', '15:50', 'Orders', 2], ['15:50', '16:00', 'Content', 2]].map(([a, b, n, r]) => slot(a, b, `Ramadan: ${n}`, note(r)))
    .concat(slot('19:30', '21:00', `Ramadan: ${cell(t, 3, 1)}`, note(3)));
}
function weekly() {
  const t = tableOf('weekly', (b) => b.head[0] === 'Din');
  return t.rows.map((_, r) => slot('06:45', '07:30', `${cell(t, r, 1)}`, `Deliverable: ${cell(t, r, 2)} · English: ${cell(t, r, 3)}`, [r]));
}
const PLANS = [
  ['Daily 8-hour schedule', daily, 'PDF ke asal waqt.'],
  ['Busy day (3.5 h)', () => flexible(1), 'PDF mein sirf minutes hain. Waqt 7:00 se suggest kiye gaye hain.'],
  ['Client deadline (8 h)', () => flexible(2), 'PDF mein sirf minutes hain. Waqt 7:00 se suggest kiye gaye hain.'],
  ['Low energy (2 h)', () => flexible(3), 'PDF mein sirf minutes hain. Waqt 7:00 se suggest kiye gaye hain.'],
  ['Ramadan', ramadan, 'Sehri, Asr aur Iftar ke andazan waqt hain. Apne shehar ke mutabiq badlein.'],
  ['Weekly focus', weekly, 'Har din ka focus. 6:45 ka waqt suggest kiya gaya hai.'],
];

export function openTimetableImport() {
  let rows = [];
  const m = openModal({ title: 'Import timetable', size: 'wide', mobile: 'sheet', body: html`<div class="stack"><div data-err></div>
      <div class="field"><label for="rb-plan">Plan</label><select class="select" id="rb-plan">${PLANS.map(([n], i) => html`<option value="${i}">${n}</option>`)}</select><p class="hint" data-note></p></div>
      <div class="rb-slots" data-rows></div>
      <label class="rb-replace"><input type="checkbox" data-replace> Purana timetable hata kar ye lagayein</label></div>`,
  footer: html`<button class="btn btn-primary" type="button" data-save>${icon('plus')} Add to timetable</button>` });
  const load = (i) => {
    rows = PLANS[i][1]();
    $('[data-note]', m.el).textContent = `${PLANS[i][2]} Neeche kuch bhi edit ya untick kar sakte hain.`;
    mount($('[data-rows]', m.el), html`${rows.map((r) => html`<div class="rb-slot"><input type="checkbox" checked aria-label="Include"><input class="input" type="time" value="${r.startTime}" aria-label="From"><input class="input" type="time" value="${r.endTime}" aria-label="To"><input class="input" value="${r.title}" maxlength="100" aria-label="Task">${r.days.length === 1 ? html`<span class="pill">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][r.days[0]]}</span>` : ''}</div>`)}`);
  };
  $('#rb-plan', m.el).addEventListener('change', (e) => load(Number(e.target.value)));
  load(0);
  $('[data-save]', m.el).addEventListener('click', async () => {
    const entries = $$('.rb-slot', m.el).map((el, i) => { const [on, a, b, t] = $$('input', el); return on.checked && { ...rows[i], startTime: a.value, endTime: b.value, title: t.value.trim() }; }).filter(Boolean);
    const bad = entries.find((e) => !e.title || !e.startTime || e.endTime <= e.startTime);
    if (!entries.length || bad) return mount($('[data-err]', m.el), errorBox(bad ? `Check "${bad.title || 'the empty row'}": it needs a name and an end time after the start.` : 'Tick at least one row.'));
    try {
      const r = await withLoading($('[data-save]', m.el), () => api.post('/timetable/import', { entries, replace: $('[data-replace]', m.el).checked }), { modal: m, busyText: 'Importing…' });
      m.close(); toast(r.skipped ? `${r.added} added, ${r.skipped} already there` : `${r.added} slots added to your timetable`); location.hash = '#/timetable';
    } catch (e) { mount($('[data-err]', m.el), errorBox(e.message)); }
  });
}

export function openTodoImport() {
  const m = openModal({ title: 'Import daily to-dos', size: 'narrow', mobile: 'sheet', body: html`<div class="stack"><div data-err></div>
    <label class="hint" for="rb-todos">One task per line. They are added to your To-Do list.</label>
    <textarea class="input" id="rb-todos" rows="7" style="height:auto">English practice (45 min)\nAI learning (75 min)\nWeb development (90 min)</textarea>
    <button class="btn btn-primary" type="button" data-save>Add to To-Do</button></div>` });
  const btn = $('[data-save]', m.el);
  btn.addEventListener('click', async () => {
    const list = $('#rb-todos', m.el).value.split('\n').map((t) => t.trim().slice(0, 120)).filter(Boolean).slice(0, 30);
    if (!list.length) return;
    btn.disabled = true;
    let n = 0;
    try { for (const title of list) { await api.post('/todos', { title }); n += 1; } m.close(); toast(`${n} to-dos added`); }
    catch (e) { $('#rb-todos', m.el).value = list.slice(n).join('\n'); btn.disabled = false; toast(e.message, { type: 'error' }); }
  });
}
