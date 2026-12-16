// Все расчёты и правила программы. Здесь нет ни Firebase, ни экрана — только логика.
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const sum = (list, f) => list.reduce((s, x) => s + Number(f(x) || 0), 0);
export const r2 = (n) => Math.round(n * 100) / 100;

export const money = (n) => {
  const [int, dec] = Math.abs(r2(Number(n))).toFixed(2).split('.');
  return (Number(n) < 0 ? '−' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (dec === '00' ? '' : ',' + dec) + ' сом';
};
export const num = (text) => {
  const t = String(text ?? '').replace(/\s/g, '').replace(',', '.');
  if (t === '') return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw new Error('Неправильное число: ' + text);
  return n;
};
const pad = (n) => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
export const showDate = (iso) => String(iso).split('-').reverse().join('.');
export const toIso = (text) => {
  const m = /^(\d{1,2})[.\/,-](\d{1,2})[.\/,-](\d{4})$/.exec(String(text).trim());
  const d = m && new Date(+m[3], +m[2] - 1, +m[1]);
  if (!d || d.getDate() !== +m[1] || d.getMonth() !== +m[2] - 1) throw new Error('Дата должна быть так: 09.12.2026');
  return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
};

export const CATEGORIES = {
  fuel: 'Топливо', oil: 'Масло', parts: 'Запчасти', supplies: 'Расходники',
  tape: 'Скотч', meals: 'Обеды', purchase: 'Прочие покупки',
  salary: 'Зарплата', housing: 'Жильё (аренда)', food: 'Еда', accountant: 'ЗП бухгалтера',
  rent: 'Аренда склада', tax: 'Налог', other: 'Другое',
};
export const GROUPS = {
  car: { label: 'Машина', keys: ['fuel', 'oil', 'parts', 'supplies'] },
  buy: { label: 'Покупки', keys: ['tape', 'meals', 'purchase', 'other'] },
  people: { label: 'ЗП работника', keys: ['salary'], worker: true },
  living: { label: 'Жильё и еда работников', keys: ['housing', 'food'], worker: true },
  accountant: { label: 'ЗП бухгалтера', keys: ['accountant'] },
  rent: { label: 'Аренда склада', keys: ['rent'] },
  tax: { label: 'Налог', keys: ['tax'] },
};

// Из «сырых» данных считаем остатки, долги и прибыль. Ничего не хранится счётчиками:
// так записи можно делать без интернета, а потом они сливаются без потерь.
export function build(raw) {
  const costs = Object.fromEntries((raw.truckCosts || []).map((c) => [c.id, c]));
  const paidBy = {};
  for (const p of raw.payments) paidBy[p.saleId] = (paidBy[p.saleId] || 0) + Number(p.amount);
  const issues = [];
  // Зарплата работника по месяцам: период закрывается, когда выдано всё; следующий открывается сам
  const periods = (raw.salaryPeriods || []).map((p) => {
    const pays = (raw.expenses || []).filter((e) => e.category === 'salary' && e.salaryId === p.id)
      .sort((a, b) => (a.spentOn || '').localeCompare(b.spentOn || '') || (a.createdAt || 0) - (b.createdAt || 0));
    const paid = r2(sum(pays, (e) => e.amount)), left = r2(p.amount - paid);
    return { ...p, pays, paid, left: Math.max(0, left), closed: left <= 0.001 };
  }).sort((a, b) => a.workerId.localeCompare(b.workerId) || a.month.localeCompare(b.month));

  const sales = raw.sales.map((s) => {
    const paid = r2(paidBy[s.id] || 0), debt = r2(s.total - paid), transfer = s.kind === 'transfer';
    if (debt < 0) issues.push(`Оплата больше суммы продажи (${showDate(s.soldOn)}, ${s.boxes} кор.)`);
    const status = transfer ? (debt <= 0 ? 'Поступило' : paid > 0 ? 'Поступило частично' : 'Не поступило')
      : (debt <= 0 ? 'Оплачено' : paid > 0 ? 'Частично' : 'Долг');
    return { ...s, paid, debt, transfer, status };
  }).sort((a, b) => b.soldOn.localeCompare(a.soldOn) || (b.createdAt || 0) - (a.createdAt || 0));

  const trucks = raw.trucks.map((t) => {
    const own = sales.filter((s) => s.truckId === t.id);
    const c = costs[t.id] || {};
    // Закуп угля идёт в рублях частями, налоги тоже частями. Старые записи (coal, tax) тоже учитываются.
    const mine = (raw.truckPayments || []).filter((p) => p.truckId === t.id).sort((a, b) => (a.paidOn || '').localeCompare(b.paidOn || '') || (a.createdAt || 0) - (b.createdAt || 0));
    const coalPays = mine.filter((p) => p.kind === 'coal'), taxPays = mine.filter((p) => p.kind === 'tax');
    const logPays = mine.filter((p) => p.kind === 'logistics'), unloadPays = mine.filter((p) => p.kind === 'unload'), otherPays = mine.filter((p) => p.kind === 'other');
    const coalRubPaid = r2(sum(coalPays, (p) => p.rub)), coalSomPaid = r2(sum(coalPays, (p) => p.som)), taxSomPaid = r2(sum(taxPays, (p) => p.som));
    const coalRub = +c.coalRub || 0, taxPlan = +c.taxPlan || 0;
    const parts = { coal: r2((+c.coal || 0) + coalSomPaid), transport: r2((+c.transport || 0) + sum(logPays, (p) => p.som)), unload: r2(sum(unloadPays, (p) => p.som)),
      tax: r2((+c.tax || 0) + taxSomPaid), other: r2((+c.other || 0) + sum(otherPays, (p) => p.som)) };
    const buy = { pays: mine, coalPays, taxPays, logPays, unloadPays, otherPays, legacyTransport: +c.transport || 0, legacyOther: +c.other || 0, coalRub, coalRubPaid, coalRubLeft: r2(coalRub - coalRubPaid), coalSomPaid,
      bankRubPaid: r2(sum(coalPays.filter((p) => p.method !== 'cash'), (p) => p.rub)), cashRubPaid: r2(sum(coalPays.filter((p) => p.method === 'cash'), (p) => p.rub)),
      avgRate: coalRubPaid ? Math.round((coalSomPaid / coalRubPaid) * 10000) / 10000 : 0,
      taxPlan, taxLeft: r2(taxPlan - parts.tax), legacyCoal: +c.coal || 0, legacyTax: +c.tax || 0 };
    const sold = sum(own, (s) => s.boxes);
    const all = own.flatMap((s) => s.boxNos || []);
    const shipped = [...new Set(all)];
    const cost = r2(sum(Object.values(parts), (x) => x));
    const revenue = r2(sum(own, (s) => s.total));
    const left = t.boxes - sold;
    if (left < 0) issues.push(`${t.name}: продано на ${-left} кор. больше, чем привезли`);
    if (all.length !== shipped.length) issues.push(`${t.name}: одна и та же коробка отгружена дважды`);
    const lastSaleOn = own.length ? own.reduce((m, s) => (s.soldOn > m ? s.soldOn : m), '') : '';
    return { ...t, ...parts, ...buy, shipped, sold, left, cost, revenue, profit: r2(revenue - cost),
      perBox: t.boxes ? r2(cost / t.boxes) : 0, finished: sold > 0 && left <= 0, lastSaleOn,
      debt: r2(sum(own.filter((s) => !s.transfer), (s) => s.debt)), pending: r2(sum(own.filter((s) => s.transfer), (s) => s.debt)) };
  }).sort((a, b) => a.arrivedOn.localeCompare(b.arrivedOn) || (a.createdAt || 0) - (b.createdAt || 0));

  const clients = raw.clients.map((c) => ({
    ...c, debt: r2(sum(sales.filter((s) => s.clientId === c.id && !s.transfer), (s) => s.debt)),
    pending: r2(sum(sales.filter((s) => s.clientId === c.id && s.transfer), (s) => s.debt)),
  })).sort((a, b) => a.name.localeCompare(b.name));

  return { ...raw, sales, trucks, clients, issues, salaryPeriods: periods,
    stock: sum(trucks, (t) => Math.max(0, t.left)), totalDebt: r2(sum(sales.filter((s) => !s.transfer), (s) => Math.max(0, s.debt))),
    totalPending: r2(sum(sales.filter((s) => s.transfer), (s) => Math.max(0, s.debt))) };
}

// Итоги за месяц, month = 'ГГГГ-ММ'
export function monthReport(d, month) {
  const sales = d.sales.filter((s) => s.soldOn.startsWith(month));
  const expenses = d.expenses.filter((e) => e.spentOn.startsWith(month));
  const payments = d.payments.filter((p) => p.paidOn.startsWith(month));
  const revenue = sum(sales, (s) => s.total);
  const goods = sum(sales, (s) => {
    const t = d.trucks.find((x) => x.id === s.truckId);
    return t && t.boxes ? (t.cost / t.boxes) * s.boxes : 0;
  });
  const spent = sum(expenses, (e) => e.amount);
  const tp = (d.truckPayments || []).filter((p) => (p.paidOn || '').startsWith(month));
  return {
    taxPaid: r2(sum(tp.filter((p) => p.kind === 'tax'), (p) => p.som)), coalPaid: r2(sum(tp.filter((p) => p.kind === 'coal'), (p) => p.som)),
    coalPaidRub: r2(sum(tp.filter((p) => p.kind === 'coal'), (p) => p.rub)),
    boxes: sum(sales, (s) => s.boxes), revenue: r2(revenue), goods: r2(goods), spent: r2(spent),
    net: r2(revenue - goods - spent),
    cash: r2(sum(payments.filter((p) => p.method === 'cash'), (p) => p.amount)),
    transfer: r2(sum(payments.filter((p) => p.method === 'transfer'), (p) => p.amount)),
  };
}

// ---- QR-коды на коробках: AZ-<номер фуры>-<номер коробки> ----
export const boxCode = (truckId, n) => `AZ-${truckId}-${n}`;
export const readCode = (text) => {
  const m = /^AZ-([A-Za-z0-9]+)-(\d+)$/.exec(String(text).trim());
  return m && { truckId: m[1], n: Number(m[2]) };
};
export function checkBox(text, d, scanned, truckId) {
  const box = readCode(text);
  const truck = box && d.trucks.find((t) => t.id === box.truckId);
  if (!truck || box.n < 1 || box.n > truck.boxes) return { error: 'Это не наш код' };
  if (truck.shipped.includes(box.n)) return { error: `Коробка №${box.n} уже отгружена` };
  if (scanned.length && box.truckId !== truckId)
    return { error: `Коробка из другой фуры (${truck.name}). Оформите её отдельной продажей` };
  if (scanned.includes(box.n)) return { error: `Коробка №${box.n} уже сосчитана` };
  if (scanned.length >= truck.left) return { error: 'По учёту в этой фуре коробок больше нет' };
  return { box };
}

// ---- Проверки перед записью. truck и sale — уже посчитанные (из build) ----
export function planSale(truck, { boxes, price, paid, scanned, kind }) {
  if (!truck) throw new Error('Выберите фуру');
  if (!Number.isInteger(boxes) || boxes < 1) throw new Error('Введите количество коробок');
  if (!(price > 0)) throw new Error('Введите цену');
  if (boxes > truck.left) throw new Error(`В этой фуре осталось только ${Math.max(0, truck.left)} коробок`);
  const total = r2(boxes * price);
  if (paid < 0 || paid > total) throw new Error('Оплата больше суммы продажи');
  if (kind === 'transfer' && paid > 0) throw new Error('По перечислению деньги отмечаются, когда поступят на счёт');
  if (scanned && scanned.length) {
    if (scanned.length !== boxes) throw new Error('Количество не совпадает со сканированными коробками');
    const seen = new Set(truck.shipped);
    for (const n of scanned) {
      if (!Number.isInteger(n) || n < 1 || n > truck.boxes) throw new Error('Такой коробки в этой фуре нет');
      if (seen.has(n)) throw new Error('Одна из коробок уже отгружена');
      seen.add(n);
    }
  }
  return { total };
}
export function planPayment(sale, amount) {
  if (!(amount > 0)) throw new Error('Введите сумму');
  if (amount > sale.debt + 0.001) throw new Error(`Оплата больше долга. Долг: ${money(sale.debt)}`);
}

// Закупка угля в рублях: рубли × ваш курс обмена = сомы
export function planBuyPayment({ kind, rub, rate, som }) {
  if (kind === 'coal') {
    if (!(rub > 0)) throw new Error('Введите сумму в рублях');
    if (!(rate > 0)) throw new Error('Введите курс (сколько сом за 1 рубль)');
    return { rub, rate, som: r2(rub * rate) };
  }
  if (!(som > 0)) throw new Error('Введите сумму налога');
  return { som };
}

// ---- Зарплата частями ----
export const nextMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
export const monthName = (m) => { const [y, mo] = m.split('-').map(Number); return `${MONTHS[mo - 1]} ${y}`; };
// Раскладывает выдачу по месяцам. Если выдали больше остатка, лишнее идёт в следующий месяц.
export function planSalary(d, workerId, amount) {
  if (!(amount > 0)) throw new Error('Введите сумму');
  const mine = d.salaryPeriods.filter((p) => p.workerId === workerId);
  const cur = mine.filter((p) => !p.closed).sort((a, b) => a.month.localeCompare(b.month))[0];
  if (!cur) throw new Error('У этого работника нет открытой зарплаты. Сначала откройте месяц.');
  const parts = [], creates = [], closedMonths = [];
  let rest = r2(amount), p = { id: cur.id, month: cur.month, amount: cur.amount, left: cur.left };
  for (let i = 0; rest > 0.001 && i < 24 || (i === 0); i++) {
    const take = Math.min(rest, p.left);
    if (take > 0) parts.push({ periodId: p.id, month: p.month, amount: r2(take) });
    rest = r2(rest - take);
    if (take >= p.left - 0.001) {
      closedMonths.push(p.month);
      const nm = nextMonth(p.month), id = `${workerId}_${nm}`;
      const ex = mine.find((x) => x.id === id);
      if (ex) p = { id, month: nm, amount: ex.amount, left: ex.left };
      else { creates.push({ id, workerId, month: nm, amount: p.amount, startDate: nm + '-01' }); p = { id, month: nm, amount: p.amount, left: p.amount }; }
    } else break;
  }
  return { parts, creates, closedMonths };
}
