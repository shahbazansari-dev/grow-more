import { $, $$, html, icon, mount, delegate, raw } from '../js/core/dom.js';
import { api, API_BASE } from '../js/core/api.js';
import { dateShort, dateFull, weekday, todayStr } from '../js/core/format.js';
import { openModal, confirmDialog, withLoading } from '../components/modal.js';
import { errorBox } from '../components/forms.js';
import { emptyState } from '../components/emptyState.js';
import { toast } from '../components/toast.js';

/* Transformation shares the server's day/task storage with Challenges, but has no scores or pass marks:
   a task is simply done or not done, and each day can hold one picture. */
const MAX_DAYS = 36500;
const PAGE = 60;
const mem = { id: null, day: null, pg: null };
const src = (id) => `${API_BASE}/transform/photos/${id}`;
const say = (msg) => String(msg).replace(/Challenge/g, 'Transformation').replace(/challenge/g, 'transformation'); // server messages
const fail = (e) => toast(say(e.message), { type: 'error' });

async function shrink(file) {
  const img = await createImageBitmap(file);
  for (let side = 1100; side > 300; side -= 150) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', 0.82);
    if (out.length < 440000) return out;
  }
  throw new Error('This picture is too large.');
}

/* ---------- Create / edit ---------- */
function openForm({ item = null, onSaved } = {}) {
  const started = !!item && item.state !== 'upcoming';
  const v = item || { name: '', description: '', startDate: '', totalDays: 90, tasks: [{ title: '' }] };
  const row = (t) => html`<div class="tf-row" data-row data-id="${t.id || ''}"><input class="input" maxlength="80" placeholder="e.g. Morning walk" value="${t.title}" aria-label="Task name"><button class="icon-btn sm plain danger" type="button" data-rm aria-label="Remove task">${icon('x', 'i-sm')}</button></div>`;
  const m = openModal({ title: item ? 'Edit transformation' : 'New transformation', size: 'wide', body: html`<form id="tff" novalidate autocomplete="off"><div class="stack"><div data-err></div>
    <div class="field"><label for="tf-n">Name</label><input class="input" id="tf-n" name="name" maxlength="60" value="${v.name}" placeholder="e.g. My 90-day transformation"></div>
    <div class="field"><label for="tf-d">Goal <span class="opt">optional</span></label><input class="input" id="tf-d" name="description" maxlength="300" value="${v.description}" placeholder="What do you want to change?"></div>
    <div class="field-row">
      <div class="field"><label for="tf-days">Duration in days</label><input class="input" id="tf-days" name="totalDays" type="number" inputmode="numeric" min="1" max="${MAX_DAYS}" value="${v.totalDays}"></div>
      <div class="field"><label for="tf-start">Start date ${item ? '' : html`<span class="opt">default: today</span>`}</label><input class="input" id="tf-start" name="startDate" type="date" value="${v.startDate}" ${started ? raw('disabled') : ''}></div>
    </div>
    <div class="field"><label>Daily tasks</label><div class="tf-rows" data-rows>${v.tasks.map(row)}</div>
      <button class="btn btn-sm" type="button" data-add style="justify-self:start;margin-top:8px">${icon('plus', 'i-sm')} Add task</button></div>
  </div></form>`, footer: html`<button class="btn btn-primary" type="submit" form="tff" data-save>${item ? 'Save changes' : 'Start transformation'}</button>` });
  const form = $('#tff', m.el); const rows = $('[data-rows]', m.el); const err = (x) => mount($('[data-err]', m.el), errorBox(x));
  m.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-add]')) {
      if ($$('[data-row]', rows).length >= 30) return err('You can add at most 30 tasks.');
      rows.insertAdjacentHTML('beforeend', String(row({ title: '' }))); $('input', rows.lastElementChild).focus();
    } else if (e.target.closest('[data-rm]') && $$('[data-row]', rows).length > 1) e.target.closest('[data-row]').remove();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tasks = $$('[data-row]', rows).map((r) => ({ id: r.dataset.id || null, title: $('input', r).value.trim(), points: 1 })).filter((t) => t.title);
    const name = form.elements.name.value.trim(); const totalDays = Number(form.elements.totalDays.value);
    if (!name) return err('Give your transformation a name.');
    if (!Number.isInteger(totalDays) || totalDays < 1 || totalDays > MAX_DAYS) return err(`Duration must be between 1 and ${MAX_DAYS.toLocaleString('en-US')} days.`);
    if (!tasks.length) return err('Add at least one daily task.');
    const body = { name, description: form.elements.description.value.trim(), totalDays, passPercent: 100, startDate: form.elements.startDate.value || undefined, tasks };
    try {
      const r = await withLoading($('[data-save]', m.el), () => (item ? api.put(`/challenges/${item.id}`, body) : api.post('/challenges', { ...body, kind: 'transform' })), { modal: m, busyText: 'Saving…' });
      m.close(); toast(item ? 'Changes saved' : 'Transformation started'); onSaved(r.challenge);
    } catch (x) { err(say(x.message)); }
  });
}

