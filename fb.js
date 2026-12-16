// Настоящая работа: Firebase (общая база для всех устройств)
import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut as fbSignOut, updateProfile } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc,
  setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, query, where, writeBatch }
  from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export const mode = 'firebase';
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// кэш на устройстве: списки открываются и без интернета (но изменения требуют сети)
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const uid = () => auth.currentUser.uid;

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Неправильный email или пароль', 'auth/wrong-password': 'Неправильный email или пароль',
  'auth/user-not-found': 'Неправильный email или пароль', 'auth/invalid-email': 'Неправильный email',
  'auth/email-already-in-use': 'Этот email уже зарегистрирован', 'auth/weak-password': 'Пароль минимум 6 знаков',
  'auth/network-request-failed': 'Нет интернета', 'auth/too-many-requests': 'Слишком много попыток, подождите немного',
};
function friendly(e) {
  const code = e.code || '';
  if (AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  if (code.includes('permission-denied')) return 'Не сохранилось на сервере: у вас нет прав на это действие';
  return e.message || String(e);
}
async function guard(fn) { try { return await fn(); } catch (e) { throw new Error(friendly(e)); } }

// Запись без интернета ждёт в памяти телефона и уходит сама, поэтому её не «ждём».
// Если сервер потом откажет, программа сообщит об этом через onWriteError.
let writeError = () => {};
export const onWriteError = (f) => { writeError = f; };
const later = (promise) => { promise.catch((e) => writeError(friendly(e))); return Promise.resolve(); };

async function ensureProfile(user, name) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref).catch(() => null);
  if (snap && !snap.exists()) await setDoc(ref, { name: name || user.displayName || user.email, role: 'pending' });
}
export function onAuth(cb) {
  onAuthStateChanged(auth, async (u) => {
    if (u) { try { await ensureProfile(u); } catch {} }
    cb(u && { uid: u.uid, email: u.email, name: u.displayName || u.email });
  });
}
export const signIn = (email, pw) => guard(() => signInWithEmailAndPassword(auth, email, pw));
export const signUp = (name, email, pw) => guard(async () => {
  const cred = await createUserWithEmailAndPassword(auth, email, pw);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, 'users', cred.user.uid), { name: name || email, role: 'pending' });
});
export const signOut = () => fbSignOut(auth);

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
export function subscribe(col, cb, { where: w, wheres, onError } = {}) {
  const base = collection(db, col);
  const ws = wheres || (w ? [w] : []);
  return onSnapshot(ws.length ? query(base, ...ws.map(([f, v]) => where(f, '==', v))) : base, { includeMetadataChanges: true },
    (s) => cb(rows(s), s.metadata.hasPendingWrites), (e) => onError && onError(col, e));
}
export const subscribeDoc = (col, id, cb, onError) =>
  onSnapshot(doc(db, col, id), (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null), (e) => onError && onError(col, e));

export const add = (col, row) => later(addDoc(collection(db, col), { ...row, createdBy: uid(), createdAt: Date.now() }));
export const set = (col, id, row) => later(setDoc(doc(db, col, id), row, { merge: true }));
export const update = (col, id, patch) => later(updateDoc(doc(db, col, id), patch));
export const remove = (col, id) => later(deleteDoc(doc(db, col, id)));

export function createSale(i) {
  const batch = writeBatch(db);
  const sRef = doc(collection(db, 'sales'));
  batch.set(sRef, { clientId: i.clientId, truckId: i.truckId, soldOn: i.soldOn, boxes: i.boxes, price: i.price,
    total: Math.round(i.boxes * i.price * 100) / 100, boxNos: i.scanned || [], kind: i.kind || 'cash', invoiceNo: i.invoiceNo || '', orderId: i.orderId || '', hasInvoice: !!i.hasInvoice,
    createdBy: uid(), createdAt: Date.now() });
  if (i.paid > 0) batch.set(doc(collection(db, 'payments')), { saleId: sRef.id, paidOn: i.soldOn, amount: i.paid,
    method: i.method, createdBy: uid(), createdAt: Date.now() });
  later(batch.commit());
  return Promise.resolve(sRef.id);
}
export const addPayment = (i) => later(addDoc(collection(db, 'payments'), { saleId: i.saleId, paidOn: i.paidOn,
  amount: i.amount, method: i.method, createdBy: uid(), createdAt: Date.now() }));
export function deleteSale(saleId, paymentIds = []) {
  const batch = writeBatch(db);
  paymentIds.forEach((id) => batch.delete(doc(db, 'payments', id)));
  batch.delete(doc(db, 'sales', saleId));
  return later(batch.commit());
}
export function createTruck({ name, arrivedOn, boxes, costs, entries = [] }) {
  const ref = doc(collection(db, 'trucks'));
  const batch = writeBatch(db);
  entries.forEach((e) => batch.set(doc(collection(db, 'truckPayments')), { truckId: ref.id, ...e, createdBy: uid(), createdAt: Date.now() }));
  batch.set(ref, { name, arrivedOn, boxes, createdAt: Date.now() });
  batch.set(doc(db, 'truckCosts', ref.id), costs);
  return later(batch.commit());
}
export const saveCosts = (truckId, costs) => later(setDoc(doc(db, 'truckCosts', truckId), costs, { merge: true }));
export function deleteTruck(id, paymentIds = []) {
  const batch = writeBatch(db);
  paymentIds.forEach((p) => batch.delete(doc(db, 'truckPayments', p)));
  batch.delete(doc(db, 'trucks', id));
  batch.delete(doc(db, 'truckCosts', id));
  return later(batch.commit());
}

// Подписка телефона на уведомления (нужен интернет)
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Нет интернета')), ms))]);
export const savePushSub = (sub) => guard(async () => {
  const bytes = new TextEncoder().encode(sub.endpoint);
  const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
  await withTimeout(setDoc(doc(db, 'pushSubs', id), { uid: uid(), sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    createdAt: Date.now(), ua: navigator.userAgent.slice(0, 120) }), 10000);
});
