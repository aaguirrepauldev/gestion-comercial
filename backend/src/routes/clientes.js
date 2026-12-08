import { Router } from 'express';
import { db } from '../db.js';
import { HttpError } from '../util.js';

// Clientes de cada rubro del negocio (los de la librería no son los de la avícola). Cualquier usuario con
// acceso al rubro los ve, los carga y los edita (el vendedor puede dar de alta un cliente mientras cobra). No se borran: se dan de baja,
// y las ventas conservan el nombre y la dirección que tenían.
const router = Router({ mergeParams: true });

const LIMITS = { nombre: 60, apellido: 60, direccion: 120, telefono: 30 };

// Nombre con el que se guarda en la venta y se muestra en listados y comprobante.
export const clienteLabel = ({ nombre, apellido }) => `${apellido}, ${nombre}`;

export function getCliente(negocioId, module, id) {
  return db
    .prepare('SELECT * FROM clientes WHERE id = ? AND negocio_id = ? AND module = ?')
    .get(Number(id), negocioId, module);
}

function parseCliente(body, current = {}) {
  const pick = (key) => (body[key] !== undefined ? String(body[key] ?? '').trim().replace(/\s+/g, ' ') : (current[key] ?? ''));
  const c = {
    nombre: pick('nombre'),
    apellido: pick('apellido'),
    direccion: pick('direccion'),
    telefono: pick('telefono'),
  };
  if (!c.nombre) throw new HttpError(400, 'Cargá el nombre del cliente');
  if (!c.apellido) throw new HttpError(400, 'Cargá el apellido del cliente');
  for (const [key, max] of Object.entries(LIMITS)) {
    if (c[key].length > max) throw new HttpError(400, `El campo ${key} puede tener hasta ${max} caracteres`);
  }
  if (c.telefono && !/^[\d\s()+-]+$/.test(c.telefono)) {
    throw new HttpError(400, 'El teléfono solo puede tener números, espacios, guiones, paréntesis y +');
  }
  const active = body.active !== undefined ? (body.active ? 1 : 0) : (current.active ?? 1);
  return { ...c, direccion: c.direccion || null, telefono: c.telefono || null, active };
}

// Sin acentos ni mayúsculas, para que "perez" encuentre a Pérez.
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ?q= busca por nombre, apellido, teléfono o dirección: cada palabra tiene que aparecer en alguno
// ("juan perez" encuentra a Pérez, Juan). ?all=1 incluye los dados de baja.
router.get('/', (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, nombre, apellido, direccion, telefono, active FROM clientes
       WHERE negocio_id = ? AND module = ? ${req.query.all ? '' : 'AND active = 1'}
       ORDER BY active DESC, apellido COLLATE NOCASE, nombre COLLATE NOCASE`
    )
    .all(req.negocioId, req.params.module);
  const words = plain(req.query.q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return res.json(rows);
  res.json(
    rows.filter((c) => {
      const text = plain(`${c.nombre} ${c.apellido} ${c.telefono ?? ''} ${c.direccion ?? ''}`);
      return words.every((w) => text.includes(w));
    })
  );
});

router.get('/:id', (req, res) => {
  const cliente = getCliente(req.negocioId, req.params.module, req.params.id);
  if (!cliente) throw new HttpError(404, 'Cliente no encontrado');
  res.json(cliente);
});

router.post('/', (req, res) => {
  const c = parseCliente(req.body ?? {});
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO clientes (negocio_id, module, nombre, apellido, direccion, telefono, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, now_local())`
    )
    .run(req.negocioId, req.params.module, c.nombre, c.apellido, c.direccion, c.telefono, c.active);
  res.status(201).json(getCliente(req.negocioId, req.params.module, lastInsertRowid));
});

router.put('/:id', (req, res) => {
  const current = getCliente(req.negocioId, req.params.module, req.params.id);
  if (!current) throw new HttpError(404, 'Cliente no encontrado');
  const c = parseCliente(req.body ?? {}, current);
  db.prepare('UPDATE clientes SET nombre = ?, apellido = ?, direccion = ?, telefono = ?, active = ? WHERE id = ?').run(
    c.nombre, c.apellido, c.direccion, c.telefono, c.active, current.id
  );
  res.json(getCliente(req.negocioId, req.params.module, current.id));
});

export default router;