/* ---------- List ---------- */
const when = (c) => (c.state === 'completed' ? 'Finished' : c.state === 'active' ? `Day ${c.dayNumber} of ${c.totalDays}` : `Starts ${dateShort(c.startDate)}`);
const percent = (c) => (c.state === 'completed' ? 100 : Math.round((c.dayNumber / c.totalDays) * 100));
const ring = (c) => html`<span class="tf-ring" style="--p:${percent(c)}"><b>${percent(c)}%</b></span>`;

async function listView(el) {
  const { items } = await api.get('/challenges', { kind: 'transform' });
  const add = html`<button class="btn btn-primary" type="button" data-new>${icon('plus')} New transformation</button>`;
  mount(el, html`<div class="page-head"><p>Do your daily tasks, save one picture a day and see how far you have come.</p><div class="page-actions">${add}</div></div>
    ${items.length ? html`<div class="tf-list">${items.map((c) => html`<a class="card tf-item" href="#/transform?id=${c.id}">${ring(c)}<div class="row-main"><div class="row-title">${c.name}</div><div class="row-sub">${when(c)}</div></div>${icon('chevron-right')}</a>`)}</div>`
      : html`<div class="card">${emptyState({ art: 'chart', title: 'No transformations yet', text: 'Start one, add your daily tasks and upload your first picture.', action: add })}</div>`}`);
  return delegate(el, 'click', '[data-new]', () => openForm({ onSaved: (c) => { location.hash = `#/transform?id=${c.id}`; } }));
}

/* ---------- Pictures ---------- */
function compare(pics) {
  if (pics.length < 2) return toast('Upload pictures on two different days to compare them.', { type: 'info' });
  const pick = (key, title, chosen) => html`<div class="field"><label for="tf-${key}">${title}</label><select class="select" id="tf-${key}" data-pick="${key}">${pics.map((p) => html`<option value="${p.id}" ${p.id === chosen ? raw('selected') : ''}>${dateFull(p.date)}</option>`)}</select><div data-out="${key}"></div></div>`;
  const m = openModal({ title: 'Compare pictures', size: 'wide', body: html`<div class="tf-compare">${pick('a', 'Before', pics[0].id)}${pick('b', 'After', pics.at(-1).id)}</div>`,
    footer: html`<button class="btn btn-primary" type="button" data-show>${icon('eye')} Show pictures</button>` });
  $('[data-show]', m.el).addEventListener('click', () => ['a', 'b'].forEach((k) => mount($(`[data-out="${k}"]`, m.el), html`<img src="${src($(`[data-pick="${k}"]`, m.el).value)}" alt="Picture">`)));
  m.el.addEventListener('change', (e) => { if (e.target.dataset.pick) mount($(`[data-out="${e.target.dataset.pick}"]`, m.el), html``); });
}

