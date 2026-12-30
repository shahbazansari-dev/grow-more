import { $, html, icon, mount, delegate, raw } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { plural } from '../js/core/format.js';
import { emptyState } from '../components/emptyState.js';
import { openModal, confirmDialog, withLoading } from '../components/modal.js';
import { errorBox, optionList } from '../components/forms.js';
import { toast } from '../components/toast.js';

/* Bucket list: goals for this month, this year and once in a lifetime. */
export const CATS = {
  travel: { label: 'Travel', icon: 'plane', color: '#60A5FA' },
  career: { label: 'Career', icon: 'briefcase', color: '#A78BFA' },
  money: { label: 'Money', icon: 'coins', color: '#34D399' },
  health: { label: 'Health', icon: 'heart-pulse', color: '#FB7185' },
  learning: { label: 'Learning', icon: 'graduation-cap', color: '#F59E0B' },
  family: { label: 'Family', icon: 'users', color: '#F472B6' },
  fun: { label: 'Fun', icon: 'sparkles', color: '#22D3EE' },
  other: { label: 'Other', icon: 'flag', color: '#94A3B8' },
};
const SCOPES = [
  { key: 'month', label: 'Month', short: 'Month', icon: 'calendar-days', line: 'What do you want to get done this month?' },
  { key: 'year', label: 'Year', short: 'Year', icon: 'calendar-check', line: 'Your goals for the year, one step at a time.' },
  { key: 'lifetime', label: 'Lifetime', short: 'Lifetime', icon: 'mountain', line: 'Things you want to do at least once in your life.' },
];
const SCOPE = Object.fromEntries(SCOPES.map((s) => [s.key, s]));

const mem = { scope: 'month', cat: 'all' };

const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0);
const cheer = (done, total) => {
  if (!total) return 'Nothing here yet. Add your first goal.';
  if (done === total) return 'Every goal on this list is done. Incredible work!';
  if (!done) return `${plural(total, 'goal')} waiting. Pick the first one.`;
  return `${plural(total - done, 'goal')} to go. Keep it up.`;
};

/* ============================ Add / edit form ============================ */
export function openBucketForm({ item = null, scope = 'month', category = 'other', onSaved } = {}) {
  const v = item || { title: '', notes: '', scope, category };
  const m = openModal({ title: item ? 'Edit goal' : 'New goal', size: 'narrow', mobile: 'sheet', body: html`<form id="bkf" novalidate autocomplete="off"><div class="stack"><div data-err></div>
    <div class="field"><label for="bk-t">Goal</label><input class="input" id="bk-t" name="title" maxlength="140" required value="${v.title}" placeholder="e.g. Visit Hunza Valley"></div>
    <div class="field"><label for="bk-n">Notes <span class="opt">optional</span></label><textarea class="textarea" id="bk-n" name="notes" maxlength="1000" style="min-height:80px" placeholder="Why does it matter? What will it take?">${v.notes || ''}</textarea></div>
    <div class="field"><label>Category</label><div class="bk-cats" role="radiogroup" aria-label="Category">${Object.entries(CATS).map(([k, c]) => html`<label class="bk-cat-opt" style="--c:${c.color}"><input type="radio" name="category" value="${k}" ${k === v.category ? raw('checked') : ''}><span>${icon(c.icon, 'i-sm')} ${c.label}</span></label>`)}</div></div>
    <div class="field"><label for="bk-s">List</label><select class="select" id="bk-s" name="scope">${optionList(SCOPES.map((s) => ({ value: s.key, label: s.label })), v.scope)}</select></div>
    </div></div></form>`,
  footer: html`<button class="btn btn-primary" type="submit" form="bkf" data-save>${item ? 'Save changes' : 'Add goal'}</button>` });
  const form = $('#bkf', m.el); const showErr = (x) => mount($('[data-err]', m.el), errorBox(x));
  setTimeout(() => form.elements.title.focus(), 60);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements; const sc = f.scope.value;
    if (!f.title.value.trim()) return showErr('Write your goal first.');
    const body = { title: f.title.value.trim(), notes: f.notes.value.trim(), scope: sc, category: form.querySelector('[name=category]:checked')?.value || 'other' };
    try {
      const r = await withLoading($('[data-save]', m.el), () => (item ? api.put(`/bucket/${item.id}`, body) : api.post('/bucket', body)), { modal: m, busyText: 'Saving…' });
      m.close(); toast(item ? 'Goal updated' : 'Goal added'); onSaved && onSaved(r.item);
    } catch (err) { showErr(err.message); }
  });
}

