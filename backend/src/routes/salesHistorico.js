import { Router } from 'express';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { PAYMENT_METHODS } from '../config.js';
import { HttpError, round2 } from '../util.js';
import { addDays, addMonths, daysBetween, todayLocal } from '../time.js';

// Histórico de ventas del rubro agrupado por día, semana (lunes a domingo) o mes, con totales y
// desglose por medio de pago. Solo para administradores. Cada venta cuenta en el día en que se hizo; las que
// siguen sin cobrarse van en la columna "pendiente" (suman al total vendido).
// Las fechas de las ventas ya se guardan en la hora del negocio (TIME_ZONE), así que agrupar por
// created_at da el día correcto sin conversiones.

const AGRUPACIONES = {
  // Clave del período en SQL (sobre la columna `s.created_at`) y su equivalente en JS para un 'YYYY-MM-DD'.
  dia: { sql: 'date(s.created_at)', inicio: (d) => d, siguiente: (d) => addDays(d, 1), atras: (d, n) => addDays(d, -n), defecto: 30 },
  semana: {
    // 'weekday 0' lleva al domingo siguiente (o deja el día si ya es domingo); -6 días = lunes de esa semana.
    sql: "date(s.created_at, 'weekday 0', '-6 days')",
    inicio: lunes,
    siguiente: (d) => addDays(d, 7),
    atras: (d, n) => addDays(d, -7 * n),
    defecto: 12,
  },
  mes: { sql: "strftime('%Y-%m-01', s.created_at)", inicio: (d) => `${d.slice(0, 7)}-01`, siguiente: (d) => addMonths(d, 1),
    atras: (d, n) => addMonths(d, -n), defecto: 12 },
};

const MAX_PERIODOS = 400;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function lunes(day) {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(day, -((dow + 6) % 7));
}

function fecha(value, label) {
  if (value === undefined || value === '') return null;
  const s = String(value);
  if (!FECHA.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`)) || new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) {
    throw new HttpError(400, `${label}: fecha inválida (AAAA-MM-DD)`);
  }
  return s;
}

const vacio = () => ({
  ventas: 0,
  total: 0,
  ticket_promedio: 0,
  medios: Object.fromEntries([...PAYMENT_METHODS, 'pendiente'].map((m) => [m, { ventas: 0, total: 0 }])),
  anuladas: { ventas: 0, total: 0 },
});

function sumar(acc, r) {
  if (r.status === 'anulada') {
    acc.anuladas.ventas += r.ventas;
    acc.anuladas.total = round2(acc.anuladas.total + r.total);
    return;
  }
  acc.ventas += r.ventas;
  acc.total = round2(acc.total + r.total);
  const medio = (acc.medios[r.pago_estado === 'pendiente' ? 'pendiente' : r.payment_method] ??= { ventas: 0, total: 0 });
  medio.ventas += r.ventas;
  medio.total = round2(medio.total + r.total);
}

const conPromedio = (p) => ({ ...p, ticket_promedio: p.ventas ? round2(p.total / p.ventas) : 0 });

const router = Router({ mergeParams: true });

router.get('/historico', requireAdmin, (req, res) => {
  const agrupar = req.query.agrupar ?? 'dia';
  const g = AGRUPACIONES[agrupar];
  if (!g) throw new HttpError(400, 'agrupar debe ser dia, semana o mes');

  const hoy = todayLocal();
  const hasta = fecha(req.query.hasta, 'hasta') ?? hoy;
  // Por defecto: los últimos 30 días, 12 semanas o 12 meses, contando el actual.
  const desde = fecha(req.query.desde, 'desde') ?? g.atras(g.inicio(hasta), g.defecto - 1);
  if (desde > hasta) throw new HttpError(400, '"desde" no puede ser posterior a "hasta"');

  // Lista completa de períodos del rango (los que no tienen ventas quedan en cero).
  const periodos = [];
  for (let p = g.inicio(desde); p <= hasta; p = g.siguiente(p)) {
    periodos.push(p);
    if (periodos.length > MAX_PERIODOS) throw new HttpError(400, 'El rango es demasiado largo para esa agrupación');
  }

  const rows = db
    .prepare(
      `SELECT ${g.sql} AS periodo, s.status, s.pago_estado, s.payment_method, COUNT(*) AS ventas, ROUND(SUM(s.total), 2) AS total
       FROM sales s
       WHERE s.negocio_id = ? AND s.module = ? AND date(s.created_at) BETWEEN ? AND ?
       GROUP BY periodo, s.status, s.pago_estado, s.payment_method`
    )
    .all(req.negocioId, req.params.module, desde, hasta);

  const porPeriodo = new Map(periodos.map((p) => [p, vacio()]));
  const totales = vacio();
  for (const r of rows) {
    sumar(porPeriodo.get(r.periodo) ?? vacio(), r);
    sumar(totales, r);
  }

  res.json({
    agrupar,
    desde,
    hasta,
    dias: daysBetween(desde, hasta) + 1,
    periodos: periodos.map((p) => {
      const fin = agrupar === 'dia' ? p : addDays(g.siguiente(p), -1);
      // El primer y último período se recortan al rango pedido.
      return { periodo: p, desde: p < desde ? desde : p, hasta: fin > hasta ? hasta : fin, ...conPromedio(porPeriodo.get(p)) };
    }),
    totales: conPromedio(totales),
  });
});

export default router;
