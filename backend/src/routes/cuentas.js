import { Router } from 'express';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { HttpError } from '../util.js';

// Cuentas del negocio que reciben transferencias. Todos los usuarios ven las activas (para elegirlas al
// cobrar); solo un admin las carga, edita o da de baja. No se borran para no perder el historial de ventas.
const router = Router();

const ALIAS_RE = /^[a-z0-9.-]{6,20}$/;

// Nombre corto que se guarda en la venta y se muestra en listados, caja y comprobante.
export function cuentaLabel({ nombre, alias, cbu }) {
  if (alias) return `${nombre} · ${alias}`;
  if (cbu) return `${nombre} · …${cbu.slice(-4)}`;
  return nombre;
}

export function getCuenta(negocioId, id) {
  return db.prepare('SELECT * FROM cuentas_transferencia WHERE id = ? AND negocio_id = ?').get(Number(id), negocioId);
}

export function hasActiveCuentas(negocioId) {
  return Boolean(db.prepare('SELECT 1 FROM cuentas_transferencia WHERE negocio_id = ? AND active = 1').get(negocioId));
}

function parseCuenta(body, current = {}) {
  const pick = (key) => (body[key] !== undefined ? String(body[key] ?? '').trim() : (current[key] ?? ''));
  const nombre = pick('nombre');
  const alias = pick('alias').toLowerCase();
  // El CBU/CVU se acepta con espacios o guiones, y se guarda solo con los dígitos.
  const cbu = pick('cbu').replace(/[\s-]/g, '');
  const active = body.active !== undefined ? (body.active ? 1 : 0) : (current.active ?? 1);

  if (!nombre) throw new HttpError(400, 'Poné un nombre para reconocer la cuenta (ej.: Mercado Pago, Banco Nación)');
  if (nombre.length > 60) throw new HttpError(400, 'El nombre puede tener hasta 60 caracteres');
  // Cada cuenta se identifica por una sola cosa: su alias o su CBU/CVU.
  if (!alias && !cbu) throw new HttpError(400, 'Cargá el alias o el CBU/CVU de la cuenta');
  if (alias && cbu) throw new HttpError(400, 'Cargá el alias o el CBU/CVU, no los dos');
  if (alias && !ALIAS_RE.test(alias)) {
    throw new HttpError(400, 'El alias tiene que tener de 6 a 20 caracteres: letras, números, puntos o guiones');
  }
  if (cbu && !/^\d{22}$/.test(cbu)) throw new HttpError(400, 'El CBU/CVU tiene que tener 22 números');
  return { nombre, alias: alias || null, cbu: cbu || null, active };
}

router.get('/', (req, res) => {
  const all = req.query.all && req.user.role === 'admin';
  res.json(
    db
      .prepare(
        `SELECT id, nombre, alias, cbu, active FROM cuentas_transferencia
         WHERE negocio_id = ? ${all ? '' : 'AND active = 1'} ORDER BY active DESC, nombre COLLATE NOCASE`
      )
      .all(req.negocioId)
  );
});

router.post('/', requireAdmin, (req, res) => {
  const c = parseCuenta(req.body ?? {});
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO cuentas_transferencia (negocio_id, nombre, alias, cbu, active, created_at)
       VALUES (?, ?, ?, ?, ?, now_local())`
    )
    .run(req.negocioId, c.nombre, c.alias, c.cbu, c.active);
  res.status(201).json(getCuenta(req.negocioId, lastInsertRowid));
});

router.put('/:id', requireAdmin, (req, res) => {
  const current = getCuenta(req.negocioId, req.params.id);
  if (!current) throw new HttpError(404, 'Cuenta no encontrada');
  const c = parseCuenta(req.body ?? {}, current);
  db.prepare('UPDATE cuentas_transferencia SET nombre = ?, alias = ?, cbu = ?, active = ? WHERE id = ?').run(
    c.nombre, c.alias, c.cbu, c.active, current.id
  );
  res.json(getCuenta(req.negocioId, current.id));
});

export default router;
