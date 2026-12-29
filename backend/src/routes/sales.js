import { Router } from 'express';
import { db, recordStockMovement, tx } from '../db.js';
import { requireAdmin } from '../auth.js';
import { PAYMENT_METHODS } from '../config.js';
import { HttpError, normalizeQty, round2, round3, toNumber } from '../util.js';
import { getOpenSession } from './cash.js';
import { cuentaLabel, getCuenta, hasActiveCuentas } from './cuentas.js';
import { clienteLabel, getCliente } from './clientes.js';
import { presupuestoParaVenta } from './presupuestos.js';

const router = Router({ mergeParams: true });

function getSale(req, id) {
  const sale = db
    .prepare(
      `SELECT s.*, u.name AS user_name, uc.name AS cancelled_by_name, cs.status AS session_status,
         up.name AS pagada_por_name, ps.status AS pago_session_status, ps.numero AS pago_session_numero
       FROM sales s JOIN users u ON u.id = s.user_id
       LEFT JOIN users uc ON uc.id = s.cancelled_by
       LEFT JOIN cash_sessions cs ON cs.id = s.session_id
       LEFT JOIN users up ON up.id = s.pagada_por
       LEFT JOIN cash_sessions ps ON ps.id = s.pago_session_id
       WHERE s.id = ? AND s.negocio_id = ? AND s.module = ?`
    )
    .get(Number(id), req.negocioId, req.params.module);
  if (!sale) throw new HttpError(404, 'Venta no encontrada');
  sale.items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id').all(sale.id);
  sale.presupuesto = db.prepare('SELECT id, numero FROM presupuestos WHERE sale_id = ?').get(sale.id) ?? null;
  sale.payment_changes = db
    .prepare(
      `SELECT c.*, u.name AS user_name FROM sale_payment_changes c JOIN users u ON u.id = c.user_id
       WHERE c.sale_id = ? ORDER BY c.id`
    )
    .all(sale.id);
  return sale;
}

// Lista de ventas por caja (?session_id=), por día (?date=YYYY-MM-DD, el del histórico) o las de hoy (sin filtro).
// La de una caja y la de hoy incluyen también los cobros de ventas pendientes de otros días: la plata entró
// en esa caja (o hoy), así que la venta tiene que aparecer ahí. El histórico por día sigue contando cada venta
// en el día en que se hizo.
router.get('/', (req, res) => {
  const args = [req.negocioId, req.params.module];
  let filter;
  if (req.query.session_id) {
    filter = '(s.session_id = ?3 OR s.pago_session_id = ?3)';
    args.push(Number(req.query.session_id));
  } else if (req.query.date) {
    filter = 'date(s.created_at) = ?3';
    args.push(String(req.query.date));
  } else {
    filter = '(date(s.created_at) = today_local() OR date(s.pagada_at) = today_local())';
  }
  res.json(
    db
      .prepare(
        `SELECT s.*, u.name AS user_name, cs.numero AS session_numero, ps.numero AS pago_session_numero,
           (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS items_count
         FROM sales s JOIN users u ON u.id = s.user_id
         LEFT JOIN cash_sessions cs ON cs.id = s.session_id
         LEFT JOIN cash_sessions ps ON ps.id = s.pago_session_id
         WHERE s.negocio_id = ?1 AND s.module = ?2 AND ${filter}
         ORDER BY COALESCE(s.pagada_at, s.created_at) DESC, s.id DESC`
      )
      .all(...args)
  );
});

