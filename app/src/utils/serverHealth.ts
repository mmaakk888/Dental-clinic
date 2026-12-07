export type ServerHealth = 'ok' | 'challenge' | 'down' | 'unknown';

let current: ServerHealth = 'unknown';
let lastChange = 0;
const listeners = new Set<() => void>();

export const getServerHealth = () => current;
export const getServerHealthSince = () => lastChange;

export const subscribeServerHealth = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const reportServerHealth = (next: ServerHealth) => {
  if (current === next) return;
  current = next;
  lastChange = Date.now();
  listeners.forEach(listener => listener());
};

export const SERVER_HEALTH_TEXT: Record<ServerHealth, string> = {
  ok: 'خادم العيادة يرد على الطلبات الآن',
  challenge: 'الاستضافة ردّت بصفحة فحص بدل بيانات العيادة — آخر طلب لم يصل',
  down: 'تعذر الوصول إلى خادم العيادة الآن',
  unknown: 'لم يُتحقق بعد من خادم العيادة',
};
