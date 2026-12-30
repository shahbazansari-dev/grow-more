import { $, html, icon, mount, delegate, raw } from '../js/core/dom.js';
import { api } from '../js/core/api.js';
import { state, reloadAccounts } from '../js/core/state.js';
import { money, dateShort, todayStr } from '../js/core/format.js';
import { getDraft, setDraft, delDraft } from '../js/core/draft.js';
import { openModal, confirmDialog, withLoading } from '../components/modal.js';
import { loadChartLib, createChart, gridScale, xScale, destroyAll } from '../components/charts.js';
import { toast } from '../components/toast.js';
import { openDarazExpenseForm, DARAZ_EXPENSE } from '../components/businessForms.js';

/* E-commerce: digital games sold on Daraz and WhatsApp. No stock. */
const NAME = { daraz: 'Daraz', whatsapp: 'WhatsApp' };
const mem = { range: 'month', channel: '' };
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

function orderForm({ order, channel = 'daraz', names, onSaved }) {
  const key = `order-${order?.id || channel}`;
  const draft = getDraft(key);
  const o = draft || order || { channel, date: todayStr() };
  const field = (name, label, type = 'number', extra = '') => html`<div class="field"><label for="o-${name}">${label}</label><input class="input" id="o-${name}" name="${name}" type="${type}" ${type === 'number' ? raw('min="0" step="0.01" inputmode="decimal"') : raw('maxlength="120"')} value="${o[name] ?? ''}" ${raw(extra)}></div>`;
  const m = openModal({ title: order ? 'Edit order' : 'New order', mobile: 'sheet', body: html`<form class="stack" data-f novalidate>
    ${draft ? html`<div class="ec-draft">Draft restored <button class="btn btn-sm" type="button" data-discard>Discard draft</button></div>` : ''}
    <div class="field"><label for="o-channel">Order came from</label><select class="select" id="o-channel" name="channel">${Object.entries(NAME).map(([k, l]) => html`<option value="${k}" ${o.channel === k ? raw('selected') : ''}>${l}</option>`)}</select></div>
    ${field('product', 'Game name', 'text', 'list="o-games"')}<datalist id="o-games">${names.map((n) => html`<option value="${n}">`)}</datalist>
    ${field('date', 'Date', 'date')}${field('price', 'Selling price')}${field('cost', 'Order cost (flyer, packing)')}${field('other', 'Other expenses')}${field('received', 'Received in account (empty if not paid yet)')}
    <div class="field"><label for="o-account">Account</label><select class="select" id="o-account" name="account"><option value="">Do not change account balance</option>${state.accounts.map((a) => html`<option value="${a.id}" ${o.account === a.id ? raw('selected') : ''}>${a.name}</option>`)}</select></div>
    ${field('orderRef', 'Order number or customer', 'text')}${field('notes', 'Note', 'text')}
    <b data-profit></b><button class="btn btn-primary" type="submit" data-save>Save order</button></form>` });
  const f = $('[data-f]', m.el);
  const values = () => Object.fromEntries(new FormData(f));
  const profit = () => { const v = values(); $('[data-profit]', f).textContent = `Profit: ${money(Number(v.received || 0) - Number(v.cost || 0) - Number(v.other || 0), { sign: true })}`; };
  f.addEventListener('input', () => { setDraft(key, values()); profit(); });
  $('[data-discard]', f)?.addEventListener('click', () => { delDraft(key); m.close(); orderForm({ order, channel, names, onSaved }); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = values();
    try {
      await withLoading($('[data-save]', f), () => (order ? api.put(`/ecom/orders/${order.id}`, body) : api.post('/ecom/orders', body)), { modal: m });
      delDraft(key); m.close(); toast('Order saved'); onSaved();
    } catch (err) { toast(err.message, { type: 'error' }); }
  });
  profit();
}