// Morosidad: ventas sin cobrar del rubro (de cualquier día, con o sin cliente), de la más vieja a la más nueva.
router.get('/pendientes', (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT s.*, u.name AS user_name,
           (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS items_count,
           CAST(julianday(today_local()) - julianday(date(s.created_at)) AS INTEGER) AS dias
         FROM sales s JOIN users u ON u.id = s.user_id
         WHERE s.negocio_id = ? AND s.module = ? AND s.pago_estado = 'pendiente' AND s.status = 'completada'
         ORDER BY s.created_at, s.id`
      )
      .all(req.negocioId, req.params.module)
  );
});

router.get('/:id', (req, res) => res.json(getSale(req, req.params.id)));

// Subtotal de una línea. En los productos por kg el vendedor puede cargar el importe final en lugar del peso:
// ese importe es el que se cobra, siempre que coincida con el peso (redondeado a gramos) dentro del error de redondeo.
// `price` es el precio por unidad o kg que se cobra (el del producto, o el de un presupuesto vigente).
function lineSubtotal(product, qty, importe, price = product.price) {
  const calculado = round2(qty * price);
  if (importe === undefined || importe === null || importe === '') return calculado;
  if (product.unit !== 'kg') throw new HttpError(400, `"${product.name}" no se vende por importe`);
  const monto = round2(toNumber(importe, 'Importe'));
  if (monto <= 0) throw new HttpError(400, 'El importe debe ser mayor a cero');
  if (Math.abs(monto - qty * price) > price * 0.0005 + 0.01) {
    throw new HttpError(400, `El importe no coincide con el peso de "${product.name}"`);
  }
  return monto;
}

// Valida el medio de pago y devuelve la cuenta que recibió la transferencia (o null).
// Con transferencia se guarda en qué cuenta del negocio entró la plata. Si el negocio todavía no cargó
// ninguna cuenta, se puede cobrar igual sin elegirla.
function validatePayment(negocioId, paymentMethod, cuentaId) {
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw new HttpError(400, 'Medio de pago inválido');
  if (paymentMethod !== 'transferencia') return null;
  if (cuentaId !== undefined && cuentaId !== null && cuentaId !== '') {
    const cuenta = getCuenta(negocioId, cuentaId);
    if (!cuenta || !cuenta.active) throw new HttpError(400, 'La cuenta elegida no existe o está dada de baja');
    return cuenta;
  }
  if (hasActiveCuentas(negocioId)) throw new HttpError(400, 'Elegí la cuenta que recibió la transferencia');
  return null;
}

router.post('/', (req, res) => {
  const { module } = req.params;
  const { items, payment_method, cuenta_id, cliente_id, presupuesto_id } = req.body ?? {};
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'La venta no tiene productos');
  // "pendiente": la venta se registra (y descuenta stock) pero se cobra más adelante; queda sin medio de pago
  // y no suma a la caja hasta que se registre el pago.
  const pendiente = payment_method === 'pendiente';
  const cuenta = pendiente ? null : validatePayment(req.negocioId, payment_method, cuenta_id);
  // El cliente es opcional; si viene, tiene que ser un cliente activo del rubro.
  let cliente = null;
  if (cliente_id !== undefined && cliente_id !== null && cliente_id !== '') {
    cliente = getCliente(req.negocioId, module, cliente_id);
    if (!cliente || !cliente.active) throw new HttpError(400, 'El cliente elegido no existe o está dado de baja');
  }
  const session = getOpenSession(req.negocioId, module);
  if (!session) throw new HttpError(409, 'La caja está cerrada. Abrí la caja antes de vender.');
  // Venta que sale de un presupuesto: si sigue vigente se cobran sus precios (los productos que se agreguen
  // aparte van al precio actual); si venció, todo va a precio actual. El presupuesto queda convertido.
  const desde = presupuesto_id !== undefined && presupuesto_id !== null && presupuesto_id !== ''
    ? presupuestoParaVenta(req, presupuesto_id)
    : null;

  const saleId = tx(() => {
    // Agrupa líneas repetidas del mismo producto
    const requested = new Map();
    for (const item of items) {
      const pid = Number(item.product_id);
      requested.set(pid, [...(requested.get(pid) ?? []), item]);
    }

    const lines = [];
    for (const [pid, reqItems] of requested) {
      const product = db
        .prepare('SELECT * FROM products WHERE id = ? AND negocio_id = ? AND module = ? AND active = 1')
        .get(pid, req.negocioId, module);
      if (!product) throw new HttpError(404, `Producto ${pid} no encontrado`);
      const price = desde?.precios?.get(product.id) ?? product.price;
      let qty = 0;
      let subtotal = 0;
      for (const it of reqItems) {
        const q = normalizeQty(product.unit, it.qty);
        qty += q;
        subtotal += lineSubtotal(product, q, it.importe, price);
      }
      qty = round3(qty);
      subtotal = round2(subtotal);
      // Los productos que controlan stock lo descuentan siempre: si no alcanza, queda en negativo y la
      // venta sale igual. Los que no controlan stock (p. ej. el pollo en la avícola) no lo tocan.
      const tracked = Boolean(product.track_stock);
      lines.push({ product, price, qty, tracked, subtotal });
    }
    const total = round2(lines.reduce((acc, l) => acc + l.subtotal, 0));

    const id = Number(
      db
        .prepare(
          `INSERT INTO sales (negocio_id, module, numero, session_id, user_id, total, payment_method, cuenta_id, cuenta_nombre,
             cliente_id, cliente_nombre, cliente_direccion, pago_estado, pago_session_id, created_at)
           SELECT ?1, ?2, COALESCE(MAX(numero), 0) + 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, now_local()
           FROM sales WHERE negocio_id = ?1 AND module = ?2`
        )
        .run(
          req.negocioId, module, session.id, req.user.id, total, pendiente ? null : payment_method,
          cuenta?.id ?? null, cuenta ? cuentaLabel(cuenta) : null,
          cliente?.id ?? null, cliente ? clienteLabel(cliente) : null, cliente?.direccion ?? null,
          pendiente ? 'pendiente' : 'pagada', pendiente ? null : session.id
        ).lastInsertRowid
    );
    const insertItem = db.prepare(
      `INSERT INTO sale_items (sale_id, product_id, product_name, unit, qty, unit_price, subtotal)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const { product, price, qty, tracked, subtotal } of lines) {
      insertItem.run(id, product.id, product.name, product.unit, qty, price, subtotal);
      if (!tracked) continue;
      const stockAfter = round3(product.stock - qty);
      db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stockAfter, product.id);
      recordStockMovement({ productId: product.id, type: 'venta', qty: -qty, stockAfter, saleId: id, userId: req.user.id });
    }
    if (desde) {
      // La condición evita convertir dos veces el mismo presupuesto si se cobra a la vez desde dos equipos.
      const { changes } = db
        .prepare("UPDATE presupuestos SET status = 'convertido', sale_id = ? WHERE id = ? AND status = 'emitido'")
        .run(id, desde.presupuesto.id);
      if (changes !== 1) throw new HttpError(409, `El presupuesto #${desde.presupuesto.numero} ya se convirtió en venta`);
    }
    return id;
  });
  res.status(201).json(getSale(req, saleId));
});

