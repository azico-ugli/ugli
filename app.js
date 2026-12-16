import { build, monthReport, money, num, today, showDate, toIso, r2, MONTHS, CATEGORIES, GROUPS,
  checkBox, boxCode, planSale, planPayment, planBuyPayment, planSalary, monthName } from './logic.js';
import { firebaseConfig } from './firebase-config.js';
import { pushConfig } from './push-config.js';
import * as Push from './push.js';

const DEMO = !firebaseConfig || String(firebaseConfig.apiKey || '').includes('ВАШ');
const B = await import(DEMO ? './demo.js' : './fb.js');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
  // нажали на уведомление: открыть нужный раздел
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.tab) goTab(e.data.tab); });
}
const wantTab = new URLSearchParams(location.search).get('tab');

// ---------- состояние ----------
const COLS = ['clients', 'trucks', 'sales', 'payments', 'expenses', 'truckCosts', 'users', 'orders', 'truckPayments', 'salaryPeriods', 'settings'];
const S = {
  user: null, me: undefined, role: null, tab: 'home', draft: {}, pending: {}, dataError: '',
  ui: { shift: 0, group: 'car', limit: 30, filter: 'all', adding: null },
  raw: Object.fromEntries(COLS.map((c) => [c, []])), d: null, online: navigator.onLine,
};
S.d = build(S.raw);
// ---------- Курс рубля (в сомах) ----------
// Берётся из интернета; сохраняется в телефоне, чтобы был виден и без сети. Автообновление раз в 3 дня.
const RATE_KEY = 'azi-rate', RATE_MS = 3 * 24 * 3600 * 1000;
try { S.rate = JSON.parse(localStorage.getItem(RATE_KEY)); } catch { S.rate = null; }
async function getJson(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
  try { const r = await fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function refreshRate(manual) {
  if (S.rateBusy) return;
  S.rateBusy = true; render();
  try {
    let val = 0;
    try { val = Number((await getJson('https://open.er-api.com/v6/latest/RUB')).rates?.KGS); } catch {}
    if (!(val > 0)) val = Number((await getJson('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/rub.json')).rub?.kgs);
    if (!(val > 0)) throw new Error('нет курса');
    S.rate = { v: Math.round(val * 10000) / 10000, at: Date.now() };
    try { localStorage.setItem(RATE_KEY, JSON.stringify(S.rate)); } catch {}
    if (manual) toast('Курс обновлён');
  } catch { if (manual) toast('Не удалось обновить курс. Проверьте интернет.', true); }
  S.rateBusy = false; render(true);
}
const rateOld = () => !S.rate || Date.now() - S.rate.at > RATE_MS;
const fx = (n, d = 2) => { const [i, f] = (Math.round(n * 10 ** d) / 10 ** d).toFixed(d).replace(/\.?0+$/, '').split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (f ? ',' + f : ''); };
function rateCard() {
  const r = S.rate;
  return card(h('div', { class: 'row' }, h('b', {}, 'Курс рубля'), h('span', { class: rateOld() ? 'red' : 'gray' }, r ? `обновлён ${when(r.at)}` : 'ещё не загружен')),
    r ? h('div', {}, row('1 ₽', `${fx(r.v, 4)} сом`), row('100 ₽', `${fx(r.v * 100)} сом`), row('1 000 ₽', `${fx(r.v * 1000)} сом`)) : h('span', { class: 'gray' }, 'Нажмите «Обновить курс» (нужен интернет).'),
    btn(S.rateBusy ? 'Обновляю…' : 'Обновить курс', async () => refreshRate(true), 'light'),
    h('span', { class: 'gray', style: 'font-size:12px' }, 'Биржевой курс для ориентира. По какому курсу вы реально поменяли сом на рубли, вписывайте в оплате фуры. ',
      h('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noopener', style: 'color:inherit' }, 'Rates By Exchange Rate API')));
}
const v = (k, def = '') => S.draft[k] ?? def;
const isOwner = () => S.role === 'owner';

// ---------- маленькие помощники для экрана ----------
function h(tag, props, ...kids) {
  const el = tag === 'svg' ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement(tag);
  for (const [k, val] of Object.entries(props || {})) {
    if (val == null || val === false) continue;
    if (k === 'class') el.className = val;
    else if (k === 'html') el.innerHTML = val;
    else if (k === 'value') el.value = val;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), val);
    else el.setAttribute(k, val === true ? '' : val);
  }
  for (const kid of kids.flat(9)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
function toast(msg, err) {
  const box = document.getElementById('toast');
  const t = h('div', { class: err ? 'err' : '' }, msg);
  box.append(t); setTimeout(() => t.remove(), err ? 5000 : 2500);
}
B.onWriteError && B.onWriteError((m) => toast(m, true));

function field(label, key, { def = '', mode, oninput, type } = {}) {
  return h('label', { class: 'f' }, h('span', {}, label),
    h('input', { value: v(key, def), inputmode: mode, type, autocomplete: 'off', autocapitalize: 'off',
      oninput: (e) => { S.draft[key] = e.target.value; oninput && oninput(); } }));
}
function btn(text, fn, cls = '') {
  let busy = false;
  const b = h('button', { class: 'btn ' + cls, type: 'button' }, text);
  b.onclick = async () => {
    if (busy) return;
    busy = true; b.disabled = true;
    try { await fn(); } catch (e) { toast(e.message || String(e), true); }
    finally { busy = false; b.disabled = false; }
  };
  return b;
}
const chips = (opts, value, pick) => h('div', { class: 'chips' },
  opts.map(([k, label]) => h('button', { class: 'chip' + (value === k ? ' on' : ''), type: 'button', onclick: () => { pick(k); render(true); } }, label)));
const row = (label, value, cls = '') => h('div', { class: 'row' }, h('span', { class: 'gray' }, label), h('span', { class: cls }, value));
const card = (...kids) => h('div', { class: 'card' }, ...kids);
const clearDraft = (prefix) => { for (const k of Object.keys(S.draft)) if (k.startsWith(prefix)) delete S.draft[k]; };
const asked = (text) => confirm(text);

// ---------- отрисовка ----------
const typing = () => { const a = document.activeElement; return a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.closest('main'); };
function render(force) {
  if (!force && typing()) { S.dirty = true; return; }
  S.dirty = false;
  const y = window.scrollY;
  const app = document.getElementById('app');
  app.replaceChildren(S.user ? (S.me === undefined ? loading() : S.role === 'owner' || S.role === 'worker' ? shell() : waiting()) : login());
  window.scrollTo(0, y);
}
document.addEventListener('focusout', () => setTimeout(() => { if (S.dirty && !typing()) render(true); }, 350));
window.addEventListener('online', () => { S.online = true; render(); });
window.addEventListener('offline', () => { S.online = false; render(); });

// Версия программы: по ней видно, что на айпаде и телефоне стоит одно и то же
const VERSION = 'v20';
// Обновление: стираем сохранённые копии файлов и загружаем свежие. Ваши записи при этом не трогаются.
async function updateApp() {
  const waiting = Object.values(S.pending).some(Boolean);
  if (waiting && !confirm('Есть записи, которые ещё не отправились на сервер. Они не потеряются (хранятся в телефоне и уйдут, когда будет сеть). Обновить?')) return;
  if (!navigator.onLine) { toast('Нет интернета. Обновление возможно только с сетью.', true); return; }
  toast('Обновляю…');
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  location.reload();
}
const brand = (big) => h('div', { class: 'brand' + (big ? ' big' : '') }, h('b', {}, 'Azi&Co Угли'), DEMO && h('small', {}, 'ТЕСТОВЫЙ РЕЖИМ'),
  h('button', { class: 'upd', type: 'button', onclick: updateApp, title: 'Обновить программу до последней версии' }, '⟳ Обновить', h('i', {}, VERSION)));
const loading = () => h('div', {}, brand(true), h('p', { class: 'boot' }, 'Загрузка…'));

function login() {
  const signup = S.ui.signup;
  return h('main', {}, brand(true),
    signup && field('Ваше имя', 'lName'),
    field('Email', 'lEmail', { type: 'email', mode: 'email' }),
    h('label', { class: 'f' }, h('span', {}, 'Пароль (минимум 6 знаков)'),
      h('input', { type: 'password', value: v('lPass'), oninput: (e) => { S.draft.lPass = e.target.value; } })),
    btn(signup ? 'Зарегистрироваться' : 'Войти', async () => {
      const email = v('lEmail').trim(), pass = v('lPass');
      if (!email || !pass) throw new Error('Введите email и пароль');
      if (signup) await B.signUp(v('lName').trim(), email, pass); else await B.signIn(email, pass);
    }),
    btn(signup ? 'У меня есть аккаунт' : 'Регистрация', async () => { S.ui.signup = !signup; render(true); }, 'light'),
    !S.online && h('div', { class: 'banner off' }, 'Нет интернета. Вход нужен один раз при интернете.'));
}
function waiting() {
  return h('main', {}, brand(true), card(
    h('b', {}, 'Ждите разрешения'), h('span', { class: 'gray' }, 'Хозяин должен открыть раздел «Люди» и дать вам доступ.'),
    S.dataError && h('span', { class: 'red' }, S.dataError),
    btn('Проверить снова', async () => { start(S.user); }), btn('Выйти', () => B.signOut(), 'light')));
}

const ICONS = {
  transfers: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>', sales: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l3 12h11l2-8H6"/>',
  clients: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6M17 4.5a3.5 3.5 0 010 7M19 14c2 .7 3 2.500 3 6"/>',
  trucks: '<path d="M2 6h12v10H2zM14 9h5l3 3v4h-8"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  expenses: '<rect x="2" y="6" width="20" height="14" rx="3"/><path d="M2 10h20M16 15h3"/>', orders: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>', mysalary: '<rect x="2" y="6" width="20" height="14" rx="3"/><path d="M2 10h20M16 15h3"/>', staff: '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v4M15 12v3"/>',
};
function shell() {
  const tabs = isOwner()
    ? [['home', 'Главная', viewHome], ['orders', 'Заказы', viewOrders], ['sales', 'Продажи', viewSales], ['transfers', 'Безнал', viewTransfers], ['clients', 'Клиенты', viewClients],
      ['trucks', 'Закуп', viewTrucks], ['expenses', 'Расходы', viewExpenses], ['staff', 'Люди', viewStaff]]
    : [['orders', 'Заказы', viewOrders], ['sales', 'Продажи', viewSales], ['clients', 'Клиенты', viewClients], ['mysalary', 'Зарплата', viewMySalary]];
  const newOrders = S.d.orders.filter((o) => o.status === 'new').length;
  const view = (tabs.find((t) => t[0] === S.tab) || tabs[0])[2];
  const issues = S.d.issues;
  const pend = Object.values(S.pending).some(Boolean);
  return h('div', { style: 'display:contents' }, brand(),
    !S.online && h('div', { class: 'banner off' }, 'Нет интернета. Всё записывается в телефон и отправится само, когда сеть появится.'),
    S.online && pend && !DEMO && h('div', { class: 'banner off' }, 'Отправляю записи на сервер…'),
    S.dataError && h('div', { class: 'banner bad' }, S.dataError),
    DEMO && !isOwner() && h('div', { class: 'banner off' }, 'Тест: вы смотрите как работник. ', h('button', { class: 'chip', onclick: () => switchDemo('demo') }, 'Вернуться хозяином')),
    isOwner() && issues.length > 0 && h('div', { class: 'banner bad' }, h('b', {}, 'Проверьте данные: '), issues.join('. ')),
    h('main', {}, view()),
    h('nav', {}, tabs.map(([k, label]) => h('button', { class: S.tab === k ? 'on' : '', onclick: () => { S.tab = k; S.ui.adding = null; if (S.ui.photosOrder) { S.photoUnsub && S.photoUnsub(); S.photoUnsub = null; S.ui.photosOrder = null; } S.ui.openTruck = null; render(true); window.scrollTo(0, 0); } },
      h('svg', { viewBox: '0 0 24 24', html: ICONS[k] }), label, k === 'orders' && newOrders > 0 && h('i', { class: 'badge' }, String(newOrders))))));
}

// ---------- Главная ----------
function viewHome() {
  const d = S.d, now = new Date(), dt = new Date(now.getFullYear(), now.getMonth() + S.ui.shift, 1);
  const month = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  const r = monthReport(d, month), arrived = d.trucks.filter((t) => t.arrivedOn.startsWith(month));
  return h('div', {},
    h('div', { class: 'hero' }, h('small', {}, 'Остаток на складе'), h('b', {}, `${d.stock} кор.`), h('span', {}, `Клиенты должны: ${money(d.totalDebt)}`), isOwner() && d.totalPending > 0 && h('span', {}, `Ждём перечислений: ${money(d.totalPending)}`)),
    h('h1', {}, `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`),
    h('div', { class: 'two' }, btn('‹ Раньше', async () => { S.ui.shift--; render(true); }, 'light'),
      btn('Позже ›', async () => { S.ui.shift = Math.min(0, S.ui.shift + 1); render(true); }, 'light')),
    h('div', { class: 'grid' },
      card(row('Приехало фур', `${arrived.length} (${arrived.reduce((s, t) => s + t.boxes, 0)} кор.)`), row('Продано коробок', String(r.boxes)),
        row('Сумма продаж', money(r.revenue)), row('Получено наличными', money(r.cash)), row('Получено переводом', money(r.transfer))),
      isOwner() && card(row('Себестоимость проданного', money(r.goods)), row('Все расходы за месяц', money(r.spent)),
        row('Чистая прибыль', money(r.net), r.net >= 0 ? 'green' : 'red'),
        row('Налоги по фурам, уплачено в месяце', money(r.taxPaid)), row('Закуп угля, оплачено в месяце', r.coalPaid ? `${money(r.coalPaid)} (${fx(r.coalPaidRub)} ₽)` : money(0)),
        h('span', { class: 'gray' }, 'Прибыль считается по всем продажам, включая ещё не оплаченные.')),
      isOwner() && rateCard()),
    !isOwner() && btn('Выйти из аккаунта', () => B.signOut(), 'light'));
}

// ---------- Продажи и сканер ----------
function handleCode(text) {
  const scanned = S.draft.sScanned || [];
  const { box, error } = checkBox(text, S.d, scanned, S.draft.sTruck);
  if (error) return { ok: false, message: error };
  S.draft.sScanned = [...scanned, box.n]; S.draft.sTruck = box.truckId;
  return { ok: true, message: `Коробка №${box.n} принята (всего ${scanned.length + 1})` };
}
window.azi = { handleCode, render: () => render(true) };
let beepCtx;
function beep(ok) {
  try {
    beepCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = beepCtx.createOscillator(), g = beepCtx.createGain();
    o.frequency.value = ok ? 880 : 220; g.gain.value = 0.15; o.connect(g); g.connect(beepCtx.destination);
    o.start(); o.stop(beepCtx.currentTime + (ok ? 0.12 : 0.4));
  } catch {}
  if (navigator.vibrate) navigator.vibrate(ok ? 80 : [200, 100, 200]);
}
async function openScanner() {
  if (!window.jsQR) throw new Error('Сканер не загрузился. Один раз откройте программу при интернете.');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Камера недоступна в этом браузере');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); }
  catch { throw new Error('Нет доступа к камере. Разрешите камеру в настройках телефона.'); }
  const video = h('video', { playsinline: true, muted: true, autoplay: true }); video.muted = true; video.srcObject = stream;
  const msg = h('div', { class: 'msg' }), count = h('h1', {}, '');
  const showCount = () => { count.textContent = `Отсканировано: ${(S.draft.sScanned || []).length}`; };
  showCount();
  let running = true;
  const close = () => { running = false; stream.getTracks().forEach((t) => t.stop()); overlay.remove(); render(true); };
  const overlay = h('div', { id: 'scanner' }, count, video, msg, h('button', { class: 'btn', type: 'button', onclick: close }, 'Готово'));
  document.body.append(overlay);
  await video.play().catch(() => {});
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  let last = { text: '', t: 0 };
  const tick = () => {
    if (!running) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const k = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (res && res.data) {
        const now = Date.now();
        if (!(res.data === last.text && now - last.t < 2000)) {
          const r = handleCode(res.data);
          msg.textContent = r.message; msg.className = 'msg ' + (r.ok ? 'green' : 'red'); beep(r.ok); showCount();
        }
        last = { text: res.data, t: now };
      }
    }
    setTimeout(() => requestAnimationFrame(tick), 90);
  };
  tick();
}

