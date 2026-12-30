import { $, html, icon, mount, delegate, raw } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { todayStr } from '../js/core/format.js';
import { getDraft, setDraft, delDraft } from '../js/core/draft.js';
import { toast } from '../components/toast.js';

/* Daily work log. One entry per date, saved in the database (rebirth document) as dl_YYYY-MM-DD. */
const START = '2027-01-01';
const LEVELS = { high: 'Satisfied', medium: 'Could do better', waste: 'Time wasted' };
const mem = { month: '', day: '' };
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const shift = (month, n) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };

export default async function daily(el) {
  const data = (await api.get('/rebirth')).data;
  let today = todayStr();
  const pick = (d) => { mem.day = d; mem.month = d.slice(0, 7); };
  if (!mem.day) pick(today < START ? START : today);
  const entry = (d) => parse(data[`dl_${d}`]);
  const stateOf = (d) => { const e = entry(d); return e ? (e.s === 'h' ? 'h' : e.v || 'medium') : d < today ? 'm' : ''; };

  const line = (name, label, value, required) => html`<label>${label}<input class="input" type="text" name="${name}" maxlength="1000" value="${value || ''}" ${required ? raw('data-need') : ''}></label>`;
  const field = (name, label, value, required) => html`<label>${label}<textarea class="input" name="${name}" maxlength="1000" ${required ? raw('data-need') : ''}>${value || ''}</textarea></label>`;

  const form = (type) => {
    const d = mem.day; const draft = getDraft(`day-${d}`); const e = draft || entry(d) || {};
    const hours = html`<label>Hours worked<input class="input" type="number" name="t" min="0" max="24" step="0.5" inputmode="decimal" value="${e.t || ''}"></label>`;
    const level = html`<label>Work level<select class="select" name="v" data-need>${[['', 'Choose a level'], ...Object.entries(LEVELS)].map(([k, l]) => html`<option value="${k}" ${(e.v || '') === k ? raw('selected') : ''}>${l}</option>`)}</select></label>`;
    const saved = entry(d);
    return html`<h3>${fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h3>
      ${draft ? html`<div class="ec-draft">Draft, not saved yet <button class="btn btn-sm" type="button" data-discard>Discard draft</button></div>` : saved?.s === 'w' ? html`<p class="hint">${saved.v === 'waste' ? 'Day not passed' : 'Day passed'}</p>` : ''}
      <div class="seg" role="group" aria-label="Day type">${[['w', 'Worked'], ['h', 'Holiday']].map(([k, l]) => html`<button type="button" data-type="${k}" aria-pressed="${type === k}">${l}</button>`)}</div>
      ${type === 'h' ? line('r', 'Why is it a holiday?', e.r, true) : html`${line('d', 'What I did', e.d)}${line('l', 'What I learned', e.l)}${hours}${level}${field('n', 'Note', e.n)}`}
      <div class="page-actions"><button class="btn btn-primary" type="submit">Save day</button>${data[`dl_${d}`] ? html`<button class="btn" type="button" data-clear>Clear day</button>` : ''}</div>`;
  };
  let type = 'w';

  const draw = () => {
    const m = mem.month; const [y, mo] = m.split('-').map(Number);
    const blanks = (new Date(`${m}-01T00:00:00Z`).getUTCDay() + 6) % 7;
    const days = Array.from({ length: new Date(Date.UTC(y, mo, 0)).getUTCDate() }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`);
    const count = (...s) => days.filter((d) => d >= START && s.includes(stateOf(d))).length;
    type = (getDraft(`day-${mem.day}`) || entry(mem.day))?.s || 'w';
    mount(el, html`<div class="dl">
      <section class="dl-card">
        <div class="dl-head"><button class="btn btn-sm" type="button" data-move="-1" aria-label="Previous month" ${m <= START.slice(0, 7) ? raw('disabled') : ''}>${icon('chevron-left', 'i-sm')}</button>
          <h3>${fmt(`${m}-01`, { month: 'long', year: 'numeric' })}</h3>
          <button class="btn btn-sm" type="button" data-move="1" aria-label="Next month">${icon('chevron-right', 'i-sm')}</button></div>
        <div class="dl-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => html`<span>${w}</span>`)}${Array.from({ length: blanks }, () => html`<span></span>`)}
          ${days.map((d) => html`<button type="button" class="dl-day" data-day="${d}" data-s="${d >= START ? stateOf(d) : ''}" aria-pressed="${d === mem.day}" aria-label="${fmt(d, { day: 'numeric', month: 'long' })}" ${d < START ? raw('disabled') : ''}>${Number(d.slice(8))}${getDraft(`day-${d}`) ? html`<small>Draft</small>` : ''}</button>`)}</div>
        <div class="dl-key">${[['high', 'Satisfied'], ['medium', 'Could do better'], ['waste', 'Time wasted'], ['h', 'Holiday'], ['m', 'Missed']].map(([k, l]) => html`<span><i data-s="${k}"></i>${l}: ${count(k)}</span>`)}</div>
      </section>
      <form class="dl-card dl-form" data-form>${form(type)}</form></div>`);
  };

  const save = async (value) => {
    const key = `dl_${mem.day}`;
    try {
      await api.put('/rebirth', { set: { [key]: value } });
      delDraft(`day-${mem.day}`);
      if (value) data[key] = value; else delete data[key];
      toast(value ? 'Day saved' : 'Day cleared'); draw();
    } catch (e) { toast(e.message, { type: 'error' }); }
  };
  const onSubmit = (e) => {
    e.preventDefault();
    const f = e.target; const need = $('[data-need]', f);
    if (need && !need.value.trim()) { toast(type === 'h' ? 'Write why it is a holiday.' : 'Choose a work level.', { type: 'error' }); need.focus(); return; }
    const value = JSON.stringify({ s: type, ...Object.fromEntries(new FormData(f)) });
    if (value.length > 4000) { toast('That is too long. Please shorten it.', { type: 'error' }); return; }
    save(value);
  };
  const onInput = (e) => { if (e.target.closest('[data-form]')) setDraft(`day-${mem.day}`, { s: type, ...Object.fromEntries(new FormData($('[data-form]', el))) }); };
  el.addEventListener('input', onInput);
  el.addEventListener('submit', onSubmit);
  const off = [
    delegate(el, 'click', '[data-day]', (e, b) => { mem.day = b.dataset.day; draw(); if (window.innerWidth < 1180) $('[data-form]', el).scrollIntoView({ block: 'start', behavior: 'smooth' }); }),
    delegate(el, 'click', '[data-move]', (e, b) => { mem.month = shift(mem.month, Number(b.dataset.move)); draw(); }),
    delegate(el, 'click', '[data-type]', (e, b) => { type = b.dataset.type; const d = getDraft(`day-${mem.day}`); if (d) setDraft(`day-${mem.day}`, { ...d, s: type }); mount($('[data-form]', el), form(type)); }),
    delegate(el, 'click', '[data-clear]', () => save('')),
    delegate(el, 'click', '[data-discard]', () => { delDraft(`day-${mem.day}`); draw(); }),
  ];
  // when a new day starts, move to it (unless something is being typed)
  const timer = setInterval(() => {
    const now = todayStr();
    if (now === today || el.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;
    if (mem.day === today && now >= START) pick(now);
    today = now; draw();
  }, 60000);
  draw();
  return () => { clearInterval(timer); el.removeEventListener('submit', onSubmit); el.removeEventListener('input', onInput); off.forEach((f) => f()); };
}
