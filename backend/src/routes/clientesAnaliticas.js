import { Router } from 'express';
import { db } from '../db.js';
import { HttpError } from '../util.js';
import { addDays, daysBetween, todayLocal } from '../time.js';
import { clienteLabel, getCliente } from './clientes.js';

// Analíticas de lo que compran los clientes: cada cuánto vuelven, qué productos se llevan y cómo pagan.
// Solo cuentan las ventas completadas que tienen un cliente asociado, del rubro.

const PERIODOS = [30, 90, 180, 365, 0]; // días; 0 = desde siempre

// Un cliente está "atrasado" si ya pasó más del doble de lo que suele tardar en volver (y al menos una semana).
const ATRASO_FACTOR = 2;
const ATRASO_MIN_DIAS = 7;

function scope(req) {
  const dias = PERIODOS.includes(Number(req.query.dias)) ? Number(req.query.dias) : 90;
  const hoy = todayLocal();
  const desde = dias ? addDays(hoy, -(dias - 1)) : null;
  // Filtro común a todas las consultas; `s` es el alias de la tabla sales.
  const where = [
    's.negocio_id = ?',
    "s.status = 'completada'",
    's.module = ?',
    ...(desde ? ['date(s.created_at) >= ?'] : []),
  ].join(' AND ');
  const args = [req.negocioId, req.params.module, ...(desde ? [desde] : [])];
  return { dias, desde, hoy, where, args };
}

// Días promedio entre pedidos; null si hizo uno solo.
const frecuencia = (pedidos, primero, ultimo) =>
  pedidos > 1 ? Math.round((daysBetween(primero.slice(0, 10), ultimo.slice(0, 10)) / (pedidos - 1)) * 10) / 10 : null;

function estado(pedidos, frecuenciaDias, diasSinComprar) {
  if (pedidos < 2) return 'un_pedido';
  const limite = Math.max(ATRASO_MIN_DIAS, (frecuenciaDias || 0) * ATRASO_FACTOR);
  return diasSinComprar > limite ? 'atrasado' : 'al_dia';
}

const porMedio = (rows) =>
  rows.map((r) => ({ payment_method: r.payment_method, pedidos: r.pedidos, total: r.total }));

// Medio de pago que más usó cada cliente (por cantidad de pedidos; desempata el importe).
function mediosPreferidos(where, args) {
  const preferido = new Map();
  const rows = db
    .prepare(
      `SELECT s.cliente_id, s.payment_method, COUNT(*) AS pedidos, SUM(s.total) AS total FROM sales s
       WHERE ${where} AND s.cliente_id IS NOT NULL AND s.payment_method IS NOT NULL GROUP BY s.cliente_id, s.payment_method`
    )
    .all(...args);
  for (const r of rows) {
    const cur = preferido.get(r.cliente_id);
    if (!cur || r.pedidos > cur.pedidos || (r.pedidos === cur.pedidos && r.total > cur.total)) preferido.set(r.cliente_id, r);
  }
  return preferido;
}

const router = Router({ mergeParams: true });

