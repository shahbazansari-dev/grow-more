import { $, $$, html, icon, mount, delegate, debounce, raw } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { todayStr } from '../js/core/format.js';
import { toast } from '../components/toast.js';
import DATA from './rebirthData.js';
import { openChallengeImport, openTimetableImport, openTodoImport } from './rebirthImport.js';

/* Rebirth: the whole 2027 plan. The text comes from rebirthData.js; ticks, filled blanks and edited lines
   are saved in the database as key -> text (t_ = edited line, v_ = written value, c_ = tick, n_ = added rows). */
const mem = { open: new Set((() => { try { return JSON.parse(localStorage.getItem('gm-rb-open')) || []; } catch { return []; } })()), edit: false };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
let saved = {};
let pending = {};
let chain = Promise.resolve();

/** the text of a line: the owner's edit if there is one, otherwise the original */
export const textOf = (key, orig) => saved[`t_${key}`] ?? orig;

function flush(status) {
  if (!Object.keys(pending).length) return chain;
  const batch = pending; pending = {};
  status?.('Saving…');
  chain = chain.then(async () => {
    const all = Object.entries(batch);
    for (let i = 0; i < all.length; i += 400) await api.put('/rebirth', { set: Object.fromEntries(all.slice(i, i + 400)) });
    status?.('Saved');
  }).catch((e) => { pending = { ...batch, ...pending }; status?.('Not saved'); toast(e.message, { type: 'error' }); });
  return chain;
}

/* ---------------- small pieces ---------------- */
const line = (key, orig) => html`<span class="rb-t" data-k="${key}" data-o="${orig}" ${mem.edit ? raw('contenteditable="true" spellcheck="false"') : ''}>${textOf(key, orig)}</span>`;
const input = (key, label, cls = '') => html`<textarea class="rb-in ${cls}" data-v="${key}" rows="1" maxlength="4000" aria-label="${label}">${saved[`v_${key}`] || ''}</textarea>`;
const tick = (key, label) => html`<button class="check rb-check" type="button" data-c="${key}" aria-pressed="${!!saved[`c_${key}`]}" aria-label="${label}">${icon('check', 'i-sm')}</button>`;
/** lines with ______ become real blanks you can type into */
const smart = (key, orig) => {
  if (!/_{3,}/.test(orig)) return line(key, orig);
  return orig.split(/_{3,}/).map((p, i, a) => html`${line(`${key}-s${i}`, p)}${i < a.length - 1 ? html`<input class="rb-blank" data-v="${key}-b${i}" value="${saved[`v_${key}-b${i}`] || ''}" maxlength="200" aria-label="Write here">` : ''}`);
};

function table(b) {
  const extra = Number(saved[`n_${b.id}`] || 0);
  const width = (b.head || b.rows[0]).length;
  const rows = b.rows.concat(Array.from({ length: extra }, () => Array(width).fill('')));
  const copy = b.head && /Prompt|Copy-paste/.test(b.head[width - 1]);
  const cell = (val, r, c, head) => {
    const key = `${b.id}-r${r}c${c}`;
    if (head === '✓') return tick(key, `Done, row ${r + 1}`);
    if (val.startsWith('□')) return html`<span class="rb-boxes">${[...val].map((_, i) => tick(`${key}-x${i}`, `Step ${i + 1}`))}</span>`;
    if (val === '') return input(key, `${head || 'Value'}, row ${r + 1}`);
    return html`${smart(key, val)}${copy && c === width - 1 ? html` <button class="chip" type="button" data-copy="${key}">Copy</button>` : ''}`;
  };
  const tickable = (row) => !b.head?.includes('✓') && row.every((x) => x !== '' && !x.startsWith('□'));
  return html`<div class="rb-tablebox"><table class="rb-table">${b.head ? html`<thead><tr>${b.head.map((h, i) => html`<th>${line(`${b.id}-h${i}`, h)}</th>`)}</tr></thead>` : ''}
    <tbody>${rows.map((row, r) => gone(`${b.id}-row${r}`) ? '' : html`<tr>${row.map((val, c) => html`<td data-l="${b.head ? textOf(`${b.id}-h${c}`, b.head[c]) : ''}">${c === 0 && tickable(row) ? tick(`${b.id}-r${r}`, `Tick row ${r + 1}`) : ''}<div>${cell(val, r, c, b.head?.[c])}</div>${mem.edit && c === width - 1 ? del(`${b.id}-row${r}`, 'row') : ''}</td>`)}</tr>`)}</tbody></table></div>
    ${b.add ? html`<button class="btn btn-sm rb-noprint" type="button" data-addrow="${b.id}">${icon('plus', 'i-sm')} Add row</button>` : ''}`;
}