export default async function ecommerce(el, { refresh }) {
  await reloadAccounts();
  const [{ orders, leads }, exp] = await Promise.all([api.get('/ecom'), api.get('/daraz/expenses', { limit: 100 })]);
  const names = [...new Set(orders.map((o) => o.product))];

  await loadChartLib();
  const charts = [];
  const COLOR = { daraz: '#f57224', whatsapp: '#25a865' };
  const totals = (rows) => { const t = { n: rows.length, sales: sum(rows, (o) => o.price), costs: sum(rows, (o) => o.cost + o.other), received: sum(rows, (o) => o.received), pending: sum(rows.filter((o) => !o.received), (o) => o.price) }; t.profit = t.received - t.costs; return t; };
  const chips = (attr, items, cur) => html`<div class="chips">${items.map(([k, l]) => html`<button class="chip" type="button" data-${attr}="${k}" aria-pressed="${cur === k}">${l}</button>`)}</div>`;
  const panel = (title, body, cls = '') => html`<section class="ec-card ${cls}"><div class="ec-head"><h3>${title}</h3></div>${body}</section>`;
  const canvas = (id, label) => html`<div class="ec-chart"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div>`;
  const orderRow = (o) => html`<div class="ec-row"><div><b>${o.product}</b><span><i class="ec-dot" style="background:${COLOR[o.channel]}"></i>${NAME[o.channel]}, ${dateShort(o.date)}${o.orderRef ? `, ${o.orderRef}` : ''}</span></div>
    <div><b>${money(o.price)}</b><span>${o.received ? `Profit ${money(o.received - o.cost - o.other, { sign: true })}` : 'Awaiting payment'}</span></div>
    <div class="ec-act"><button class="btn btn-sm" type="button" data-edit="${o.id}">Edit</button><button class="btn btn-sm" type="button" data-delete="${o.id}">Delete</button></div></div>`;

  const draw = () => {
    destroyAll(charts);
    const today = todayStr(); const inRange = (d) => mem.range === 'all' || d.startsWith(mem.range === 'today' ? today : today.slice(0, 7));
    const list = orders.filter((o) => inRange(o.date));
    const expenses = exp.items.filter((x) => inRange(x.date));
    const extra = sum(expenses, (x) => x.amount);
    const contacted = sum(leads.filter((l) => inRange(l.date)), (l) => l.contacts);
    const view = mem.channel; const ch = view === 'daraz' || view === 'whatsapp' ? view : '';
    const rows = ch ? list.filter((o) => o.channel === ch) : list;
    const t = totals(rows); const net = t.profit - (ch ? 0 : extra);
    const by = { daraz: totals(list.filter((o) => o.channel === 'daraz')), whatsapp: totals(list.filter((o) => o.channel === 'whatsapp')) };
    const games = Object.entries(rows.reduce((m, o) => ({ ...m, [o.product]: (m[o.product] || 0) + o.price }), {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const kpi = (label, value, sub, cls = '') => html`<div class="ec-stat"><span>${label}</span><b class="${cls}">${value}</b><span>${sub}</span></div>`;
    const recent = [...rows].sort((a, b) => b.date.localeCompare(a.date));
    const channelCard = (k) => { const c = by[k]; return html`<section class="ec-card ec-channel" style="border-top-color:${COLOR[k]}"><div class="ec-head"><h3>${NAME[k]}</h3><span class="muted">${c.n} orders</span></div>
      <div class="ec-pair">${kpi('Income received', money(c.received), `from ${money(c.sales)} sales`)}${kpi('Profit', money(c.profit, { sign: true }), c.received ? `${Math.round((c.profit / c.received) * 100)}% margin` : 'no income yet', c.profit < 0 ? 'neg' : 'pos')}</div></section>`; };
    const share = panel('Income by channel', canvas('ec-share', `Daraz ${money(by.daraz.received)}, WhatsApp ${money(by.whatsapp.received)}`));
    const trend = panel('Sales and order profit', canvas('ec-trend', 'Sales and order profit over time'));
    const top = panel('Top games by sales', games.length ? canvas('ec-top', 'Top games by sales') : html`<p class="muted">No sales in this period.</p>`);
    const orderList = (title, items, empty) => panel(title, items.length ? items.map(orderRow) : html`<p class="muted">${empty}</p>`);

    mount(el, html`<div class="ec-tabs seg" role="group" aria-label="Sales view">${[['', 'All'], ['daraz', 'Daraz'], ['whatsapp', 'WhatsApp'], ['compare', 'Compare']].map(([k, l]) => html`<button type="button" data-ch="${k}" aria-pressed="${view === k}">${l}</button>`)}</div>
      <div class="page-head">${chips('range', [['today', 'Today'], ['month', 'This month'], ['all', 'All time']], mem.range)}<div class="page-actions"><button class="btn btn-primary" type="button" data-new="${ch || 'daraz'}">${icon('plus', 'i-sm')} New order</button><button class="btn" type="button" data-expense>Add expense</button></div></div>
      ${view === 'compare' ? html`<div class="ec-two">${channelCard('daraz')}${channelCard('whatsapp')}</div><div class="ec-dash">${panel('Daraz vs WhatsApp', canvas('ec-compare', 'Sales, costs, income and profit by channel'))}${share}</div>`
    : html`<div class="ec-totals">${kpi('Sales', money(t.sales), `${t.n} orders`)}${kpi('Income received', money(t.received), `${money(t.pending)} awaiting payment`)}${kpi(ch ? 'Order costs' : 'All expenses', money(t.costs + (ch ? 0 : extra)), ch ? 'flyer, packing, other' : 'order costs and purchases')}${kpi(ch ? 'Profit' : 'Net profit', money(net, { sign: true }), t.received ? `${Math.round((net / t.received) * 100)}% margin` : 'no income yet', net < 0 ? 'neg' : 'pos')}${kpi('Average order', money(t.n ? t.sales / t.n : 0), ch === 'whatsapp' && contacted ? `${Math.round((t.n / contacted) * 100)}% of ${contacted} contacts bought` : 'sales per order')}</div>
      ${ch ? '' : html`<div class="ec-two">${channelCard('daraz')}${channelCard('whatsapp')}</div>`}
      <div class="ec-dash"><div>${trend}${orderList(ch ? `${NAME[ch]} orders` : 'Recent orders', ch ? recent : recent.slice(0, 6), 'No orders in this period.')}</div>
        <div>${ch ? '' : share}${top}${ch === 'whatsapp' ? panel('WhatsApp contacts', html`<form class="ec-lead" data-lead><input class="input" type="date" name="date" value="${today}" aria-label="Date"><input class="input" type="number" name="contacts" min="0" step="1" placeholder="People contacted" aria-label="People contacted that day" required><button class="btn btn-sm" type="submit">Save</button></form>`) : ''}
        ${ch ? '' : panel(`Other expenses: ${money(extra)}`, expenses.length ? expenses.map((x) => html`<div class="ec-row"><div><b>${x.title}</b><span>${DARAZ_EXPENSE[x.category]}, ${dateShort(x.date)}</span></div><div><b>${money(x.amount)}</b></div><div class="ec-act"><button class="btn btn-sm" type="button" data-exedit="${x.id}">Edit</button><button class="btn btn-sm" type="button" data-exdel="${x.id}">Delete</button></div></div>`) : html`<p class="muted">Bulk purchases such as flyer bags go here.</p>`)}</div></div>`}`);

    const y = () => gridScale((v) => money(v));
    const chart = (id, config) => { const c = $(`#${id}`, el); if (c) createChart(c, config, charts); };
    const legend = { legend: { display: true, position: 'bottom' } };
    chart('ec-share', { type: 'doughnut', data: { labels: ['Daraz', 'WhatsApp'], datasets: [{ data: [by.daraz.received, by.whatsapp.received], backgroundColor: [COLOR.daraz, COLOR.whatsapp], borderWidth: 0 }] }, options: { cutout: '68%', plugins: legend } });
    chart('ec-compare', { type: 'bar', data: { labels: ['Sales', 'Costs', 'Received', 'Profit'], datasets: ['daraz', 'whatsapp'].map((k) => ({ label: NAME[k], data: [by[k].sales, by[k].costs, by[k].received, by[k].profit], backgroundColor: COLOR[k], borderRadius: 6 })) }, options: { plugins: legend, scales: { x: xScale(), y: y() } } });
    const keys = [...new Set(rows.map((o) => (mem.range === 'all' ? o.date.slice(0, 7) : o.date)))].sort();
    const at = (k) => totals(rows.filter((o) => o.date.startsWith(k)));
    chart('ec-trend', { type: 'bar', data: { labels: keys.map((k) => (k.length === 7 ? k : dateShort(k))), datasets: [{ label: 'Sales', data: keys.map((k) => at(k).sales), backgroundColor: '#e8b04a', borderRadius: 6, maxBarThickness: 34 }, { label: 'Order profit', data: keys.map((k) => at(k).profit), backgroundColor: '#3fbf85', borderRadius: 6, maxBarThickness: 34 }] }, options: { plugins: legend, scales: { x: xScale(), y: y() } } });
    chart('ec-top', { type: 'bar', data: { labels: games.map((g) => g[0]), datasets: [{ label: 'Sales', data: games.map((g) => g[1]), backgroundColor: '#e8b04a', borderRadius: 6 }] }, options: { indexAxis: 'y', scales: { x: y(), y: xScale() } } });
  };

  const remove = async (path, title) => {
    if (!await confirmDialog({ title, message: 'Its account entries are removed too.' })) return;
    try { await api.del(path); toast('Deleted'); refresh(); } catch (e) { toast(e.message, { type: 'error' }); }
  };
  const onSubmit = async (e) => {
    if (!e.target.matches('[data-lead]')) return;
    e.preventDefault();
    try { await api.put('/ecom/leads', Object.fromEntries(new FormData(e.target))); toast('Saved'); refresh(); } catch (er) { toast(er.message, { type: 'error' }); }
  };
  el.addEventListener('submit', onSubmit);
  const off = [
    delegate(el, 'click', '[data-range]', (e, b) => { mem.range = b.dataset.range; draw(); }),
    delegate(el, 'click', '[data-ch]', (e, b) => { mem.channel = b.dataset.ch; draw(); }),
    delegate(el, 'click', '[data-new]', (e, b) => orderForm({ channel: b.dataset.new, names, onSaved: refresh })),
    delegate(el, 'click', '[data-edit]', (e, b) => orderForm({ order: orders.find((o) => o.id === b.dataset.edit), names, onSaved: refresh })),
    delegate(el, 'click', '[data-delete]', (e, b) => remove(`/ecom/orders/${b.dataset.delete}`, 'Delete this order?')),
    delegate(el, 'click', '[data-expense]', () => openDarazExpenseForm({ onSaved: refresh })),
    delegate(el, 'click', '[data-exedit]', (e, b) => openDarazExpenseForm({ expense: exp.items.find((x) => x.id === b.dataset.exedit), onSaved: refresh })),
    delegate(el, 'click', '[data-exdel]', (e, b) => remove(`/daraz/expenses/${b.dataset.exdel}`, 'Delete this expense?')),
  ];
  draw();
  return () => { el.removeEventListener('submit', onSubmit); off.forEach((f) => f()); destroyAll(charts); };
}