function clientPicker(p) {
  const d = S.d, chosen = d.clients.find((c) => c.id === v(p + 'Client'));
  const q = v(p + 'ClientQ').trim().toLowerCase();
  const found = q ? d.clients.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q)).slice(0, 6) : [];
  return chosen
    ? h('div', {}, h('span', { class: 'gray' }, 'Клиент'), h('div', { class: 'row' }, h('b', {}, `${chosen.name} ${chosen.phone}`), h('button', { class: 'chip', onclick: () => { S.draft[p + 'Client'] = ''; render(true); } }, 'Сменить')))
    : h('div', {}, field('Клиент: начните вводить имя или телефон', p + 'ClientQ', { oninput: () => { clearTimeout(S.qt); S.qt = setTimeout(() => render(true), 250); } }),
      found.length > 0 && h('div', { class: 'pick' }, found.map((c) => h('button', { onclick: () => { S.draft[p + 'Client'] = c.id; render(true); } }, `${c.name} ${c.phone}`))),
      q && !found.length && h('span', { class: 'gray' }, 'Не найден. Добавьте его в разделе «Клиенты».'));
}
function startSale(o) {
  clearDraft('s'); const open = S.d.trucks.filter((t) => t.left > 0);
  S.draft.sTruck = open[0]?.id; S.draft.sPay = 'full'; S.draft.sMethod = 'cash';
  if (o) { S.draft.sClient = o.clientId; S.draft.sBoxes = String(o.boxes); S.draft.sOrder = o.id; }
  S.ui.adding = 'sale'; render(true);
}
function saleForm() {
  const d = S.d, scanned = S.draft.sScanned || [], open = d.trucks.filter((t) => t.left > 0);
  const totalEl = h('b', {}, '');
  const recalc = () => { let t = 0; try { t = (scanned.length || parseInt(num(v('sBoxes')), 10) || 0) * num(v('sPrice')); } catch {} totalEl.textContent = money(t); };
  const pay = v('sPay', 'full'), chosen = d.clients.find((c) => c.id === S.draft.sClient), kind = v('sKind', chosen?.contract ? 'transfer' : 'cash');
  const form = card(
    clientPicker('s'),
    chips([['cash', 'Наличные / в долг'], ['transfer', 'Перечисление (договор)']], kind, (k) => { S.draft.sKind = k; }),
    btn(scanned.length ? 'Сканировать ещё' : 'Сканировать коробки', openScanner, 'light'),
    h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, h('b', {}, 'Накладная'),
      btn(S.draft.sPhotos?.length ? 'Сфотографировать ещё страницу' : 'Сфотографировать накладную', async () => { S.photoTarget = { draft: true }; pickerCam.click(); }),
      btn('Выбрать из галереи', async () => { S.photoTarget = { draft: true }; picker.click(); }, 'light'),
      S.draft.sPhotos?.length > 0 && h('div', { class: 'thumbs' }, S.draft.sPhotos.map((src, i) => h('div', {}, h('img', { src, onclick: () => openViewer(src) }),
        btn('Убрать', async () => { S.draft.sPhotos.splice(i, 1); render(true); }, 'light')))),
      !S.draft.sPhotos?.length && h('span', { class: 'gray' }, 'Сфотографируйте накладную после сканирования коробок. Фото сохранится вместе с продажей.')),
    field('Дата', 'sDate', { def: today() }),
    scanned.length
      ? h('div', {}, row('Фура', d.trucks.find((t) => t.id === S.draft.sTruck)?.name || ''), row('Отсканировано коробок', String(scanned.length)),
        btn('Сбросить сканирование', async () => { S.draft.sScanned = []; render(true); }, 'light'))
      : h('div', {}, h('label', { class: 'f' }, h('span', {}, 'Из какой фуры'),
        h('select', { onchange: (e) => { S.draft.sTruck = e.target.value; } }, open.length ? open.map((t) => h('option', { value: t.id, selected: t.id === S.draft.sTruck }, `${t.name} — осталось ${t.left}`)) : h('option', {}, 'Нет фур с остатком'))),
        field('Сколько коробок (если без сканера)', 'sBoxes', { mode: 'numeric', oninput: recalc })),
    field('Цена за коробку, сом', 'sPrice', { mode: 'decimal', oninput: recalc }),
    h('div', { class: 'row' }, h('span', { class: 'gray' }, 'Итого'), totalEl),
    kind === 'transfer' && field('Номер счёта или договора (если есть)', 'sInv'),
    kind === 'transfer' && h('span', { class: 'gray' }, 'Продажа будет в разделе «Безнал» со статусом «Не поступило». Когда деньги придут в банк, нажмите «Деньги поступили».'),
    kind === 'cash' && chips([['full', 'Оплатил всё'], ['part', 'Частично'], ['debt', 'В долг']], pay, (k) => { S.draft.sPay = k; }),
    kind === 'cash' && pay === 'part' && field('Сколько оплатил, сом', 'sPart', { mode: 'decimal' }),
    kind === 'cash' && pay !== 'debt' && chips([['cash', 'Наличка'], ['transfer', 'Перевод']], v('sMethod', 'cash'), (k) => { S.draft.sMethod = k; }),
    btn('Сохранить продажу', async () => {
      const boxes = scanned.length || parseInt(num(v('sBoxes')), 10), price = num(v('sPrice')), truckId = v('sTruck');
      if (!S.draft.sClient) throw new Error('Выберите клиента (новый добавляется в разделе «Клиенты»)');
      const total = r2(boxes * price);
      const paid = kind === 'transfer' ? 0 : pay === 'full' ? total : pay === 'part' ? num(v('sPart')) : 0;
      if (kind === 'cash' && pay === 'part' && !paid) throw new Error('Введите, сколько оплатили');
      const ord = S.d.orders.find((x) => x.id === S.draft.sOrder);
      const photos = S.draft.sPhotos || [];
      const input = { orderId: ord ? ord.id : '', hasInvoice: !!ord?.hasInvoice || photos.length > 0, clientId: S.draft.sClient, truckId, soldOn: toIso(v('sDate', today())), boxes, price, paid, method: kind === 'transfer' ? 'transfer' : v('sMethod', 'cash'), scanned, kind, invoiceNo: kind === 'transfer' ? v('sInv').trim() : '' };
      planSale(S.d.trucks.find((t) => t.id === truckId), input);
      const saleId = await B.createSale(input);
      for (const data of photos) await B.add('orderPhotos', { orderId: saleId, assignedTo: S.user.uid, data, kind: 'invoice' });
      if (S.draft.sOrder) await B.update('orders', S.draft.sOrder, { status: 'done', doneAt: Date.now(), doneNotified: false });
      clearDraft('s'); S.ui.adding = null; toast('Продажа сохранена'); render(true);
    }),
    btn('Отмена', async () => { clearDraft('s'); S.ui.adding = null; render(true); }, 'light'));
  recalc();
  return form;
}
function saleCard(s) {
  const d = S.d, open = S.ui.openSale === s.id;
  const client = d.clients.find((c) => c.id === s.clientId), truck = d.trucks.find((t) => t.id === s.truckId);
  const hist = d.payments.filter((p) => p.saleId === s.id);
  return card(
    h('div', { class: 'clickable', onclick: () => { S.ui.openSale = open ? null : s.id; clearDraft('pay'); render(true); } },
      h('div', { class: 'row' }, h('span', { class: 'gray' }, showDate(s.soldOn)), h('span', { class: s.debt <= 0 ? 'green' : 'red' }, s.status)),
      s.transfer && h('span', { class: 'gold' }, 'Перечисление' + (s.invoiceNo ? ` · счёт ${s.invoiceNo}` : '')),
      s.hasInvoice && h('span', { class: 'green' }, '✓ Есть накладная'),
      h('b', {}, client?.name || '—'), h('span', {}, `${s.boxes} кор. × ${money(s.price)} = ${money(s.total)}`),
      s.debt > 0 && h('span', { class: 'red' }, s.transfer ? `Ждём поступления: ${money(s.debt)}` : `Долг: ${money(s.debt)}`)),
    open && h('div', {},
      h('div', { class: 'gray' }, `Фура: ${truck?.name || '—'}`), isOwner() && h('div', { class: 'gray' }, `Оформил: ${d.users.find((u) => u.id === s.createdBy)?.name || '—'}`), h('div', { class: 'gray' }, `Тел.: ${client?.phone || ''}  Адрес: ${client?.address || ''}`),
      hist.map((p) => h('div', {}, `${showDate(p.paidOn)}: ${money(p.amount)} (${p.method === 'cash' ? 'наличка' : 'перевод'})`)),
      s.debt > 0 && (!s.transfer || isOwner()) && h('div', {}, field(s.transfer ? 'Поступило на счёт, сом' : 'Клиент вернул долг, сом', 'payAmt', { mode: 'decimal', def: s.transfer ? String(s.debt) : '' }),
        field(s.transfer ? 'Дата поступления' : 'Дата оплаты', 'payDate', { def: today() }),
        !s.transfer && chips([['cash', 'Наличка'], ['transfer', 'Перевод']], v('payMethod', 'cash'), (k) => { S.draft.payMethod = k; }),
        btn(s.transfer ? 'Деньги поступили' : 'Принять оплату', async () => {
          const amount = num(v('payAmt', s.transfer ? String(s.debt) : '')); planPayment(s, amount);
          await B.addPayment({ saleId: s.id, paidOn: toIso(v('payDate', today())), amount, method: s.transfer ? 'transfer' : v('payMethod', 'cash') });
          clearDraft('pay'); toast(s.transfer ? 'Отмечено: деньги поступили' : 'Оплата принята'); render(true);
        })),
      (() => { const ref = { id: s.id, saleId: s.id, assignedTo: s.createdBy, hasInvoice: s.hasInvoice, refs: s.orderId ? [s.orderId] : [] };
        return h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, btn(S.ui.photosOrder === s.id ? 'Скрыть накладные' : 'Накладные' + (s.hasInvoice ? ' ✓' : ''), async () => togglePhotos(ref), 'light'),
          S.ui.photosOrder === s.id && photosPanel(ref)); })(),
      isOwner() && btn('Удалить продажу', async () => {
        if (!asked('Удалить продажу и её оплаты? Коробки вернутся на склад.')) return;
        await B.deleteSale(s.id, hist.map((p) => p.id)); S.ui.openSale = null; render(true);
      }, 'danger')));
}
// ---------- QR банка для оплаты клиентом ----------
const qrPicker = h('input', { type: 'file', accept: 'image/*', style: 'display:none', id: 'qrpick', onchange: async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    toast('Сохраняю QR…');
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Не удалось открыть картинку')); i.src = url; });
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    let data = c.toDataURL('image/png'); if (data.length > 800000) data = c.toDataURL('image/jpeg', 0.92);
    if (data.length > 900000) throw new Error('Картинка слишком большая. Сделайте скриншот только QR-кода.');
    const old = S.d.settings.find((q) => q.id === 'payQr');
    await B.set('settings', 'payQr', { data, title: v('qrTitle', old?.title || '').trim(), updatedAt: Date.now() });
    toast('QR сохранён. Его увидят и работники.');
  } catch (err) { toast(err.message || String(err), true); }
} });
document.body.append(qrPicker);
function openQr() {
  const q = S.d.settings.find((x) => x.id === 'payQr');
  if (!q) { toast(isOwner() ? 'Сначала загрузите QR банка (кнопка ниже)' : 'Хозяин ещё не загрузил QR банка', true); return; }
  const box = h('div', { id: 'viewer', style: 'background:#fff;flex-direction:column;gap:14px', onclick: () => box.remove() },
    h('b', { style: 'color:#111;font-size:22px' }, q.title || 'Оплата по QR'),
    h('img', { src: q.data, style: 'width:min(92vw,68vh);background:#fff' }),
    h('span', { style: 'color:#666' }, 'Нажмите на экран, чтобы закрыть'));
  document.body.append(box);
}
function qrCard() {
  const q = S.d.settings.find((x) => x.id === 'payQr');
  return card(h('b', {}, 'Оплата по QR банка'),
    btn('Показать QR клиенту', async () => openQr()),
    isOwner() && h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
      field('Название банка (покажется над QR)', 'qrTitle', { def: q?.title || '' }),
      btn(q ? 'Заменить QR банка' : 'Загрузить QR банка', async () => qrPicker.click(), 'light'),
      h('span', { class: 'gray' }, 'Сделайте скриншот QR-кода для приёма платежей в приложении банка и загрузите его. Клиент наводит камеру банка на экран и платит. Поступление деньги вы отмечаете сами.')));
}
function viewSales() {
  const list = S.d.sales.filter((s) => S.ui.filter === 'all' || (s.debt > 0 && !s.transfer));
  return h('div', {}, h('h1', {}, 'Продажи'),
    S.ui.adding === 'sale' ? saleForm() : btn('+ Новая продажа', async () => startSale()),
    S.ui.adding !== 'sale' && qrCard(),
    chips([['all', 'Все'], ['debt', 'Только долги (без перечислений)']], S.ui.filter, (k) => { S.ui.filter = k; }),
    h('div', { class: 'grid' }, list.slice(0, S.ui.limit).map(saleCard)),
    list.length > S.ui.limit && btn('Показать ещё', async () => { S.ui.limit += 30; render(true); }, 'light'));
}

