import { Router } from 'express';
import { db, tx } from '../db.js';
import { requireAdmin } from '../auth.js';
import { isDay } from '../negocios.js';
import { todayLocal } from '../time.js';
import { HttpError, normalizeQty, round2, round3 } from '../util.js';
import { clienteLabel, getCliente } from './clientes.js';

// Presupuestos de un rubro. Solo están disponibles si el superadmin los habilitó para el negocio.
// Cualquier usuario con acceso al rubro los crea, los ve y los convierte en venta; solo el admin los anula.
// Los precios quedan fijos al emitir: mientras el presupuesto esté vigente, la venta que sale de él los respeta.
const router = Router({ mergeParams: true });

const NOTAS_MAX = 500;
const MAX_DIAS_VALIDEZ = 365;

router.use((req, _res, next) => {
  if (!req.user.negocio?.presupuestos) throw new HttpError(403, 'Los presupuestos no están habilitados para este negocio');
  next();
});

// Estado tal como se muestra: "vencido" no se guarda, se calcula con la fecha (igual que el vencimiento del negocio).
export function estadoPresupuesto(p, today = todayLocal()) {
  if (p.status === 'anulado') return 'anulado';
  if (p.status === 'convertido') return 'convertido';
  return p.vence_el < today ? 'vencido' : 'vigente';
}

const withEstado = (p) => ({ ...p, estado: estadoPresupuesto(p) });

export function getPresupuesto(negocioId, module, id) {
  const p = db
    .prepare(
      `SELECT p.*, u.name AS user_name, uc.name AS cancelled_by_name, s.numero AS sale_numero
       FROM presupuestos p JOIN users u ON u.id = p.user_id
       LEFT JOIN users uc ON uc.id = p.cancelled_by
       LEFT JOIN sales s ON s.id = p.sale_id
       WHERE p.id = ? AND p.negocio_id = ? AND p.module = ?`
    )
    .get(Number(id), negocioId, module);
  if (!p) throw new HttpError(404, 'Presupuesto no encontrado');
  p.items = db.prepare('SELECT * FROM presupuesto_items WHERE presupuesto_id = ? ORDER BY id').all(p.id);
  return withEstado(p);
}

// Lista, de la más nueva a la más vieja. ?estado= (vigente, vencido, convertido, anulado) y ?cliente_id=.
router.get('/', (req, res) => {
  const where = ['p.negocio_id = ?', 'p.module = ?'];
  const args = [req.negocioId, req.params.module];
  if (req.query.cliente_id) {
    where.push('p.cliente_id = ?');
    args.push(Number(req.query.cliente_id));
  }
  const today = todayLocal();
  const estado = String(req.query.estado ?? '');
  if (estado === 'vigente' || estado === 'vencido') {
    where.push(`p.status = 'emitido' AND p.vence_el ${estado === 'vigente' ? '>=' : '<'} ?`);
    args.push(today);
  } else if (estado === 'convertido' || estado === 'anulado') {
    where.push('p.status = ?');
    args.push(estado);
  } else if (estado) throw new HttpError(400, 'Estado inválido');
  const rows = db
    .prepare(
      `SELECT p.*, u.name AS user_name, s.numero AS sale_numero,
         (SELECT COUNT(*) FROM presupuesto_items i WHERE i.presupuesto_id = p.id) AS items_count
       FROM presupuestos p JOIN users u ON u.id = p.user_id
       LEFT JOIN sales s ON s.id = p.sale_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.id DESC
       LIMIT 500`
    )
    .all(...args);
  res.json(rows.map(withEstado));
});

router.get('/:id', (req, res) => res.json(getPresupuesto(req.negocioId, req.params.module, req.params.id)));

