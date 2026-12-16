import { PAYMENT_METHODS } from '@/lib/constants';

const currency = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

export const money = (n) => currency.format(n ?? 0);

export function qty(n, unit) {
  if (unit === 'kg') return `${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`;
  return `${Number(n).toLocaleString('es-AR')} u.`;
}

// SQLite devuelve 'YYYY-MM-DD HH:MM:SS' en hora local
const toDate = (s) => new Date(s.replace(' ', 'T'));
export const dateTime = (s) => (s ? toDate(s).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const time = (s) => (s ? toDate(s).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '—');
export const shortDay = (day) =>
  toDate(`${day} 00:00:00`).toLocaleDateString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit' });

// 'YYYY-MM-DD' → '25/11/2026'
export const day = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');

// Medio de pago de una venta, con la cuenta que recibió la transferencia si se indicó.
// Una venta pendiente de pago todavía no tiene medio.
export function paymentLabel(sale) {
  if (sale.pago_estado === 'pendiente') return 'Pendiente de pago';
  const label = PAYMENT_METHODS[sale.payment_method] ?? sale.payment_method;
  return sale.cuenta_nombre ? `${label} · ${sale.cuenta_nombre}` : label;
}
