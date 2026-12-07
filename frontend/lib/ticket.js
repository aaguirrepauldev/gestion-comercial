// Ticket en curso de Ventas, guardado en este navegador para no perderlo al ir a Stock, Caja, etc. (o al
// recargar la página). Hay uno por negocio, usuario y rubro; se borra al cobrar o al vaciarlo.
const PREFIX = 'gc_ticket';

export const ticketKey = (user, module) => `${PREFIX}:${user.negocio?.id ?? user.negocio?.slug ?? '-'}:${user.id}:${module}`;

const EMPTY = { cart: [], payment: 'efectivo', cuentaId: '', cliente: null };

export function loadTicket(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return EMPTY;
    const t = JSON.parse(raw);
    const cart = Array.isArray(t.cart)
      ? t.cart.filter((l) => l?.product?.id != null && typeof l.qty === 'string')
      : [];
    const cliente = t.cliente?.id != null ? t.cliente : null;
    return {
      cart,
      payment: typeof t.payment === 'string' ? t.payment : EMPTY.payment,
      cuentaId: String(t.cuentaId ?? ''),
      cliente,
    };
  } catch {
    return EMPTY;
  }
}

export function saveTicket(key, { cart, payment, cuentaId, cliente }) {
  try {
    if (cart.length === 0 && payment === EMPTY.payment && !cuentaId && !cliente) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ cart, payment, cuentaId, cliente }));
  } catch {}
}