const gone = (k) => saved[`c_x-${k}`] === '1';
const del = (k, what) => html`<button class="rb-del rb-noprint" type="button" data-del="${k}" aria-label="Delete ${what}">${icon('x', 'i-sm')} Delete ${what}</button>`;
/** any part of the plan can be removed, and brought back while editing */
const part = (k, what, body) => {
  if (gone(k)) return mem.edit ? html`<div class="rb-gone"><span>Deleted ${what}</span><button class="btn btn-sm" type="button" data-undel="${k}">Restore</button></div>` : '';
  return mem.edit ? html`<div class="rb-part">${del(k, what)}${body}</div>` : body;
};
const NAMES = { h: 'heading', p: 'text', table: 'table', li: 'point', day: 'day', fields: 'fields', grid: 'tracker', year: 'tracker', bars: 'chart' };
const block = (b) => part(b.id, NAMES[b.k] || 'block', content(b));
const content = (b) => {
  const k = b.id;
  switch (b.k) {
    case 'h': return b.l === 1 ? html`<h2 class="rb-h1">${line(k, b.t)}</h2>` : b.l === 2 ? html`<h3 class="rb-h2">${line(k, b.t)}</h3>` : html`<h4 class="rb-h3">${line(k, b.t)}</h4>`;
    case 'p': return html`<p class="${b.sub ? 'rb-sub' : b.strong ? 'rb-strong' : 'rb-p'}">${smart(k, b.t)}</p>`;
    case 'li': return html`<div class="rb-li">${tick(k, 'Tick this point')}<div>${line(k, b.t)}</div></div>`;
    case 'cols': return html`<div class="rb-cols ${b.head ? 'is-head' : ''}">${b.cells.map((c, i) => html`<div class="rb-cell">${b.head || /_{3,}/.test(c) ? '' : tick(`${k}-c${i}`, 'Tick')}<div>${smart(`${k}-c${i}`, c)}</div></div>`)}</div>`;
    case 'kv': return html`<div class="rb-kv">${b.items.map((t, i) => html`<div class="rb-li">${tick(`${k}-${i}`, 'Tick')}<div>${line(`${k}-${i}`, t)}</div></div>`)}</div>`;
    case 'fields': return html`<div class="rb-fields">${b.labels.map((l, i) => html`<label class="rb-field"><span>${line(`${k}-l${i}`, l)}</span>${input(`${k}-f${i}`, l)}</label>`)}</div>`;
    case 'table': return table(b);
    case 'bars': { const max = Math.max(...b.values); return html`<div class="rb-bars" role="img" aria-label="${b.labels.map((l, i) => `${l} ${b.values[i]}${b.unit}`).join(', ')}">${b.values.map((v, i) => html`<div class="rb-bar"><b>${v}${b.unit}</b><i style="height:${Math.max(3, (v / max) * 100)}px"></i><span>${b.labels[i]}</span></div>`)}</div>`; }
    case 'grid': return html`<div class="rb-scroll"><table class="rb-grid"><thead><tr><th></th>${Array.from({ length: b.days }, (_, d) => html`<th>${d + 1}</th>`)}</tr></thead><tbody>${b.rows.map((r, i) => html`<tr><th>${line(`${k}-r${i}`, r)}</th>${Array.from({ length: b.days }, (_, d) => html`<td><button type="button" class="rb-dot" data-c="${k}-${i}-${d}" aria-pressed="${!!saved[`c_${k}-${i}-${d}`]}" aria-label="${r}, day ${d + 1}"></button></td>`)}</tr>`)}</tbody></table></div>`;
    case 'year': return html`<p class="hint">Tap: green (poora din), dobara tap: blue (minimum day), phir khali (miss).</p><div class="rb-scroll"><table class="rb-grid"><thead><tr><th></th>${Array.from({ length: 31 }, (_, d) => html`<th>${d + 1}</th>`)}</tr></thead><tbody>${MON.map((m, i) => html`<tr><th>${m}</th>${Array.from({ length: DIM[i] }, (_, d) => html`<td><button type="button" class="rb-dot" data-y="y-${i}-${d}" data-s="${saved[`c_y-${i}-${d}`] || ''}" aria-label="${m} ${d + 1}"></button></td>`)}</tr>`)}</tbody></table></div>`;
    case 'day': { const done = b.f.filter((_, i) => saved[`c_${k}-${i}`]).length; return html`<details class="rb-day" data-day ${b.n === 1 ? raw('open') : ''}><summary><span>${textOf(`${k}-h`, b.title)}</span><b data-count>${done} / ${b.f.length}</b></summary>
      <div class="rb-daybody">${mem.edit ? html`<h4 class="rb-h3">${line(`${k}-h`, b.title)}</h4>` : ''}${b.f.map(([l, t], i) => html`<div class="rb-li">${tick(`${k}-${i}`, l)}<div><strong>${l}</strong> ${line(`${k}-${i}`, t)}</div></div>`)}<div class="rb-done">Done ${smart(`${k}-d`, b.done)}</div></div></details>`; }
    default: return '';
  }
};