router.post('/:id/cancel', requireAdmin, (req, res) => {
  const sale = getSale(req, req.params.id);
  if (sale.status === 'anulada') throw new HttpError(409, 'La venta ya está anulada');
  // Una venta pendiente de pago no movió plata: se puede anular aunque su caja ya se haya cerrado. Una cobrada
  // solo mientras siga abierta la caja en la que entró la plata (la del cobro).
  if (sale.pago_estado === 'pagada' && sale.pago_session_status !== 'abierta') {
    throw new HttpError(409, 'No se puede anular una venta de una caja ya cerrada');
  }

  tx(() => {
    for (const item of sale.items) {
      // Solo se repone lo que la venta descontó (puede haber cambiado el ajuste desde entonces).
      const sold = db
        .prepare("SELECT 1 FROM stock_movements WHERE sale_id = ? AND product_id = ? AND type = 'venta'")
        .get(sale.id, item.product_id);
      if (!sold) continue;
      const { stock } = db.prepare('SELECT stock FROM products WHERE id = ?').get(item.product_id);
      const stockAfter = round3(stock + item.qty);
      db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stockAfter, item.product_id);
      recordStockMovement({
        productId: item.product_id, type: 'anulacion', qty: item.qty, stockAfter,
        saleId: sale.id, note: `Anulación venta #${sale.numero}`, userId: req.user.id,
      });
    }
    db.prepare(
      "UPDATE sales SET status = 'anulada', cancelled_by = ?, cancelled_at = now_local() WHERE id = ?"
    ).run(req.user.id, sale.id);
    // Si la venta salía de un presupuesto, el presupuesto vuelve a quedar emitido (vigente o vencido según su fecha).
    db.prepare("UPDATE presupuestos SET status = 'emitido', sale_id = NULL WHERE sale_id = ?").run(sale.id);
  });
  res.json(getSale(req, sale.id));
});