async function deleteItem(it, onDone) {
  if (!await confirmDialog({ title: 'Delete this goal?', message: `"${it.title}" will be removed. You can undo this right after.` })) return;
  try {
    await api.del(`/bucket/${it.id}`); onDone && onDone();
    toast('Goal deleted', { type: 'info', action: { label: 'Undo', onClick: async () => { try { await api.post(`/bucket/${it.id}/restore`); toast('Restored'); onDone && onDone(); } catch (e) { toast(e.message, { type: 'error' }); } } } });
  } catch (e) { toast(e.message, { type: 'error' }); }
}

/* ============================ The page ============================ */
export default async function bucket(el) {
  let data = null; let seq = 0; const byId = new Map();

  mount(el, html`<div class="page-head"><p>Dream it, plan it, tick it off. Your month, your year and your whole life.</p><div class="page-actions"><button class="btn btn-primary" type="button" data-new>${icon('plus')} Add goal</button></div></div>
    <div class="bk-tabs" data-tabs role="tablist" aria-label="Bucket lists"></div>
    <div class="card bk-hero" data-hero></div>
    <form class="todo-quick" data-quick autocomplete="off"><input class="input" name="title" maxlength="140" placeholder="Quick add — type a goal and press Enter" aria-label="Quick add goal"><button class="btn" type="submit">${icon('plus', 'i-sm')} Add</button></form>
    <div class="chips bk-filter" data-chips role="group" aria-label="Filter by category"></div><div data-list></div>`);

  const drawTabs = () => mount($('[data-tabs]', el), html`${SCOPES.map((s) => {
    const sm = data.summary[s.key]; const on = mem.scope === s.key;
    return html`<button class="bk-tab" type="button" role="tab" data-scope="${s.key}" aria-selected="${on}" aria-pressed="${on}"><span class="bk-tab-ico">${icon(s.icon, 'i-sm')}</span><span class="bk-tab-name">${s.label}</span><span class="bk-tab-count">${sm.done}<i>/</i>${sm.total}</span><span class="progress thin" style="--w:${pct(sm.done, sm.total)}%"><i></i></span></button>`;
  })}`);

  const drawHero = () => {
    const st = data.stats; const p = pct(st.done, st.total);
    mount($('[data-hero]', el), html`<div class="bk-ring" style="--p:${p}" role="img" aria-label="${p}% achieved"><div class="bk-ring-in"><b>${p}<small>%</small></b><span>done</span></div></div>
      <div class="bk-hero-main">
        <h2 class="bk-period">${SCOPE[data.scope].label}</h2>
        <p class="bk-line">${SCOPE[data.scope].line}</p>
        <div class="bk-hero-stats"><span class="pill income">${icon('check', 'i-sm')} ${st.done} achieved</span><span class="pill gold">${icon('flag', 'i-sm')} ${st.open} to go</span></div>
        <p class="bk-cheer">${st.total && st.done === st.total ? html`<span class="bk-trophy">${icon('trophy', 'i-sm')}</span> ` : ''}${cheer(st.done, st.total)}</p>
      </div>`);
  };

  const drawChips = () => {
    const counts = {}; data.items.forEach((i) => { counts[i.category] = (counts[i.category] || 0) + 1; });
    const used = Object.keys(CATS).filter((k) => counts[k]);
    if (mem.cat !== 'all' && !counts[mem.cat]) mem.cat = 'all';
    mount($('[data-chips]', el), used.length > 1 || mem.cat !== 'all' ? html`<button class="chip" type="button" data-cat="all" aria-pressed="${mem.cat === 'all'}">All <span class="muted xs">${data.items.length}</span></button>${used.map((k) => html`<button class="chip bk-chip" style="--c:${CATS[k].color}" type="button" data-cat="${k}" aria-pressed="${mem.cat === k}">${icon(CATS[k].icon, 'i-sm')} ${CATS[k].label} <span class="muted xs">${counts[k]}</span></button>`)}` : '');
  };

  const row = (it) => { const c = CATS[it.category] || CATS.other; return html`<div class="bk-item ${it.completed ? 'done' : ''}" data-id="${it.id}">
    <button class="check" type="button" data-check="${it.id}" aria-pressed="${it.completed}" aria-label="${it.completed ? 'Mark as not done' : 'Mark as done'}: ${it.title}">${icon('check', 'i-sm')}</button>
    <div class="row-main" data-edit="${it.id}" style="cursor:pointer"><div class="todo-title">${it.title}</div>${it.notes ? html`<div class="todo-desc">${it.notes}</div>` : ''}<div class="bk-meta"><span class="bk-cat" style="--c:${c.color}">${icon(c.icon, 'i-sm')} ${c.label}</span></div></div>
    <div class="todo-actions"><button class="icon-btn sm plain" type="button" data-edit="${it.id}" aria-label="Edit goal">${icon('pencil', 'i-sm')}</button><button class="icon-btn sm plain danger" type="button" data-del="${it.id}" aria-label="Delete goal">${icon('trash-2', 'i-sm')}</button></div></div>`; };

  const drawList = () => {
    const box = $('[data-list]', el); const all = data.items.filter((i) => mem.cat === 'all' || i.category === mem.cat);
    if (!data.items.length) {
      mount(box, html`<div class="card">${emptyState({ art: 'summit', title: data.scope === 'lifetime' ? 'Your life list is empty' : `Nothing on your ${data.scope} list`, text: data.scope === 'lifetime' ? 'Add the places, skills and moments you do not want to miss.' : 'Write down what you want to achieve and tick it off when it is done.', action: html`<button class="btn btn-primary" type="button" data-new>${icon('plus')} Add goal</button>` })}</div>`);
      return;
    }
    const open = all.filter((i) => !i.completed); const done = all.filter((i) => i.completed);
    const group = (name, g) => (g.length ? html`<div class="todo-group"><div class="group-head" style="padding-top:6px"><span>${name}</span><span>${g.length}</span></div><div class="card" style="padding:6px 10px">${g.map(row)}</div></div>` : '');
    mount(box, html`${group('To do', open)}${group('Achieved', done)}`);
  };

  const draw = () => { drawTabs(); drawHero(); drawChips(); drawList(); };

  async function load() {
    const my = ++seq;
    try {
      const r = await api.get('/bucket', { scope: mem.scope });
      if (my !== seq) return;
      data = r; byId.clear(); r.items.forEach((i) => byId.set(i.id, i));
      draw();
    } catch (e) { toast(e.message, { type: 'error' }); }
  }
  const goTo = (it) => { mem.scope = it.scope; load(); };

  const off = [
    delegate(el, 'click', '[data-new]', () => openBucketForm({ scope: mem.scope, category: mem.cat === 'all' ? 'other' : mem.cat, onSaved: goTo })),
    delegate(el, 'click', '[data-scope]', (e, b) => { mem.scope = b.dataset.scope; mem.cat = 'all'; load(); }),
    delegate(el, 'click', '[data-cat]', (e, b) => { mem.cat = b.dataset.cat; drawChips(); drawList(); }),
    delegate(el, 'submit', '[data-quick]', async (e, f) => {
      e.preventDefault(); const t = f.elements.title.value.trim(); if (!t) return;
      try { await api.post('/bucket', { title: t, scope: mem.scope, category: mem.cat === 'all' ? 'other' : mem.cat }); f.reset(); await load(); } catch (er) { toast(er.message, { type: 'error' }); }
    }),
    delegate(el, 'click', '[data-check]', async (e, b) => {
      const it = byId.get(b.dataset.check); const next = !it.completed; b.setAttribute('aria-pressed', next); b.closest('.bk-item').classList.toggle('done', next);
      try {
        await api.put(`/bucket/${it.id}/complete`, { completed: next });
        const willFinish = next && data.stats.open === 1;
        setTimeout(async () => { await load(); if (willFinish) toast(`${SCOPE[mem.scope].label} list complete. Well done!`); }, 380);
      } catch (er) { toast(er.message, { type: 'error' }); load(); }
    }),
    delegate(el, 'click', '[data-edit]', (e, b) => openBucketForm({ item: byId.get(b.dataset.edit), onSaved: goTo })),
    delegate(el, 'click', '[data-del]', (e, b) => deleteItem(byId.get(b.dataset.del), () => load())),
  ];
  await load();
  return () => { off.forEach((x) => x()); seq++; };
}