/** the opening of the plan: a designed introduction instead of a stack of lines */
const INTRO = {
  title: 'The Rebirth Year',
  lead: 'My life, skills and financial transformation plan for January to December 2027.',
  body: 'Born in 2007, twenty in 2027. This is the year to build real skills, earn with them, save with discipline and look after body and mind. One day at a time, tracked honestly.',
};
const PILLARS = [['Learn', 'English and AI, every single day'], ['Build', 'Web projects that show real work'], ['Earn', 'Clients, salary and e-commerce'], ['Save', 'Money reviewed every Sunday'], ['Grow', 'Fitness, mindset and discipline']];
const intro = () => html`<header class="rb-intro">
  ${part('intro-title', 'title', html`<h2>${line('intro-title', INTRO.title)}</h2>`)}
  ${part('intro-lead', 'tagline', html`<p class="rb-lead">${line('intro-lead', INTRO.lead)}</p>`)}
  ${part('intro-body', 'paragraph', html`<p>${line('intro-body', INTRO.body)}</p>`)}
  ${part('intro-pillars', 'pillars', html`<ul class="rb-pillars">${PILLARS.map(([t, d], i) => html`<li><b>${line(`intro-p${i}`, t)}</b><span>${line(`intro-d${i}`, d)}</span></li>`)}</ul>`)}</header>`;
const SECTIONS = DATA.filter((s) => s.key !== 'start');
const sectionBody = (sec) => html`${sec.blocks.filter((b) => !/^7 is back/i.test(b.t || '')).map(block)}
  <div class="rb-notes"><h4 class="rb-h3">My notes</h4>${input(`notes-${sec.key}`, `My notes for ${sec.title}`, 'rb-big')}</div>`;
const steps = () => SECTIONS.map((sec, i) => part(`sec-${sec.key}`, 'section', html`<details class="rb-step" data-step="${sec.key}" ${mem.open.has(sec.key) ? raw('open') : ''}>
  <summary><i>${i + 1}</i><span>${sec.title}</span>${icon('chevron-right')}</summary><div class="rb-paper" data-fill></div></details>`));

const countdown = () => {
  const d = Math.round((Date.parse(todayStr()) - Date.parse('2027-01-01')) / 86400000);
  return d < 0 ? `${-d} ${d === -1 ? 'day' : 'days'} until 1 January 2027` : d < 365 ? `Day ${d + 1} of 365` : '2027 complete';
};