// Cambia el medio de pago de una venta ya registrada (p. ej. se cobró con débito y se cargó efectivo).
// Un admin puede en cualquier venta; un vendedor con el permiso habilitado, solo en sus propias ventas
// y mientras la caja siga abierta. Los totales de la caja y las analíticas de clientes se calculan desde la venta, así que
// se actualizan solos. Una caja cerrada ya se contó: ahí no se permite mover plata hacia o desde efectivo,
// porque cambiaría el efectivo esperado de un arqueo ya hecho.
router.put('/:id/payment', (req, res) => {
  const sale = getSale(req, req.params.id);
  if (sale.pago_estado === 'pendiente') {
    throw new HttpError(409, 'La venta está pendiente de pago: registrá el pago en lugar de cambiar el medio');
  }
  // La caja que cuenta es la del cobro (en una venta cobrada al momento es la misma de la venta).
  const session = { status: sale.pago_session_status };
  if (req.user.role !== 'admin') {
    if (!req.user.puede_cambiar_pago) throw new HttpError(403, 'No tenés permiso para cambiar el medio de pago');
    if (sale.user_id !== req.user.id) throw new HttpError(403, 'Solo podés cambiar el medio de pago de tus propias ventas');
    if (session.status !== 'abierta') {
      throw new HttpError(409, 'La caja de esta venta ya está cerrada: pedile el cambio a un administrador');
    }
  }
  if (sale.status === 'anulada') throw new HttpError(409, 'No se puede cambiar el medio de pago de una venta anulada');
  const { payment_method, cuenta_id } = req.body ?? {};
  const cuenta = validatePayment(req.negocioId, payment_method, cuenta_id);
  const cuentaId = cuenta?.id ?? null;
  if (payment_method === sale.payment_method && cuentaId === sale.cuenta_id) {
    throw new HttpError(400, 'La venta ya tiene ese medio de pago');
  }
  if (session.status !== 'abierta' && (sale.payment_method === 'efectivo' || payment_method === 'efectivo')) {
    throw new HttpError(
      409,
      'La caja de esta venta ya está cerrada: no se puede pasar a efectivo ni sacarla de efectivo porque cambiaría el arqueo'
    );
  }
  const cuentaNombre = cuenta ? cuentaLabel(cuenta) : null;
  tx(() => {
    db.prepare(
      `INSERT INTO sale_payment_changes (sale_id, from_method, from_cuenta_id, from_cuenta_nombre,
         to_method, to_cuenta_id, to_cuenta_nombre, user_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, now_local())`
    ).run(sale.id, sale.payment_method, sale.cuenta_id, sale.cuenta_nombre, payment_method, cuentaId, cuentaNombre, req.user.id);
    db.prepare('UPDATE sales SET payment_method = ?, cuenta_id = ?, cuenta_nombre = ? WHERE id = ?').run(
      payment_method, cuentaId, cuentaNombre, sale.id
    );
  });
  res.json(getSale(req, sale.id));
});

// Registra el pago de una venta pendiente. Cualquier usuario del rubro puede cobrarla; la plata entra en la
// caja abierta de hoy (no en la de la venta), así que suma al arqueo de esa caja.
router.post('/:id/pago', (req, res) => {
  const sale = getSale(req, req.params.id);
  if (sale.status === 'anulada') throw new HttpError(409, 'La venta está anulada');
  if (sale.pago_estado !== 'pendiente') throw new HttpError(409, 'La venta ya está pagada');
  const { payment_method, cuenta_id } = req.body ?? {};
  const cuenta = validatePayment(req.negocioId, payment_method, cuenta_id);
  const session = getOpenSession(req.negocioId, req.params.module);
  if (!session) throw new HttpError(409, 'La caja está cerrada. Abrí la caja para registrar el pago.');
  // La condición evita cobrarla dos veces si se registra el pago a la vez desde dos equipos.
  const { changes } = db
    .prepare(
      `UPDATE sales SET pago_estado = 'pagada', payment_method = ?, cuenta_id = ?, cuenta_nombre = ?,
         pago_session_id = ?, pagada_at = now_local(), pagada_por = ?
       WHERE id = ? AND pago_estado = 'pendiente' AND status = 'completada'`
    )
    .run(payment_method, cuenta?.id ?? null, cuenta ? cuentaLabel(cuenta) : null, session.id, req.user.id, sale.id);
  if (changes !== 1) throw new HttpError(409, 'La venta ya está pagada');
  res.json(getSale(req, sale.id));
});

export default router;