// ---------- Безнал (перечисления по договору) ----------
function viewTransfers() {
  const all = S.d.sales.filter((s) => s.transfer), f = S.ui.tfilter || 'wait';
  const list = f === 'all' ? all : f === 'paid' ? all.filter((s) => s.debt <= 0) : all.filter((s) => s.debt > 0);
  const waiting = all.filter((s) => s.debt > 0);
  return h('div', {}, h('h1', {}, 'Перечисления'),
    h('div', { class: 'hero' }, h('small', {}, 'Ждём поступления на счёт'), h('b', {}, money(S.d.totalPending)), h('span', {}, `Не поступило: ${waiting.length} шт.`)),
    btn('+ Продажа по перечислению', async () => { startSale(); S.draft.sKind = 'transfer'; S.tab = 'sales'; render(true); }),
    chips([['wait', 'Не поступили'], ['paid', 'Поступили'], ['all', 'Все']], f, (k) => { S.ui.tfilter = k; }),
    list.length ? h('div', { class: 'grid' }, list.map(saleCard)) : h('p', { class: 'gray' }, 'Здесь пока пусто.'));
}

// ---------- Заказы ----------
const when = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function waLink(o, phone) {
  const text = `Новый заказ!\nКлиент: ${o.clientName}\nТел.: ${o.phone}\nАдрес: ${o.address}\nКоробок: ${o.boxes}\nНа дату: ${showDate(o.dueOn)}${o.note ? '\n' + o.note : ''}`;
  return `https://wa.me/${String(phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}
const linkBtn = (text, href) => h('a', { class: 'btn light', href, target: '_blank', rel: 'noopener', style: 'text-align:center;text-decoration:none' }, text);
function orderForm() {
  const d = S.d, workers = d.users.filter((u) => u.role === 'worker');
  const sel = v('oWorker', workers[0]?.id || '');
  return card(clientPicker('o'), field('Сколько коробок', 'oBoxes', { mode: 'numeric' }), field('На какую дату', 'oDate', { def: today() }),
    field('Заметка (необязательно)', 'oNote'),
    h('label', { class: 'f' }, h('span', {}, 'Кому передать'),
      h('select', { onchange: (e) => { S.draft.oWorker = e.target.value; } }, workers.length ? workers.map((u) => h('option', { value: u.id, selected: u.id === sel }, u.name)) : h('option', {}, 'Нет работников'))),
    btn('Сохранить заказ', async () => {
      const c = d.clients.find((x) => x.id === v('oClient')), boxes = num(v('oBoxes'));
      if (!c) throw new Error('Выберите клиента (новый добавляется в разделе «Клиенты»)');
      if (!Number.isInteger(boxes) || boxes < 1) throw new Error('Введите количество коробок');
      if (!sel) throw new Error('Сначала работник должен зарегистрироваться, а вы дать ему доступ в разделе «Люди»');
      await B.add('orders', { clientId: c.id, clientName: c.name, phone: c.phone, address: c.address, boxes, dueOn: toIso(v('oDate', today())),
        note: v('oNote').trim(), assignedTo: sel, status: 'new', pushed: false });
      clearDraft('o'); S.ui.adding = null; toast('Заказ сохранён. Можно отправить в WhatsApp.'); render(true);
    }), btn('Отмена', async () => { clearDraft('o'); S.ui.adding = null; render(true); }, 'light'));
}
// ---- накладные (фото) ----
// Фото сжимается на телефоне (до ~0,5 МБ) и хранится в базе: платный Firebase Storage не нужен.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Не удалось открыть фото')); i.src = url; });
    const base = Math.max(img.naturalWidth, img.naturalHeight);
    for (const side of [1600, 1200, 900]) {
      const k = Math.min(1, side / base), canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.72, 0.6, 0.5]) { const data = canvas.toDataURL('image/jpeg', q); if (data.length <= 600000) return data; }
    }
    throw new Error('Фото слишком большое, сделайте снимок ближе или проще');
  } finally { URL.revokeObjectURL(url); }
}
async function onInvoiceFile(e) {
  const file = e.target.files[0], o = S.photoTarget; e.target.value = '';
  if (!file || !o) return;
  try {
    toast('Сжимаю фото…');
    const data = await shrink(file);
    if (o.draft) { (S.draft.sPhotos = S.draft.sPhotos || []).push(data); toast('Накладная добавлена. Можно сфотографировать следующую страницу'); render(true); return; }
    await B.add('orderPhotos', { orderId: o.id, assignedTo: o.assignedTo, data, kind: 'invoice' });
    if (!o.hasInvoice) {
      if (o.saleId) { if (isOwner()) await B.update('sales', o.saleId, { hasInvoice: true }); }
      else await B.update('orders', o.id, { hasInvoice: true });
      o.hasInvoice = true;
    }
    toast('Накладная прикреплена. Можно сфотографировать следующую страницу');
  } catch (err) { toast(err.message || String(err), true); }
}
// камера открывается сразу (capture), галерея — отдельной кнопкой
const picker = h('input', { type: 'file', accept: 'image/*', style: 'display:none', id: 'filepick', onchange: onInvoiceFile });
const pickerCam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none', id: 'filecam', onchange: onInvoiceFile });
document.body.append(picker, pickerCam);
function openViewer(src) {
  const v = h('div', { id: 'viewer', onclick: () => v.remove() }, h('img', { src }));
  document.body.append(v);
}
function togglePhotos(o) {
  S.photoUnsub && S.photoUnsub(); S.photoUnsub = null; S.photoRows = null;
  if (S.ui.photosOrder === o.id) { S.ui.photosOrder = null; render(true); return; }
  S.ui.photosOrder = o.id;
  // у продажи фото могут лежать и под номером заказа, и под номером продажи
  const refs = [...new Set([o.id, ...(o.refs || [])])], got = {}, offs = [];
  const push = () => { S.photoRows = Object.values(got).flat().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); render(); };
  for (const ref of refs) {
    got[ref] = null;
    const wheres = isOwner() ? [['orderId', ref]] : [['orderId', ref], ['assignedTo', S.user.uid]];
    offs.push(B.subscribe('orderPhotos', (rows) => { got[ref] = rows; if (Object.values(got).every((x) => x)) push(); },
      { wheres, onError: (c, e) => { got[ref] = []; toast('Не удалось загрузить фото: ' + e.message, true); if (Object.values(got).every((x) => x)) push(); } }));
  }
  S.photoUnsub = () => offs.forEach((f) => f());
  render(true);
}
function photosPanel(o) {
  const rows = S.photoRows;
  return h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
    btn('Сфотографировать накладную', async () => { S.photoTarget = o; pickerCam.click(); }),
    btn('Выбрать из галереи', async () => { S.photoTarget = o; picker.click(); }, 'light'),
    rows === null ? h('span', { class: 'gray' }, 'Загрузка…') : rows.length === 0 ? h('span', { class: 'gray' }, 'Накладных пока нет.')
      : h('div', { class: 'thumbs' }, rows.map((p) => h('div', {}, h('img', { src: p.data, onclick: () => openViewer(p.data) }),
        isOwner() && btn('Удалить', async () => { if (asked('Удалить это фото?')) await B.remove('orderPhotos', p.id); }, 'light')))));
}

function orderCard(o) {
  const worker = S.d.users.find((u) => u.id === o.assignedTo), open = o.status === 'new', tel = (o.phone || '').replace(/[^\d+]/g, '');
  return card(
    h('div', { class: 'row' }, h('span', { class: 'gray' }, `На ${showDate(o.dueOn)}`),
      h('span', { class: open ? 'red' : 'green' }, open ? 'Новый' : `✓ Отдал заказ${o.doneAt ? ' · ' + when(o.doneAt) : ''}`)),
    h('b', {}, o.clientName),
    h('div', { class: 'row' }, h('span', { class: 'gray' }, 'Телефон'), tel ? h('a', { class: 'tel', href: 'tel:' + tel }, o.phone) : h('span', { class: 'gray' }, 'номера нет')),
    h('div', { class: 'row' }, h('span', { class: 'gray' }, 'Адрес'), h('span', {}, o.address || '—')),
    o.address && h('div', { class: 'two' },
      h('a', { class: 'btn light', target: '_blank', rel: 'noopener', style: 'text-align:center;text-decoration:none', href: 'https://2gis.kg/bishkek/search/' + encodeURIComponent(o.address) }, '2ГИС'),
      h('a', { class: 'btn light', target: '_blank', rel: 'noopener', style: 'text-align:center;text-decoration:none', href: 'https://yandex.com/maps/?text=' + encodeURIComponent(o.address) }, 'Яндекс Карты')),
    h('span', { class: 'bold' }, `${o.boxes} кор.`), o.note && h('span', { class: 'gray' }, o.note),
    isOwner() && worker && h('span', { class: 'gray' }, `Работник: ${worker.name}`),
    o.hasInvoice && h('span', { class: 'green' }, '✓ Накладная приложена'),
    open && tel && h('a', { class: 'btn' + (isOwner() ? ' light' : ''), href: 'tel:' + tel, style: 'text-align:center;text-decoration:none' }, `Позвонить: ${o.phone}`),
    open && !isOwner() && btn('Оформить продажу', async () => { startSale(o); S.tab = 'sales'; render(true); window.scrollTo(0, 0); }),
    btn(S.ui.photosOrder === o.id ? 'Скрыть накладные' : 'Накладные' + (o.hasInvoice ? ' ✓' : ''), async () => togglePhotos(o), 'light'),
    S.ui.photosOrder === o.id && photosPanel(o),
    open && isOwner() && worker?.phone && linkBtn('Отправить в WhatsApp', waLink(o, worker.phone)),
    open && isOwner() && worker && !worker.phone && h('span', { class: 'gray' }, 'Чтобы отправлять в WhatsApp, впишите номер работника в разделе «Люди».'),
    open && btn('Отдал заказ', async () => { await B.update('orders', o.id, { status: 'done', doneAt: Date.now(), doneNotified: false }); toast('Отмечено: заказ отдан'); }, 'light'),
    isOwner() && btn('Удалить заказ', async () => { if (asked('Удалить заказ?')) await B.remove('orders', o.id); }, 'light'));
}
const PUSH = !DEMO && pushConfig && !String(pushConfig.vapidPublicKey || '').includes('ВАШ');
async function refreshPush() {
  if (!PUSH) return;
  S.push = await Push.pushState();
  if (S.push === 'on') { try { const sub = await Push.currentSubscription(); if (sub) await B.savePushSub(sub); } catch {} }
  render();
}
function pushCard() {
  if (DEMO) return card(h('b', {}, 'Уведомления'), h('span', { class: 'gray' }, 'В тестовом режиме недоступны. Включатся после подключения Firebase и сервера уведомлений (файл INSTRUKTSIYA-PUSH.txt).'));
  if (!PUSH) return null;
  const st = S.push;
  if (st === 'on') return card(row('Уведомления на этом телефоне', 'включены ✓', 'green'));
  if (st === 'needinstall') return card(h('b', {}, 'Уведомления'), h('span', { class: 'gray' }, 'Сначала добавьте программу на экран «Домой»: кнопка «Поделиться» → «На экран Домой», и откройте её оттуда.'));
  if (st === 'denied') return card(h('b', {}, 'Уведомления запрещены'), h('span', { class: 'gray' }, 'Включите: Настройки телефона → Уведомления → Azi&Co Угли.'));
  if (st === 'unsupported') return card(h('b', {}, 'Уведомления'), h('span', { class: 'gray' }, 'Этот телефон или браузер их не поддерживает (нужен iOS 16.4 и новее).'));
  if (!st) return null;
  return card(h('b', {}, 'Уведомления'), h('span', { class: 'gray' }, 'Получайте сообщение о заказах, даже когда программа закрыта.'),
    btn('Включить уведомления', async () => { await Push.enablePush(pushConfig.vapidPublicKey, B.savePushSub); await refreshPush(); toast('Уведомления включены'); }));
}
function viewOrders() {
  const cut = Date.now() - 864e5;
  const list = S.d.orders.filter((o) => !(o.status === 'done' && o.doneAt && o.doneAt < cut && S.d.sales.some((s) => s.orderId === o.id))).sort((a, b) => (a.status === 'new' ? 0 : 1) - (b.status === 'new' ? 0 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
  return h('div', {}, h('h1', {}, 'Заказы'), pushCard(),
    isOwner() && (S.ui.adding === 'order' ? orderForm() : btn('+ Новый заказ', async () => { clearDraft('o'); S.ui.adding = 'order'; render(true); })),
    list.length ? h('div', { class: 'grid' }, list.slice(0, S.ui.limit).map(orderCard)) : h('p', { class: 'gray' }, 'Заказов пока нет.'),
    list.length > S.ui.limit && btn('Показать ещё', async () => { S.ui.limit += 30; render(true); }, 'light'),
    !isOwner() && btn(DEMO ? 'Сбросить тестовые данные' : 'Выйти из аккаунта', () => B.signOut(), 'light'));
}

// ---------- Клиенты ----------
function clientForm(c) {
  const k = c ? 'e' : 'n';
  return card(field('Имя', k + 'Name', { def: c?.name }), field('Номер телефона', k + 'Phone', { def: c?.phone, mode: 'tel' }), field('Адрес', k + 'Addr', { def: c?.address }),
    h('span', { class: 'gray' }, 'Как клиент платит'),
    chips([['no', 'Наличные / в долг'], ['yes', 'По договору (перечисление)']], v(k + 'Contract', c?.contract ? 'yes' : 'no'), (x) => { S.draft[k + 'Contract'] = x; }),
    btn('Сохранить', async () => {
      const name = v(k + 'Name', c?.name || '').trim();
      if (!name) throw new Error('Введите имя');
      const rowData = { name, phone: v(k + 'Phone', c?.phone || '').trim(), address: v(k + 'Addr', c?.address || '').trim(), contract: v(k + 'Contract', c?.contract ? 'yes' : 'no') === 'yes' };
      if (c) await B.update('clients', c.id, rowData); else await B.add('clients', rowData);
      clearDraft(k); S.ui.adding = null; S.ui.editClient = null; render(true);
    }),
    btn('Отмена', async () => { clearDraft(k); S.ui.adding = null; S.ui.editClient = null; render(true); }, 'light'));
}
function viewClients() {
  const q = v('cq').toLowerCase();
  const list = S.d.clients.filter((c) => `${c.name} ${c.phone} ${c.address}`.toLowerCase().includes(q));
  return h('div', {}, h('h1', {}, 'Клиенты'),
    S.ui.adding === 'client' ? clientForm() : btn('+ Новый клиент', async () => { clearDraft('n'); S.ui.adding = 'client'; render(true); }),
    field('Поиск по имени, телефону, адресу', 'cq', { oninput: () => { clearTimeout(S.qt); S.qt = setTimeout(() => render(true), 300); } }),
    h('div', { style: 'height:10px' }),
    h('div', { class: 'grid' }, list.slice(0, 60).map((c) => {
      const open = S.ui.openClient === c.id;
      return card(h('div', { class: 'clickable', onclick: () => { S.ui.openClient = open ? null : c.id; S.ui.editClient = null; render(true); } },
        h('b', {}, c.name), c.contract && h('span', { class: 'gold' }, 'По договору (перечисление)'), h('span', { class: 'gray' }, `${c.phone}  ${c.address}`), c.debt > 0 && h('span', { class: 'red' }, `Долг: ${money(c.debt)}`), c.pending > 0 && h('span', { class: 'red' }, `Не поступило: ${money(c.pending)}`)),
        open && (S.ui.editClient === c.id ? clientForm(c) : h('div', {},
          S.d.sales.filter((s) => s.clientId === c.id).map((s) => h('div', {}, `${showDate(s.soldOn)}: ${s.boxes} кор., ${money(s.total)} — ${s.status}`)),
          c.phone && h('a', { class: 'btn', href: 'tel:' + c.phone.replace(/[^\d+]/g, ''), style: 'text-align:center;text-decoration:none' }, 'Позвонить'),
          btn('Изменить', async () => { clearDraft('e'); S.ui.editClient = c.id; render(true); }, 'light'))));
    })));
}

// ---------- Фуры ----------
const KINDS = [['coal', 'Закуп угля в России'], ['logistics', 'Логистика: фура, доставка'], ['unload', 'Разгрузка: оплата работникам'], ['tax', 'Налоги'], ['other', 'Прочие расходы по закупу']];
const KIND_NAME = Object.fromEntries(KINDS);
const COSTS = [['coalRub', 'Закуп в России по счёту, ₽ (если известно)'], ['taxPlan', 'Налог всего, сом (если известно)']];
const costFields = (p, base) => COSTS.map(([k, label]) => field(label, p + k, { mode: 'decimal', def: base && base[k] ? String(base[k]) : '' }));
const costValues = (p, base) => Object.fromEntries(COSTS.map(([k]) => [k, num(v(p + k, base && base[k] ? String(base[k]) : ''))]));
function printLabels(t, from, to) {
  if (!window.qrcode) throw new Error('Печать QR не загрузилась. Один раз откройте программу при интернете.');
  const svg = (text) => {
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(); let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c} ${r}h1v1h-1z`;
    return `<svg viewBox="-1 -1 ${n + 2} ${n + 2}" shape-rendering="crispEdges"><rect x="-1" y="-1" width="${n + 2}" height="${n + 2}" fill="#fff"/><path d="${p}"/></svg>`;
  };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let html = '';
  for (let a = from; a <= to; a += 21) {
    html += '<div class="sheet">';
    for (let n = a; n < a + 21 && n <= to; n++) html += `<div class="lab">${svg(boxCode(t.id, n))}<div><b>Azi&amp;Co Угли</b><br>${esc(t.name)}<em>№ ${n}</em></div></div>`;
    html += '</div>';
  }
  document.getElementById('print').innerHTML = html;
  setTimeout(() => window.print(), 100);
}
function labelsForm(t) {
  return h('div', {}, field('С коробки №', 'lFrom', { def: '1', mode: 'numeric' }), field('По коробку №', 'lTo', { def: String(Math.min(t.boxes, 210)), mode: 'numeric' }),
    btn('Печать', async () => {
      const a = num(v('lFrom', '1')), b = num(v('lTo', String(Math.min(t.boxes, 210))));
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > t.boxes) throw new Error(`Номера должны быть от 1 до ${t.boxes}`);
      if (b - a >= 210) throw new Error('За один раз не больше 210 наклеек');
      printLabels(t, a, b);
    }), btn('Закрыть', async () => { S.ui.labels = null; render(true); }, 'light'));
}
function payRow(p, text) {
  return h('div', { class: 'row' }, h('span', {}, text), h('button', { class: 'chip', type: 'button', title: 'Удалить', style: 'flex:none', onclick: async () => { if (asked('Удалить эту запись?')) await B.remove('truckPayments', p.id); } }, '✕'));
}
const HINT = { logistics: 'Заметка (например: перевозчик, номер фуры)', unload: 'Заметка (кому заплатили)', tax: 'Заметка (например: таможня, НДС)', other: 'Заметка (что за расход)' };
// Один раздел внутри закупа: закуп угля (в рублях) или обычные расходы в сомах.
function kindBlock(t, kind) {
  const f = S.ui.buyForm, open = f === t.id + ':' + kind, mine = t.pays.filter((p) => p.kind === kind);
  const title = h('b', { style: 'margin-top:8px' }, KIND_NAME[kind]);
  const addBtn = btn(kind === 'coal' ? '+ Оплата поставщику (рубли)' : `+ Добавить: ${KIND_NAME[kind].split(':')[0].toLowerCase()}`, async () => { clearDraft('pp_'); S.ui.buyForm = t.id + ':' + kind; render(true); }, 'light');
  const cancel = btn('Отмена', async () => { clearDraft('pp_'); S.ui.buyForm = null; render(true); }, 'light');
  const done = (msg) => { clearDraft('pp_'); S.ui.buyForm = null; toast(msg); render(true); };
  if (kind === 'coal') {
    const coalRate = String(S.rate?.v || t.avgRate || '');
    const somEl = h('b', {}, '');
    const recalc = () => { let s = 0; try { s = num(v('pp_rub')) * num(v('pp_rate', coalRate)); } catch {} somEl.textContent = money(s); };
    return h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, title,
      t.coalRub > 0 && row('Всего по счёту', `${fx(t.coalRub)} ₽`),
      row('Оплачено всего', `${fx(t.coalRubPaid)} ₽ = ${money(t.coalSomPaid)}`),
      t.coalRubPaid > 0 && row('  из них перечислением с банка', `${fx(t.bankRubPaid)} ₽`), t.coalRubPaid > 0 && row('  из них наличными заводу', `${fx(t.cashRubPaid)} ₽`),
      t.avgRate > 0 && row('Средний курс', `${fx(t.avgRate)} сом за 1 ₽`),
      t.coalRub > 0 && row('Осталось оплатить', `${fx(t.coalRubLeft)} ₽`, t.coalRubLeft > 0 ? 'red' : 'green'),
      t.legacyCoal > 0 && row('Внесено раньше (в сомах)', money(t.legacyCoal)),
      mine.map((p) => payRow(p, `${showDate(p.paidOn)}: ${p.method === 'cash' ? 'наличные' : 'банк'} ${fx(p.rub)} ₽ × ${fx(p.rate)} = ${money(p.som)}${p.note ? ' · ' + p.note : ''}`)),
      open ? h('div', {}, field('Дата', 'pp_date', { def: today() }),
        h('span', { class: 'gray' }, 'Как оплатили'), chips([['bank', 'Перечисление с банка'], ['cash', 'Наличные заводу']], v('pp_method', 'bank'), (k) => { S.draft.pp_method = k; }),
        field('Сколько рублей', 'pp_rub', { mode: 'decimal', oninput: recalc }),
        t.coalRubLeft > 0 && btn(`Вписать остаток: ${fx(t.coalRubLeft)} ₽`, async () => { S.draft.pp_rub = String(t.coalRubLeft); render(true); }, 'light'),
        field('Курс: сколько сом за 1 рубль (по которому поменяли)', 'pp_rate', { mode: 'decimal', def: coalRate, oninput: recalc }),
        h('div', { class: 'row' }, h('span', { class: 'gray' }, 'Это в сомах'), somEl),
        field('Заметка (необязательно)', 'pp_note'),
        btn('Записать оплату', async () => {
          const x = planBuyPayment({ kind: 'coal', rub: num(v('pp_rub')), rate: num(v('pp_rate', coalRate)) });
          await B.add('truckPayments', { truckId: t.id, kind: 'coal', method: v('pp_method', 'bank'), paidOn: toIso(v('pp_date', today())), ...x, note: v('pp_note').trim() });
          done('Оплата записана');
        }), cancel) : addBtn);
  }
  const legacy = kind === 'logistics' ? t.legacyTransport : kind === 'tax' ? t.legacyTax : kind === 'other' ? t.legacyOther : 0;
  const total = r2(mine.reduce((s, p) => s + Number(p.som), 0) + legacy);
  return h('div', { style: 'display:flex;flex-direction:column;gap:8px' }, title,
    row('Всего', money(total)),
    kind === 'tax' && t.taxPlan > 0 && row('Налог по плану / осталось', `${money(t.taxPlan)} / ${money(Math.max(0, t.taxLeft))}`, t.taxLeft > 0 ? 'red' : 'green'),
    legacy > 0 && row('Внесено раньше', money(legacy)),
    mine.map((p) => payRow(p, `${showDate(p.paidOn)}: ${money(p.som)}${p.note ? ' · ' + p.note : ''}`)),
    open ? h('div', {}, field('Дата', 'pp_date', { def: today() }), field('Сумма, сом', 'pp_som', { mode: 'decimal' }), field(HINT[kind], 'pp_note'),
      btn('Записать', async () => {
        const x = planBuyPayment({ kind, som: num(v('pp_som')) });
        await B.add('truckPayments', { truckId: t.id, kind, paidOn: toIso(v('pp_date', today())), ...x, note: v('pp_note').trim() });
        done('Записано. Это попало и в раздел «Расходы» → «Закуп».');
      }), cancel) : addBtn);
}
function truckDetail(t) {
  const editing = S.ui.editCosts === t.id;
  return h('div', {},
    btn('‹ Все закупы', async () => { S.ui.openTruck = null; S.ui.labels = null; S.ui.buyForm = null; render(true); window.scrollTo(0, 0); }, 'light'),
    h('h1', {}, t.name), h('span', { class: 'gray' }, `Приехала ${showDate(t.arrivedOn)}`),
    h('div', { style: 'display:flex;flex-direction:column;gap:12px;margin-top:10px' },
      card(h('b', {}, 'Склад'), row('Привезли', `${t.boxes} кор.`), row('Ушло', `${t.sold} кор.`), row('Осталось', `${t.left} кор.`, t.left < 0 ? 'red' : ''),
        t.finished ? h('span', { class: 'green' }, `Товар закончился${t.lastSaleOn ? ' ' + showDate(t.lastSaleOn) : ''}`) : h('span', { class: 'gray' }, 'Товар ещё в наличии'),
        row('QR-кодов нужно напечатать', `${t.boxes} шт.`),
        S.ui.labels === t.id ? labelsForm(t) : btn('Напечатать QR-коды', async () => { clearDraft('l'); S.ui.labels = t.id; render(true); }, 'light')),
      card(h('b', {}, 'Во сколько обошёлся закуп'), ...KINDS.map(([k, label]) => row(label.split(':')[0], money(k === 'coal' ? t.coal : k === 'logistics' ? t.transport : k === 'unload' ? t.unload : k === 'tax' ? t.tax : t.other))),
        row('Всего потрачено', money(t.cost)), row('На одну коробку', money(t.perBox)), row('Продано на сумму', money(t.revenue)),
        row('Из них ещё в долг', money(t.debt)), t.pending > 0 && row('Не поступило по перечислениям', money(t.pending), 'red'),
        row(t.finished ? 'Итоговая прибыль' : 'Прибыль сейчас', money(t.profit), t.profit >= 0 ? 'green' : 'red'),
        !t.finished && t.left > 0 && h('span', { class: 'gray' }, 'Пока не весь товар продан, минус — это нормально.')),
      card(...KINDS.map(([k]) => kindBlock(t, k))),
      card(h('b', {}, 'Кому продали из этого закупа'), ...(S.d.sales.filter((s) => s.truckId === t.id).length ? S.d.sales.filter((s) => s.truckId === t.id).map((s) => h('div', { class: 'row' }, h('span', {}, `${showDate(s.soldOn)} · ${S.d.clients.find((c) => c.id === s.clientId)?.name || '—'} · ${s.boxes} кор.`), h('span', { class: s.debt > 0 ? 'red' : 'green' }, s.transfer && s.debt > 0 ? 'ждём' : money(s.total)))) : [h('span', { class: 'gray' }, 'Продаж пока нет.')])),
      card(editing ? h('div', {}, costFields('c_', t), btn('Сохранить', async () => { await B.saveCosts(t.id, costValues('c_', t)); S.ui.editCosts = null; clearDraft('c_'); render(true); }),
          btn('Отмена', async () => { S.ui.editCosts = null; render(true); }, 'light'))
        : btn('Изменить общие суммы (по счёту, налог)', async () => { clearDraft('c_'); S.ui.editCosts = t.id; render(true); }, 'light'),
        btn('Удалить закуп', async () => {
          if (t.sold) throw new Error('Из этого закупа уже есть продажи. Сначала удалите их.');
          if (!asked(`Удалить «${t.name}» вместе с записями расходов?`)) return;
          await B.deleteTruck(t.id, t.pays.map((p) => p.id)); S.ui.openTruck = null; S.ui.editCosts = null; render(true);
        }, 'danger'))));
}
function truckCard(t) {
  return card(h('div', { class: 'clickable', onclick: () => { S.ui.openTruck = t.id; render(true); window.scrollTo(0, 0); } },
    h('div', { class: 'row' }, h('b', {}, t.name), h('span', { class: t.finished ? 'green' : 'gold' }, t.finished ? 'Распродан' : 'В наличии')),
    h('span', { class: 'gray' }, `Приехала ${showDate(t.arrivedOn)}`),
    row('Осталось', `${t.left} из ${t.boxes} кор.`), row('Потрачено на закуп', money(t.cost)),
    row(t.finished ? 'Итоговая прибыль' : 'Прибыль сейчас', money(t.profit), t.profit >= 0 ? 'green' : 'red'),
    h('span', { class: 'gold' }, 'Открыть › всё про закуп')));
}
function viewTrucks() {
  const open = S.d.trucks.find((t) => t.id === S.ui.openTruck);
  if (open) return truckDetail(open);
  const form = card(field('Название папки (впишите сами, например: Фура декабрь 1)', 'tName'), h('div', { class: 'row' }, h('span', { class: 'gray' }, 'Дата прихода'), h('b', {}, today() + ' (запишется сама и не меняется)')),
    field('Сколько коробок привезли (столько QR-кодов печатать)', 'tBoxes', { mode: 'numeric' }),
    field('Закуп в России по счёту, ₽ (если известно)', 't_coalRub', { mode: 'decimal' }),
    field('Логистика: за сколько привезла фура, сом', 't_log', { mode: 'decimal' }),
    field('Разгрузка: сколько заплатили работникам, сом', 't_unload', { mode: 'decimal' }),
    field('Налог всего, сом (если известно)', 't_taxPlan', { mode: 'decimal' }),
    h('span', { class: 'gray' }, 'Оплаты за уголь в рублях и налоги по частям добавите внутри закупа.'),
    btn('Сохранить закуп', async () => {
      const boxes = num(v('tBoxes')), name = v('tName').trim();
      if (!name) throw new Error('Впишите название закупа');
      if (!Number.isInteger(boxes) || boxes < 1) throw new Error('Введите количество коробок');
      const date = toIso(today()), entries = [];
      for (const [key, kind] of [['t_log', 'logistics'], ['t_unload', 'unload']]) { const som = num(v(key)); if (som > 0) entries.push({ kind, som, paidOn: date, note: '' }); }
      await B.createTruck({ name, arrivedOn: date, boxes, costs: { coalRub: num(v('t_coalRub')), taxPlan: num(v('t_taxPlan')) }, entries });
      clearDraft('t'); S.ui.adding = null; render(true);
    }), btn('Отмена', async () => { clearDraft('t'); S.ui.adding = null; render(true); }, 'light'));
  return h('div', {}, h('h1', {}, 'Закуп из России'), isOwner() && rateCard(),
    isOwner() && (S.ui.adding === 'truck' ? form : btn('+ Новый закуп (приехала фура)', async () => { clearDraft('t'); S.ui.adding = 'truck'; render(true); })),
    h('div', { class: 'grid' }, [...S.d.trucks].reverse().map(truckCard)));
}

