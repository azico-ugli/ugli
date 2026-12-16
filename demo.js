// Тестовый режим: всё хранится только в этом браузере. Firebase не нужен.

const KEY = 'azi-web-demo';
export const mode = 'demo';
let UID = 'demo';
const day = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const sample = () => ({
  users: [{ id: UID, name: 'Хозяин (тест)', role: 'owner' }, { id: 'w1', name: 'Работник (пример)', role: 'worker', phone: '+996 700 111 222' }],
  clients: [{ id: 'c1', name: 'Тестовый клиент', phone: '+996 700 000 000', address: 'Тестовый адрес' }],
  trucks: [{ id: 't1', name: 'Тестовая фура', arrivedOn: day(), boxes: 100, createdAt: 1 }],
  truckCosts: [{ id: 't1', coal: 20000, transport: 8000, tax: 2000, other: 0 }],
  sales: [], payments: [], expenses: [], orders: [],
});
let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || sample(); } catch { state = sample(); }
state.orders ||= []; state.orderPhotos ||= []; state.truckPayments ||= []; state.salaryPeriods ||= []; state.settings ||= [];
const subs = new Set();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} subs.forEach((f) => f()); };
const newId = () => 'd' + Math.random().toString(36).slice(2, 10);
const find = (col, id) => state[col].find((r) => r.id === id);
// операция выполняется целиком или не выполняется совсем
async function run(fn) {
  const before = JSON.stringify(state);
  let r;
  try { r = fn(); } catch (e) { state = JSON.parse(before); throw e; }
  save();
  return r;
}

export function onAuth(cb) { setTimeout(() => cb({ uid: UID, email: 'test@demo', name: 'Хозяин (тест)' }), 0); }
export async function signIn() {}
export async function signUp() {}
export async function signOut() { state = sample(); save(); }
export function subscribe(col, cb, { where, wheres } = {}) {
  const ws = wheres || (where ? [where] : []);
  const f = () => cb(state[col].filter((r) => ws.every(([k, v]) => r[k] === v)).map((r) => JSON.parse(JSON.stringify(r))));
  subs.add(f); f(); return () => subs.delete(f);
}
export function subscribeDoc(col, id, cb) {
  const f = () => cb(find(col, id) ? { ...find(col, id) } : null);
  subs.add(f); f(); return () => subs.delete(f);
}
export const add = (col, row) => run(() => { state[col].push({ id: newId(), ...row, createdBy: UID, createdAt: Date.now() }); });
export const set = (col, id, row) => run(() => { const o = find(col, id); if (o) Object.assign(o, row); else state[col].push({ id, ...row }); });
export const update = (col, id, patch) => run(() => Object.assign(find(col, id), patch));
export const remove = (col, id) => run(() => { state[col] = state[col].filter((r) => r.id !== id); });

export const createSale = (i) => run(() => {
  const id = newId();
  state.sales.push({ id, clientId: i.clientId, truckId: i.truckId, soldOn: i.soldOn, boxes: i.boxes, price: i.price,
    total: Math.round(i.boxes * i.price * 100) / 100, boxNos: i.scanned || [], kind: i.kind || 'cash', invoiceNo: i.invoiceNo || '', orderId: i.orderId || '', hasInvoice: !!i.hasInvoice, createdBy: UID, createdAt: Date.now() });
  if (i.paid > 0) state.payments.push({ id: newId(), saleId: id, paidOn: i.soldOn, amount: i.paid, method: i.method, createdBy: UID, createdAt: Date.now() });
  return id;
});
export const addPayment = (i) => run(() => {
  state.payments.push({ id: newId(), saleId: i.saleId, paidOn: i.paidOn, amount: i.amount, method: i.method, createdBy: UID, createdAt: Date.now() });
});
export const deleteSale = (saleId) => run(() => {
  state.payments = state.payments.filter((p) => p.saleId !== saleId);
  state.sales = state.sales.filter((s) => s.id !== saleId);
});
export const createTruck = ({ name, arrivedOn, boxes, costs, entries = [] }) => run(() => {
  const id = newId();
  entries.forEach((e) => state.truckPayments.push({ id: newId(), truckId: id, ...e, createdBy: UID, createdAt: Date.now() }));
  state.trucks.push({ id, name, arrivedOn, boxes, createdAt: Date.now() });
  state.truckCosts.push({ id, ...costs });
});
export const saveCosts = (truckId, costs) => run(() => {
  const old = find('truckCosts', truckId);
  if (old) Object.assign(old, costs); else state.truckCosts.push({ id: truckId, ...costs });
});
export const deleteTruck = (id) => run(() => {
  state.truckPayments = state.truckPayments.filter((p) => p.truckId !== id);
  state.trucks = state.trucks.filter((t) => t.id !== id);
  state.truckCosts = state.truckCosts.filter((c) => c.id !== id);
});
export const onWriteError = () => {};
export function switchUser(id) { UID = id; }
export const savePushSub = async () => {};
