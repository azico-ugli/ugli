// Подписка телефона на уведомления (Web Push). Работает на iPhone/iPad с iOS 16.4+, если программа добавлена на экран «Домой».
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const toBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

// 'unsupported' | 'needinstall' | 'denied' | 'off' | 'on'
export async function pushState() {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  if (isIOS() && !standalone()) return 'needinstall';
  if (!('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.ready;
    return Notification.permission === 'granted' && (await reg.pushManager.getSubscription()) ? 'on' : 'off';
  } catch { return 'unsupported'; }
}
export async function currentSubscription() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return sub ? sub.toJSON() : null;
}
// Вызывать только из нажатия кнопки (так требует iOS). save(sub) сохраняет подписку в базе.
export async function enablePush(vapidPublicKey, save) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Уведомления не разрешены. Включите: Настройки телефона → Уведомления → Azi&Co Угли.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(vapidPublicKey) });
  await save(sub.toJSON());
}