// ---------- Расходы ----------
// ---------- Зарплата работника по месяцам ----------
function viewMySalary() {
  const me = S.user.uid, periods = S.d.salaryPeriods.filter((p) => p.workerId === me);
  const open = periods.find((p) => !p.closed), closed = periods.filter((p) => p.closed).reverse();
  const hist = (p) => p.pays.length ? [...p.pays].sort((a, b) => (b.spentOn || '').localeCompare(a.spentOn || '')).map((e) => row(showDate(e.spentOn) + (e.note ? ' · ' + e.note : ''), money(e.amount))) : [h('span', { class: 'gray' }, 'Выдач пока не было.')];
  return h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, h('h1', {}, 'Моя зарплата'),
    open ? card(h('b', {}, monthName(open.month)), row('Зарплата', money(open.amount)), row('Взято', money(open.paid)), row('Осталось получить', money(open.left), 'green'),
      h('b', { style: 'margin-top:6px' }, 'Что я брал'), ...hist(open))
      : card(h('span', { class: 'gray' }, 'Зарплата за текущий месяц ещё не открыта хозяином.')),
    closed.map((p) => card(h('div', { class: 'row' }, h('b', {}, monthName(p.month)), h('span', { class: 'green' }, `✓ ${money(p.amount)}`)), ...hist(p))),
    h('span', { class: 'gray' }, 'Раздел только для просмотра. Изменить может хозяин.'));
}
function salaryPanel(wsel) {
  const d = S.d, w = d.users.find((u) => u.id === wsel);
  if (!w) return card(h('span', { class: 'gray' }, 'Сначала выберите работника.'));
  const periods = d.salaryPeriods.filter((p) => p.workerId === wsel);
  const open = periods.find((p) => !p.closed), closed = periods.filter((p) => p.closed).reverse();
  const history = (p) => p.pays.length ? p.pays.map((e) => h('div', { class: 'row' }, h('span', {}, `${showDate(e.spentOn)}: ${money(e.amount)}${e.note ? ' · ' + e.note : ''}`),
    isOwner() && h('button', { class: 'chip', type: 'button', style: 'flex:none', onclick: async () => { if (asked('Удалить эту выдачу?')) await B.remove('expenses', e.id); } }, '✕'))) : [h('span', { class: 'gray' }, 'Выдач пока не было.')];
  const openForm = () => card(h('b', {}, `${w.name}: открыть зарплату`),
    field('Зарплата в месяц, сом', 'ss_amount', { mode: 'decimal' }), field('Дата, когда работник пришёл (с этого дня идёт зарплата)', 'ss_start', { def: today() }),
    h('span', { class: 'gray' }, 'Выдаёте деньги частями: каждая выдача вычитается из зарплаты. Когда выдано всё, месяц закроется, а следующий откроется сам. Жильё и еда сюда не входят: они в разделе «Жильё и еда работников».'),
    btn('Открыть зарплату', async () => {
      const amount = num(v('ss_amount')); if (!(amount > 0)) throw new Error('Введите зарплату в месяц');
      const iso = toIso(v('ss_start', today())), month = iso.slice(0, 7);
      await B.set('salaryPeriods', `${wsel}_${month}`, { workerId: wsel, month, amount, startDate: iso });
      clearDraft('ss_'); toast(`Открыт: ${monthName(month)}`); render(true);
    }));
  const cur = open ? card(h('b', {}, `${monthName(open.month)} · ${w.name}`), h('span', { class: 'gold' }, 'Открыт'),
    row('С даты', showDate(open.startDate)), row('Зарплата', money(open.amount)), row('Выдано', money(open.paid)), row('Осталось выдать', money(open.left), 'red'),
    h('b', { style: 'margin-top:6px' }, 'История выдач'), ...history(open),
    h('b', { style: 'margin-top:6px' }, 'Выдать работнику'),
    field('Дата', 'ss_date', { def: today() }), field('Сумма, сом', 'ss_pay', { mode: 'decimal' }), field('На что взял', 'ss_note'),
    btn('Выдать', async () => {
      const amount = num(v('ss_pay')), plan = planSalary(S.d, wsel, amount), iso = toIso(v('ss_date', today()));
      for (const c of plan.creates) await B.set('salaryPeriods', c.id, { workerId: c.workerId, month: c.month, amount: c.amount, startDate: c.startDate });
      for (const p of plan.parts) await B.add('expenses', { spentOn: iso, category: 'salary', amount: p.amount, note: v('ss_note').trim(), workerId: wsel, salaryId: p.periodId });
      clearDraft('ss_');
      toast(plan.closedMonths.length ? `Выдано. ${monthName(plan.closedMonths[0])} закрыт, открыт следующий месяц.` : 'Выдано. Записано в историю.'); render(true);
    }),
    h('span', { class: 'gray', style: 'margin-top:6px' }, 'Ошиблись в сумме зарплаты за месяц?'),
    field('Новая сумма зарплаты, сом', 'ss_edit', { mode: 'decimal' }),
    btn('Изменить сумму зарплаты', async () => {
      const x = num(v('ss_edit')); if (!(x > 0)) throw new Error('Введите сумму');
      await B.update('salaryPeriods', open.id, { amount: x }); clearDraft('ss_edit'); toast('Сумма изменена'); render(true);
    }, 'light'))
    : openForm();
  return h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, cur,
    closed.map((p) => card(h('div', { class: 'row' }, h('b', {}, `${monthName(p.month)}`), h('span', { class: 'green' }, `✓ закрыт · ${money(p.amount)}`)),
      h('span', { class: 'gray' }, `С даты ${showDate(p.startDate)}`), ...history(p))));
}
function expensesFromBuying(chipsRow) {
  const n = new Date(), month = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  const all = [...(S.d.truckPayments || [])].sort((a, b) => (b.paidOn || '').localeCompare(a.paidOn || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const inMonth = all.filter((p) => (p.paidOn || '').startsWith(month));
  const by = (k) => r2(inMonth.filter((p) => p.kind === k).reduce((s, p) => s + Number(p.som), 0));
  return h('div', {}, h('h1', {}, 'Расходы'), chipsRow,
    card(h('b', {}, 'За этот месяц по закупам'), ...KINDS.map(([k, label]) => row(label.split(':')[0], money(by(k)))), row('Всего', money(inMonth.reduce((s, p) => s + Number(p.som), 0))),
      h('span', { class: 'gray' }, 'Эти записи сделаны внутри закупов и уже входят в себестоимость, поэтому второй раз в прибыль не вычитаются.')),
    h('div', { class: 'grid' }, all.slice(0, S.ui.limit).map((p) => { const t = S.d.trucks.find((x) => x.id === p.truckId);
      return card(row(showDate(p.paidOn), money(p.som)), h('span', {}, `${KIND_NAME[p.kind] || p.kind} · ${t?.name || ''}`), p.kind === 'coal' && h('span', { class: 'gray' }, `${fx(p.rub)} ₽ × ${fx(p.rate)}`), p.note && h('span', { class: 'gray' }, p.note)); })),
    all.length > S.ui.limit && btn('Показать ещё', async () => { S.ui.limit += 30; render(true); }, 'light'));
}
function viewExpenses() {
  const groups = Object.entries(GROUPS).filter(([, g]) => isOwner() || !g.ownerOnly);
  if (S.ui.group !== 'zakup' && !groups.some(([k]) => k === S.ui.group)) S.ui.group = 'car';
  const chipsRow = chips([...groups.map(([k, g]) => [k, g.label]), ['zakup', 'Закуп']], S.ui.group, (k) => { S.ui.group = k; if (GROUPS[k]) S.draft.eCat = GROUPS[k].keys[0]; });
  if (S.ui.group === 'zakup') return expensesFromBuying(chipsRow);

  const keys = GROUPS[S.ui.group].keys, cat = keys.includes(v('eCat')) ? v('eCat') : keys[0];
  const list = S.d.expenses.filter((e) => keys.includes(e.category)).sort((a, b) => b.spentOn.localeCompare(a.spentOn) || (b.createdAt || 0) - (a.createdAt || 0));
  const n = new Date(), month = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  const inMonth = list.filter((e) => e.spentOn.startsWith(month));
  const workers = S.d.users.filter((u) => u.role === 'worker'), wsel = v('eWorker', workers[0]?.id || '');
  const workerSelect = GROUPS[S.ui.group].worker && (workers.length
    ? h('label', { class: 'f' }, h('span', {}, 'На кого'), h('select', { onchange: (e) => { S.draft.eWorker = e.target.value; render(true); } }, workers.map((u) => h('option', { value: u.id, selected: u.id === wsel }, u.name))))
    : h('span', { class: 'gray' }, 'Работников пока нет: пусть зарегистрируется, а вы дадите доступ в разделе «Люди».'));
  const catChips = keys.length > 1 ? chips(keys.map((k) => [k, CATEGORIES[k]]), cat, (c) => { S.draft.eCat = c; }) : h('b', {}, GROUPS[S.ui.group].label);
  const salaryMode = GROUPS[S.ui.group].worker && cat === 'salary';
  return h('div', {}, h('h1', {}, 'Расходы'), chipsRow,
    salaryMode ? h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, card(catChips, workerSelect), salaryPanel(wsel))
    : card(catChips,
      field('Дата', 'eDate', { def: today() }), field('Сумма, сом', 'eAmount', { mode: 'decimal' }),
      workerSelect,
      cat === 'fuel' && field('Сколько залили, литров', 'eLiters', { mode: 'decimal' }),
      field(cat === 'tax' ? 'Заметка (за что налог, какая часть)' : 'Заметка (кому, что купили)', 'eNote'),
      btn('Записать расход', async () => {
        const amount = num(v('eAmount')); if (!amount) throw new Error('Введите сумму');
        const liters = cat === 'fuel' ? num(v('eLiters')) : 0;
        if (GROUPS[S.ui.group].worker && !wsel) throw new Error('Сначала выберите работника');
        await B.add('expenses', { spentOn: toIso(v('eDate', today())), category: cat, amount, note: v('eNote').trim(), ...(liters ? { liters } : {}), ...(GROUPS[S.ui.group].worker ? { workerId: wsel } : {}) });
        clearDraft('e'); toast('Записано'); render(true);
      })),
    card(row('За этот месяц', money(inMonth.reduce((s, e) => s + Number(e.amount), 0))),
      S.ui.group === 'car' && row('Залито топлива', `${r2(inMonth.reduce((s, e) => s + Number(e.liters || 0), 0))} л`)),
    !salaryMode && h('div', { class: 'grid' }, list.slice(0, S.ui.limit).map((e) => card(
      row(showDate(e.spentOn), money(e.amount)), h('span', {}, `${CATEGORIES[e.category]}${e.liters ? `, ${Number(e.liters)} л` : ''}${e.workerId ? ' — ' + (S.d.users.find((u) => u.id === e.workerId)?.name || 'работник') : ''}`), e.note && h('span', { class: 'gray' }, e.note),
      isOwner() && btn('Удалить', async () => { if (asked('Удалить эту запись?')) await B.remove('expenses', e.id); }, 'light')))),
    !salaryMode && list.length > S.ui.limit && btn('Показать ещё', async () => { S.ui.limit += 30; render(true); }, 'light'));
}

// ---------- Люди ----------
function switchDemo(id) { B.switchUser(id); S.user = { uid: id }; S.tab = id === 'demo' ? 'home' : 'orders'; start(S.user); }
function viewStaff() {
  const ROLES = [['worker', 'Работник'], ['owner', 'Полный доступ'], ['pending', 'Нет доступа']];
  const n = new Date(), month = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  return h('div', {}, h('h1', {}, 'Работники'),
    h('div', { class: 'grid' }, S.d.users.filter((u) => u.id !== S.user.uid).map((u) => {
      const mine = S.d.expenses.filter((e) => e.workerId === u.id && e.spentOn.startsWith(month));
      const by = (k) => mine.filter((e) => e.category === k).reduce((s, e) => s + Number(e.amount), 0);
      return card(h('b', {}, u.name), u.role === 'worker' && h('div', { style: 'display:flex;flex-direction:column;gap:6px' },
          h('span', { class: 'gray' }, 'За этот месяц на него:'), row('Зарплата', money(by('salary'))), row('Жильё', money(by('housing'))), row('Еда', money(by('food'))),
          row('Всего', money(by('salary') + by('housing') + by('food')))),
        field('Телефон (для WhatsApp)', 'ph_' + u.id, { def: u.phone || '', mode: 'tel' }),
        btn('Сохранить номер', async () => { await B.update('users', u.id, { phone: v('ph_' + u.id, u.phone || '').trim() }); toast('Номер сохранён'); }, 'light'),
        chips(ROLES, u.role, (r) => { B.update('users', u.id, { role: r }); }),
        DEMO && u.role === 'worker' && btn('Посмотреть как работник', async () => switchDemo(u.id), 'light'));
    })),
    h('p', { class: 'gray' }, 'Работник открывает ссылку, регистрируется, а вы здесь даёте ему доступ.'),
    btn(DEMO ? 'Сбросить тестовые данные' : 'Выйти из аккаунта', async () => { await B.signOut(); }, 'light'));
}

function goTab(t) {
  const ok = isOwner() ? ['home', 'orders', 'sales', 'transfers', 'clients', 'trucks', 'expenses', 'staff'] : ['orders', 'sales', 'clients', 'mysalary'];
  if (S.role && ok.includes(t)) { S.tab = t; render(true); }
}
// ---------- подключение данных ----------
let unsubs = [], userUnsub = null;
const stop = () => { unsubs.forEach((u) => u()); unsubs = []; };
function onData(col, rows, pending) {
  if (col === 'orders') {
    const prev = S.orderState;
    S.orderState = new Map(rows.map((o) => [o.id, o.status]));
    if (prev) {
      if (!isOwner()) {                      // работнику: пришёл новый заказ
        const fresh = rows.filter((o) => o.status === 'new' && !prev.has(o.id));
        if (fresh.length) { toast(`Новый заказ: ${fresh[0].clientName}, ${fresh[0].address}, ${fresh[0].boxes} кор.`); beep(true); }
      } else {                               // хозяину: работник отдал заказ
        const done = rows.filter((o) => o.status === 'done' && prev.get(o.id) === 'new');
        if (done.length) { const w = S.d.users.find((u) => u.id === done[0].assignedTo); toast(`${w ? w.name : 'Работник'} отдал заказ: ${done[0].clientName}, ${done[0].boxes} кор.`); beep(true); }
      }
    }
  }
  S.raw[col] = rows; S.pending[col] = !!pending; S.d = build(S.raw); render();
  if (isOwner() && (col === 'orders' || col === 'sales')) cleanOrders();
}
// Завершённый заказ, по которому оформлена продажа, через сутки убирается сам. Всё остаётся в продаже: клиент, сумма, накладные.
function cleanOrders() {
  const cut = Date.now() - 864e5; S.cleaning ||= new Set();
  for (const o of S.d.orders) {
    if (o.status === 'done' && o.doneAt && o.doneAt < cut && !S.cleaning.has(o.id) && S.d.sales.some((s) => s.orderId === o.id)) {
      S.cleaning.add(o.id); B.remove('orders', o.id);
    }
  }
}
function startData() {
  stop();
  if (S.role !== 'owner' && S.role !== 'worker') return;
  const err = (col, e) => { S.dataError = e.code === 'permission-denied' ? 'Нет доступа к данным. Проверьте правила базы (инструкция, шаг 4).' : `Ошибка данных (${col}): ${e.message}`; render(); };
  const cols = isOwner() ? COLS : ['clients', 'trucks', 'sales', 'payments', 'orders', 'settings'];
  S.orderState = null;
  if (isOwner() && navigator.onLine && rateOld()) refreshRate(false);
  for (const col of cols) unsubs.push(B.subscribe(col, (rows, p) => { S.dataError = ''; onData(col, rows, p); },
    { where: col === 'orders' && !isOwner() ? ['assignedTo', S.user.uid] : null, onError: err }));
  if (!isOwner()) {   // работник видит только свою зарплату (только чтение)
    const me = S.user.uid;
    unsubs.push(B.subscribe('salaryPeriods', (rows, p) => { S.dataError = ''; onData('salaryPeriods', rows, p); }, { wheres: [['workerId', me]], onError: err }));
    unsubs.push(B.subscribe('expenses', (rows, p) => { S.dataError = ''; onData('expenses', rows, p); }, { wheres: [['workerId', me], ['category', 'salary']], onError: err }));
  }
}
function start(user) {
  userUnsub && userUnsub(); stop(); S.me = undefined; S.role = null;
  userUnsub = B.subscribeDoc('users', user.uid, (row) => {
    const role = row?.role || null;
    S.me = row;
    if (role !== S.role) { S.role = role; S.tab = role === 'worker' ? 'orders' : 'home'; startData(); if (role) { goTab(wantTab || ''); refreshPush(); } }
    render(true);
  }, (col, e) => { S.me = null; S.dataError = 'Нет связи с базой: ' + e.message; render(true); });
}
B.onAuth((user) => {
  S.user = user;
  if (user) start(user); else { userUnsub && userUnsub(); userUnsub = null; stop(); S.me = undefined; S.role = null; S.raw = Object.fromEntries(COLS.map((c) => [c, []])); S.d = build(S.raw); render(true); }
});
render(true);