router.get('/analiticas', (req, res) => {
  const { dias, desde, hoy, where, args } = scope(req);

  const ventas = db
    .prepare(
      `SELECT COUNT(*) AS ventas, COUNT(s.cliente_id) AS pedidos,
         ROUND(COALESCE(SUM(CASE WHEN s.cliente_id IS NOT NULL THEN s.total END), 0), 2) AS total
       FROM sales s WHERE ${where}`
    )
    .get(...args);

  const preferidos = mediosPreferidos(where, args);
  const clientes = db
    .prepare(
      `SELECT c.id, c.nombre, c.apellido, c.telefono, c.active, COUNT(*) AS pedidos, ROUND(SUM(s.total), 2) AS total,
         MIN(s.created_at) AS primer_pedido, MAX(s.created_at) AS ultimo_pedido
       FROM sales s JOIN clientes c ON c.id = s.cliente_id
       WHERE ${where} GROUP BY c.id ORDER BY pedidos DESC, total DESC`
    )
    .all(...args)
    .map((c) => {
      const frecuencia_dias = frecuencia(c.pedidos, c.primer_pedido, c.ultimo_pedido);
      const dias_sin_comprar = daysBetween(c.ultimo_pedido.slice(0, 10), hoy);
      return {
        id: c.id,
        nombre: clienteLabel(c),
        telefono: c.telefono,
        active: c.active,
        pedidos: c.pedidos,
        total: c.total,
        ticket_promedio: Math.round((c.total / c.pedidos) * 100) / 100,
        primer_pedido: c.primer_pedido,
        ultimo_pedido: c.ultimo_pedido,
        dias_sin_comprar,
        frecuencia_dias,
        medio_preferido: preferidos.get(c.id)?.payment_method ?? null,
        estado: estado(c.pedidos, frecuencia_dias, dias_sin_comprar),
      };
    });

  const conFrecuencia = clientes.filter((c) => c.frecuencia_dias !== null);
  const medios = db
    .prepare(
      `SELECT s.payment_method, COUNT(*) AS pedidos, ROUND(SUM(s.total), 2) AS total FROM sales s
       WHERE ${where} AND s.cliente_id IS NOT NULL GROUP BY s.payment_method ORDER BY pedidos DESC, total DESC`
    )
    .all(...args);

  const productos = db
    .prepare(
      `SELECT i.product_name AS name, i.unit, ROUND(SUM(i.qty), 3) AS qty, ROUND(SUM(i.subtotal), 2) AS total,
         COUNT(DISTINCT s.id) AS pedidos, COUNT(DISTINCT s.cliente_id) AS clientes
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
       WHERE ${where} AND s.cliente_id IS NOT NULL
       GROUP BY i.product_id ORDER BY clientes DESC, pedidos DESC, total DESC LIMIT 10`
    )
    .all(...args);

  const data = {
    periodo: { dias, desde, hasta: hoy },
    resumen: {
      clientes: clientes.length,
      pedidos: ventas.pedidos,
      total: ventas.total,
      ticket_promedio: ventas.pedidos ? Math.round((ventas.total / ventas.pedidos) * 100) / 100 : 0,
      ventas: ventas.ventas,
      // Qué parte de las ventas del período se cargó con un cliente.
      pct_con_cliente: ventas.ventas ? Math.round((ventas.pedidos / ventas.ventas) * 1000) / 10 : 0,
      recurrentes: conFrecuencia.length,
      frecuencia_promedio_dias: conFrecuencia.length
        ? Math.round((conFrecuencia.reduce((a, c) => a + c.frecuencia_dias, 0) / conFrecuencia.length) * 10) / 10
        : null,
      atrasados: clientes.filter((c) => c.estado === 'atrasado').length,
    },
    medios_pago: porMedio(medios),
    productos,
    clientes,
  };
  // Lo facturado (en total, por medio de pago, por producto y por cliente) solo lo ve un administrador:
  // sumado daría el total de ventas. Al vendedor le quedan las cantidades y la frecuencia de compra.
  if (req.user.role !== 'admin') {
    delete data.resumen.total;
    delete data.resumen.ticket_promedio;
    for (const fila of [...data.medios_pago, ...data.productos]) delete fila.total;
    for (const c of data.clientes) {
      delete c.total;
      delete c.ticket_promedio;
    }
  }
  res.json(data);
});

router.get('/:id/analiticas', (req, res) => {
  const cliente = getCliente(req.negocioId, req.params.module, req.params.id);
  if (!cliente) throw new HttpError(404, 'Cliente no encontrado');
  const base = scope(req);
  const where = `${base.where} AND s.cliente_id = ?`;
  const args = [...base.args, cliente.id];

  const r = db
    .prepare(
      `SELECT COUNT(*) AS pedidos, ROUND(COALESCE(SUM(s.total), 0), 2) AS total,
         MIN(s.created_at) AS primer_pedido, MAX(s.created_at) AS ultimo_pedido
       FROM sales s WHERE ${where}`
    )
    .get(...args);
  const frecuencia_dias = r.pedidos ? frecuencia(r.pedidos, r.primer_pedido, r.ultimo_pedido) : null;
  const dias_sin_comprar = r.pedidos ? daysBetween(r.ultimo_pedido.slice(0, 10), base.hoy) : null;

  const productos = db
    .prepare(
      `SELECT i.product_name AS name, i.unit, ROUND(SUM(i.qty), 3) AS qty, ROUND(SUM(i.subtotal), 2) AS total,
         COUNT(DISTINCT s.id) AS pedidos, MAX(s.created_at) AS ultima_vez
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
       WHERE ${where} GROUP BY i.product_id ORDER BY pedidos DESC, total DESC LIMIT 15`
    )
    .all(...args);

  const medios = db
    .prepare(
      `SELECT s.payment_method, COUNT(*) AS pedidos, ROUND(SUM(s.total), 2) AS total FROM sales s
       WHERE ${where} GROUP BY s.payment_method ORDER BY pedidos DESC, total DESC`
    )
    .all(...args);

  const pedidos = db
    .prepare(
      `SELECT s.id, s.numero, s.module, s.created_at, s.total, s.payment_method, s.cuenta_nombre,
         (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS items_count
       FROM sales s WHERE ${where} ORDER BY s.created_at DESC LIMIT 20`
    )
    .all(...args);

  res.json({
    periodo: { dias: base.dias, desde: base.desde, hasta: base.hoy },
    cliente: { ...cliente, label: clienteLabel(cliente) },
    resumen: {
      pedidos: r.pedidos,
      total: r.total,
      ticket_promedio: r.pedidos ? Math.round((r.total / r.pedidos) * 100) / 100 : 0,
      primer_pedido: r.primer_pedido,
      ultimo_pedido: r.ultimo_pedido,
      dias_sin_comprar,
      frecuencia_dias,
      estado: r.pedidos ? estado(r.pedidos, frecuencia_dias, dias_sin_comprar) : null,
    },
    productos,
    medios_pago: porMedio(medios),
    pedidos,
  });
});

export default router;