/* ---------- One transformation ---------- */
async function detailView(el, id) {
  let [c, photos] = await Promise.all([api.get(`/challenges/${id}`).then((r) => r.challenge), api.get('/transform').then((r) => r.photos)]);
  if (mem.id !== id) Object.assign(mem, { id, day: null, pg: null });
  let dead = false; let queue = Promise.resolve(); let pg = 0;
  const sel = () => (mem.day && c.days.some((d) => d.date === mem.day) ? mem.day : c.state === 'upcoming' ? c.startDate : c.state === 'completed' ? c.endDate : c.today.date);
  const pictures = () => photos.filter((p) => p.challenge === c.id).sort((a, b) => a.date.localeCompare(b.date)); // oldest first
  const label = (p) => { const d = c.days.find((x) => x.date === p.date); return `${dateFull(p.date)}${d ? ` (Day ${d.n})` : ''}`; };
  const doneCount = (d) => c.tasks.filter((t) => d.done.includes(t.id)).length;
  const mark = (d) => (d.date > (c.today ? c.today.date : todayStr()) ? 'future' : doneCount(d) === c.tasks.length ? 'all' : doneCount(d) ? 'some' : 'none');

  function draw() {
    if (dead) return;
    const date = sel(); const day = c.days.find((d) => d.date === date); const future = mark(day) === 'future';
    const pics = pictures(); const has = new Set(pics.map((p) => p.date)); const mine = pics.filter((p) => p.date === date).at(-1);
    const pages = Math.ceil(c.days.length / PAGE);
    pg = Math.min(pages - 1, mem.pg ?? Math.floor((day.n - 1) / PAGE));
    const upload = (text, cls) => html`<label class="btn ${cls}">${icon('plus', 'i-sm')} ${text}<input type="file" accept="image/*" data-file hidden></label>`;
    mount(el, html`<a class="back-link" href="#/transform">${icon('chevron-left', 'i-sm')} All transformations</a>
    <section class="card tf-hero">${ring(c)}<div class="row-main"><div class="chal-title">${c.name}</div>${c.description ? html`<p class="muted">${c.description}</p>` : ''}<div class="row-sub">${when(c)}, ${dateShort(c.startDate)} to ${dateShort(c.endDate)}</div></div>
      <div class="page-actions"><button class="btn btn-sm" type="button" data-edit>${icon('pencil', 'i-sm')} Edit</button><button class="btn btn-sm btn-ghost" type="button" data-del style="color:var(--neg)">${icon('trash-2', 'i-sm')} Delete</button></div></section>
    <div class="tf-cols"><section class="card">
      <div class="card-head"><h3 class="card-title">${weekday(date)}, ${dateFull(date)}</h3><span class="pill">${doneCount(day)} of ${c.tasks.length} done</span></div>
      <div class="tf-tasks">${c.tasks.map((t) => html`<button class="tf-task" type="button" data-tick="${t.id}" aria-pressed="${day.done.includes(t.id)}" ${future ? raw('disabled') : ''}><span class="tf-box">${icon('check', 'i-sm')}</span><span>${t.title}</span></button>`)}</div>
      <div class="tf-pic">${icon('image')}<div class="row-main"><div class="row-title">Picture</div><div class="row-sub">${mine ? 'Saved for this day' : future ? 'This day has not started yet' : 'Not added for this day'}</div></div>
        ${mine ? html`<button class="icon-btn" type="button" data-view="${mine.id}" aria-label="View picture">${icon('eye')}</button>${upload('Replace', 'btn-sm')}` : future ? '' : upload('Upload picture', 'btn-primary btn-sm')}</div>
    </section>
    <section class="card">
      <div class="card-head"><h3 class="card-title">Days</h3></div>
      ${pages > 1 ? html`<div class="dg-pager"><button class="icon-btn sm" type="button" data-pg="-1" ${pg === 0 ? raw('disabled') : ''} aria-label="Earlier days">${icon('chevron-left', 'i-sm')}</button><span>Days ${pg * PAGE + 1}–${Math.min(c.days.length, (pg + 1) * PAGE)} of ${c.days.length}</span><button class="icon-btn sm" type="button" data-pg="1" ${pg >= pages - 1 ? raw('disabled') : ''} aria-label="Later days">${icon('chevron-right', 'i-sm')}</button></div>` : ''}
      <div class="tf-days">${c.days.slice(pg * PAGE, (pg + 1) * PAGE).map((d) => html`<button class="tf-day" type="button" data-day="${d.date}" data-s="${mark(d)}" aria-pressed="${d.date === date}" aria-label="Day ${d.n}, ${dateShort(d.date)}${has.has(d.date) ? ', has a picture' : ''}">${d.n}${has.has(d.date) ? icon('image', 'tf-has') : ''}</button>`)}</div>
      <p class="hint">Gold: all tasks done. Outlined: some done. The small icon means a picture is saved.</p>
    </section></div>
    <section class="card"><div class="card-head"><h3 class="card-title">Pictures</h3><button class="btn btn-sm" type="button" data-compare>${icon('arrow-left-right', 'i-sm')} Compare</button></div>
      ${pics.length ? html`<div class="tf-shots">${[...pics].reverse().map((p) => html`<button class="tf-shot" type="button" data-view="${p.id}">${icon('eye')}<span>${dateFull(p.date)}</span></button>`)}</div>` : html`<p class="muted">No pictures yet. Upload one from any day that has started.</p>`}</section>`);
  }

  const refreshPhotos = async () => { photos = (await api.get('/transform')).photos; draw(); };
  const onFile = async (e) => {
    const input = e.target; if (!input.matches('[data-file]') || !input.files[0]) return;
    const date = sel();
    if (pictures().some((p) => p.date === date) && !await confirmDialog({ title: 'Replace picture?', message: 'The picture saved for this day will be removed.', confirmText: 'Replace' })) { input.value = ''; return; }
    try { await api.post('/transform/photos', { challenge: c.id, date, image: await shrink(input.files[0]) }); toast('Picture saved'); await refreshPhotos(); } catch (x) { fail(x); }
  };
  const view = (pid) => {
    const p = photos.find((x) => x.id === pid);
    const m = openModal({ title: label(p), size: 'wide', body: html`<img class="tf-full" src="${src(pid)}" alt="Picture">`, footer: html`<button class="btn btn-ghost" type="button" data-remove style="color:var(--neg)">${icon('trash-2', 'i-sm')} Delete picture</button>` });
    $('[data-remove]', m.el).addEventListener('click', async () => {
      if (!await confirmDialog({ title: 'Delete this picture?', message: 'This cannot be undone.' })) return;
      try { await api.del(`/transform/photos/${pid}`); m.close(); await refreshPhotos(); } catch (x) { fail(x); }
    });
  };

  draw();
  el.addEventListener('change', onFile);
  const off = [
    () => el.removeEventListener('change', onFile),
    delegate(el, 'click', '[data-day]', (e, b) => { mem.day = b.dataset.day; mem.pg = pg; draw(); }),
    delegate(el, 'click', '[data-pg]', (e, b) => { mem.pg = Math.max(0, pg + Number(b.dataset.pg)); draw(); }),
    delegate(el, 'click', '[data-view]', (e, b) => view(b.dataset.view)),
    delegate(el, 'click', '[data-compare]', () => compare(pictures())),
    delegate(el, 'click', '[data-tick]', (e, b) => {
      const done = b.getAttribute('aria-pressed') !== 'true'; const date = sel(); b.setAttribute('aria-pressed', done);
      // one request at a time, so quick taps are saved in order
      queue = queue.then(() => api.put(`/challenges/${id}/days/${date}`, { taskId: b.dataset.tick, done })).then((r) => { c = r.challenge; draw(); })
        .catch(async (x) => { fail(x); c = (await api.get(`/challenges/${id}`)).challenge; draw(); }).catch(fail);
    }),
    delegate(el, 'click', '[data-edit]', () => openForm({ item: c, onSaved: (n) => { c = n; draw(); } })),
    delegate(el, 'click', '[data-del]', async () => {
      if (!await confirmDialog({ title: 'Delete this transformation?', message: `"${c.name}" and its progress will be removed. You can undo this right after.` })) return;
      try {
        await api.del(`/challenges/${id}`); location.hash = '#/transform';
        toast('Transformation deleted', { type: 'info', action: { label: 'Undo', onClick: async () => { try { await api.post(`/challenges/${id}/restore`); location.hash = `#/transform?id=${id}`; } catch (x) { fail(x); } } } });
      } catch (x) { fail(x); }
    }),
  ];
  return () => { dead = true; off.forEach((f) => f()); };
}

export default async function transform(el, { params }) {
  return params.id ? detailView(el, params.id) : listView(el);
}