router.post('/', (req, res) => {
  const { module } = req.params;
  const { cliente_id, items, notas } = req.body ?? {};
  if (cliente_id === undefined || cliente_id === null || cliente_id === '') throw new HttpError(400, 'Elegí el cliente del presupuesto');
  const cliente = getCliente(req.negocioId, module, cliente_id);
  if (!cliente || !cliente.active) throw new HttpError(400, 'El cliente elegido no existe o está dado de baja');
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'El presupuesto no tiene productos');

  const fecha = req.body.fecha || todayLocal();
  if (!isDay(fecha)) throw new HttpError(400, 'Fecha inválida');
  const venceEl = req.body.vence_el;
  if (!isDay(venceEl)) throw new HttpError(400, 'Elegí la fecha de vencimiento');
  if (venceEl < fecha) throw new HttpError(400, 'El vencimiento no puede ser anterior a la fecha del presupuesto');
  if ((Date.parse(venceEl) - Date.parse(fecha)) / 86_400_000 > MAX_DIAS_VALIDEZ) {
    throw new HttpError(400, `El presupuesto puede valer hasta ${MAX_DIAS_VALIDEZ} días`);
  }
  const nota = String(notas ?? '').trim();
  if (nota.length > NOTAS_MAX) throw new HttpError(400, `Las notas pueden tener hasta ${NOTAS_MAX} caracteres`);

  // Agrupa líneas repetidas del mismo producto (como en una venta).
  const requested = new Map();
  for (const item of items) {
    const pid = Number(item?.product_id);
    requested.set(pid, [...(requested.get(pid) ?? []), item]);
  }
  const lines = [];
  for (const [pid, reqItems] of requested) {
    const product = db
      .prepare('SELECT * FROM products WHERE id = ? AND negocio_id = ? AND module = ? AND active = 1')
      .get(pid, req.negocioId, module);
    if (!product) throw new HttpError(404, `Producto ${pid} no encontrado`);
    const qty = round3(reqItems.reduce((acc, it) => acc + normalizeQty(product.unit, it.qty), 0));
    lines.push({ product, qty, subtotal: round2(qty * product.price) });
  }
  const total = round2(lines.reduce((acc, l) => acc + l.subtotal, 0));

  const id = tx(() => {
    const newId = Number(
      db
        .prepare(
          `INSERT INTO presupuestos (negocio_id, module, numero, cliente_id, cliente_nombre, cliente_direccion, cliente_telefono,
             fecha, vence_el, total, notas, user_id, created_at)
           SELECT ?1, ?2, COALESCE(MAX(numero), 0) + 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, now_local()
           FROM presupuestos WHERE negocio_id = ?1 AND module = ?2`
        )
        .run(
          req.negocioId, module, cliente.id, clienteLabel(cliente), cliente.direccion ?? null, cliente.telefono ?? null,
          fecha, venceEl, total, nota || null, req.user.id
        ).lastInsertRowid
    );
    const insertItem = db.prepare(
      `INSERT INTO presupuesto_items (presupuesto_id, product_id, product_name, unit, qty, unit_price, subtotal)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const { product, qty, subtotal } of lines) {
      insertItem.run(newId, product.id, product.name, product.unit, qty, product.price, subtotal);
    }
    return newId;
  });
  res.status(201).json(getPresupuesto(req.negocioId, module, id));
});

router.post('/:id/cancel', requireAdmin, (req, res) => {
  const p = getPresupuesto(req.negocioId, req.params.module, req.params.id);
  if (p.status === 'anulado') throw new HttpError(409, 'El presupuesto ya está anulado');
  if (p.status === 'convertido') {
    throw new HttpError(409, `El presupuesto ya se convirtió en la venta #${p.sale_numero}: para deshacerlo, anulá la venta`);
  }
  db.prepare("UPDATE presupuestos SET status = 'anulado', cancelled_by = ?, cancelled_at = now_local() WHERE id = ?").run(
    req.user.id, p.id
  );
  res.json(getPresupuesto(req.negocioId, req.params.module, p.id));
});

// Presupuesto del que sale una venta: tiene que estar emitido (ni convertido ni anulado). Devuelve los
// precios a respetar por producto si sigue vigente, o null si venció (la venta va a precios actuales).
export function presupuestoParaVenta(req, presupuestoId) {
  if (!req.user.negocio?.presupuestos) throw new HttpError(403, 'Los presupuestos no están habilitados para este negocio');
  const p = getPresupuesto(req.negocioId, req.params.module, presupuestoId);
  if (p.status === 'convertido') throw new HttpError(409, `El presupuesto #${p.numero} ya se convirtió en la venta #${p.sale_numero}`);
  if (p.status === 'anulado') throw new HttpError(409, `El presupuesto #${p.numero} está anulado`);
  const precios = p.estado === 'vigente' ? new Map(p.items.map((i) => [i.product_id, i.unit_price])) : null;
  return { presupuesto: p, precios };
}

export default router;