/* ---------------- page ---------------- */
export default async function rebirth(el, { params }) {
  saved = (await api.get('/rebirth')).data;
  Object.entries(pending).forEach(([k, v]) => { saved[k] = v; });
  const status = (t) => { const s = $('[data-status]', el); if (s) s.textContent = t; };
  const later = debounce(() => flush(status), 700);
  const put = (key, val) => { if (val) saved[key] = val; else delete saved[key]; pending[key] = val; status('Saving…'); later(); };

  mount(el, html`<div class="rb">
    <div class="rb-bar-tools">
      <a class="btn btn-primary" href="#/daily">${icon('calendar-days', 'i-sm')} Daily work</a>
      <button class="btn btn-sm" type="button" data-imp="challenge">${icon('target', 'i-sm')} Import challenge</button>
      <button class="btn btn-sm" type="button" data-imp="timetable">${icon('calendar-clock', 'i-sm')} Import timetable</button>
      <button class="btn btn-sm" type="button" data-imp="todo">${icon('list-todo', 'i-sm')} Import daily to-dos</button></div>
    <div data-intro></div>
    <p class="muted rb-count">${countdown()}</p>
    <div class="rb-bar-tools">
      <div class="search">${icon('search')}<input class="input" type="search" data-q placeholder="Search the plan" aria-label="Search the plan"></div>
      <button class="btn btn-sm" type="button" data-edit aria-pressed="${mem.edit}">${icon('pencil', 'i-sm')} <span>${mem.edit ? 'Finish editing' : 'Edit and delete'}</span></button>
      <button class="btn btn-sm" type="button" data-all>Open or close all</button>
      <button class="btn btn-sm" type="button" data-print>${icon('download', 'i-sm')} Print</button>
      <span class="muted xs" data-status role="status"></span></div>
    <div class="rb-results" data-results hidden></div>
    <div data-body></div></div>`);

  const grow = (t) => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = `${t.scrollHeight}px`; };
  const fill = (d) => {
    const box = $('[data-fill]', d);
    if (!box.childElementCount) mount(box, sectionBody(SECTIONS.find((x) => x.key === d.dataset.step)));
    requestAnimationFrame(() => $$('textarea.rb-in', d).forEach(grow));
  };
  const draw = () => {
    mount($('[data-intro]', el), intro());
    mount($('[data-body]', el), html`${steps()}`);
    $$('[data-step][open]', el).forEach(fill);
  };
  const go = (key) => { const d = $(`[data-step="${key}"]`, el); if (!d) return; d.open = true; mem.open.add(key); fill(d); d.scrollIntoView({ block: 'start' }); };

  const search = debounce((q) => {
    const box = $('[data-results]', el); const term = q.trim().toLowerCase();
    if (term.length < 2) { box.hidden = true; return; }
    const hits = [];
    SECTIONS.forEach((s) => s.blocks.forEach((b) => {
      if (gone(b.id) || gone(`sec-${s.key}`)) return;
      const all = [b.t, b.title, ...(b.cells || []), ...(b.items || []), ...(b.labels || []), ...(b.head || []), ...(b.rows || []).flat(), ...(b.f || []).flat()].filter((x) => typeof x === 'string');
      const edits = Object.entries(saved).filter(([k]) => k.startsWith(`t_${b.id}-`) || k === `t_${b.id}`).map(([, v]) => v);
      const found = [...all, ...edits].find((x) => x.toLowerCase().includes(term));
      if (found && hits.length < 40) hits.push({ s, found });
    }));
    box.hidden = false;
    mount(box, hits.length ? html`${hits.map((h) => html`<button type="button" data-hit="${h.s.key}"><b>${h.s.title}</b><span>${h.found}</span></button>`)}` : html`<p class="hint">Kuch nahi mila.</p>`);
  }, 250);

  const off = [
    delegate(el, 'click', '[data-del]', (e, b) => { put(`c_x-${b.dataset.del}`, '1'); draw(); }),
    delegate(el, 'click', '[data-undel]', (e, b) => { put(`c_x-${b.dataset.undel}`, ''); draw(); }),
    delegate(el, 'click', '[data-hit]', (e, b) => { $('[data-results]', el).hidden = true; $('[data-q]', el).value = ''; go(b.dataset.hit); }),
    delegate(el, 'click', '[data-c]', (e, b) => {
      const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); put(`c_${b.dataset.c}`, on ? '1' : '');
      const day = b.closest('[data-day]'); if (day) $('[data-count]', day).textContent = `${$$('.rb-check[aria-pressed="true"]', day).length} / ${$$('.rb-check', day).length}`;
    }),
    delegate(el, 'click', '[data-y]', (e, b) => { const n = { '': 'g', g: 'b', b: '' }[b.dataset.s]; b.dataset.s = n; put(`c_${b.dataset.y}`, n); }),
    delegate(el, 'input', '[data-v]', (e, t) => { put(`v_${t.dataset.v}`, t.value); if (t.tagName === 'TEXTAREA') grow(t); }),
    delegate(el, 'input', '[data-k]', (e, t) => { const v = t.innerText.trim(); put(`t_${t.dataset.k}`, v === t.dataset.o ? '' : v.slice(0, 4000)); }),
    delegate(el, 'focusout', '[data-k]', (e, t) => { if (!t.innerText.trim()) t.textContent = t.dataset.o; }),
    delegate(el, 'click', 'summary [data-k], summary', (e) => { if (e.target.isContentEditable) e.preventDefault(); }),
    delegate(el, 'click', '[data-edit]', (e, b) => { mem.edit = !mem.edit; b.setAttribute('aria-pressed', mem.edit); $('span', b).textContent = mem.edit ? 'Finish editing' : 'Edit and delete'; draw(); if (mem.edit) toast('Tap any line to change it, or use Delete to remove a part.', { type: 'info' }); }),
    delegate(el, 'click', '[data-addrow]', (e, b) => { const k = `n_${b.dataset.addrow}`; put(k, String(Math.min(400, Number(saved[k] || 0) + 1))); draw(); }),
    delegate(el, 'click', '[data-copy]', async (e, b) => { const k = b.dataset.copy; const t = $(`[data-k="${k}"]`, el); try { await navigator.clipboard.writeText(t.innerText); toast('Copied'); } catch { toast('Copy nahi hua. Text select karke copy karein.', { type: 'error' }); } }),
    delegate(el, 'input', '[data-q]', (e, i) => search(i.value)),
    delegate(el, 'click', '[data-all]', () => { const list = $$('[data-step]', el); const open = list.some((d) => !d.open); list.forEach((d) => { d.open = open; if (open) { mem.open.add(d.dataset.step); fill(d); } else mem.open.delete(d.dataset.step); }); }),
    delegate(el, 'click', '[data-print]', () => { $$('details', el).forEach((d) => { d.open = true; if (d.dataset.step) fill(d); }); window.print(); }),
    delegate(el, 'click', '[data-imp]', (e, b) => ({ challenge: openChallengeImport, timetable: openTimetableImport, todo: openTodoImport })[b.dataset.imp]()),
  ];
  // textareas inside a closed <details> have no height until it opens
  const onToggle = (e) => {
    const d = e.target; const key = d.dataset.step;
    if (key) { if (d.open) { mem.open.add(key); fill(d); } else mem.open.delete(key); } else $$('textarea.rb-in', d).forEach(grow);
    try { localStorage.setItem('gm-rb-open', JSON.stringify([...mem.open])); } catch { /* blocked */ }
  };
  el.addEventListener('toggle', onToggle, true);
  const onHide = () => flush(status);
  document.addEventListener('visibilitychange', onHide);
  draw();
  if (params.import) {
    history.replaceState(null, '', '#/rebirth');
    if (params.import === 'challenge') openChallengeImport(); else openTimetableImport();
  }
  return () => { later.cancel(); flush(); off.forEach((f) => f()); el.removeEventListener('toggle', onToggle, true); document.removeEventListener('visibilitychange', onHide); search.cancel(); };
}
