import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { db } from '../src/db.js';
import { addDays, todayLocal } from '../src/time.js';

// Analíticas de clientes: frecuencia de pedidos, productos que suelen llevar y medios de pago.
const CUADERNO = 1; // librería, $3500
const BIROME = 3; // librería, $700
const POLLO = 11; // avícola, kg, $3600/kg

let api, admin, vendLibreria, vendAvicola, otroNegocio, perez, gomez;

const sell = (module, token, body) => api.request('POST', `/modules/${module}/sales`, { token, body });
// Corre la fecha de una venta hacia atrás para simular pedidos de otros días.
const backdate = (saleId, days) =>
  db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run(`${addDays(todayLocal(), -days)} 10:00:00`, saleId);

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendLibreria = await api.login('libreria', 'libreria123');
  vendAvicola = await api.login('avicola', 'avicola123');
  await api.request('POST', '/modules/libreria/cash/open', { token: vendLibreria, body: { opening_amount: 0 } });
  await api.request('POST', '/modules/avicola/cash/open', { token: vendAvicola, body: { opening_amount: 0 } });
  const reg = await api.request('POST', '/auth/registro', {
    body: { negocio: 'Otro negocio', modules: ['libreria'], name: 'Otra', username: 'otra', password: 'clave-otra-1' },
  });
  otroNegocio = reg.body.token;

  perez = (await api.request('POST', '/modules/libreria/clientes', { token: admin, body: { nombre: 'Juan', apellido: 'Pérez' } })).body;
  gomez = (await api.request('POST', '/modules/avicola/clientes', { token: admin, body: { nombre: 'Ana', apellido: 'Gómez' } })).body;

  // Pérez: 3 pedidos en librería, hace 20, 10 y 0 días (cada 10 días), casi siempre en efectivo y siempre cuaderno.
  const pedidosPerez = [
    [20, 'efectivo', [{ product_id: CUADERNO, qty: 2 }]],
    [10, 'efectivo', [{ product_id: CUADERNO, qty: 1 }, { product_id: BIROME, qty: 3 }]],
    [0, 'debito', [{ product_id: CUADERNO, qty: 1 }]],
  ];
  for (const [dias, payment_method, items] of pedidosPerez) {
    const res = await sell('libreria', vendLibreria, { payment_method, items, cliente_id: perez.id });
    assert.equal(res.status, 201);
    backdate(res.body.id, dias);
  }
  // Gómez: 2 pedidos en avícola hace 60 y 50 días (cada 10 días): ya está atrasada.
  for (const dias of [60, 50]) {
    const res = await sell('avicola', vendAvicola, {
      payment_method: 'debito', items: [{ product_id: POLLO, qty: 1 }], cliente_id: gomez.id,
    });
    backdate(res.body.id, dias);
  }
  // Una venta sin cliente, que cuenta para el porcentaje pero no para los clientes.
  await sell('libreria', vendLibreria, { payment_method: 'efectivo', items: [{ product_id: BIROME, qty: 1 }] });
  // Una venta anulada de Pérez no cuenta.
  const anulada = await sell('libreria', vendLibreria, {
    payment_method: 'credito', items: [{ product_id: BIROME, qty: 10 }], cliente_id: perez.id,
  });
  await api.request('POST', `/modules/libreria/sales/${anulada.body.id}/cancel`, { token: admin });
});
after(() => api.close());

const get = async (url, token = admin) => {
  const res = await api.request('GET', url, { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

describe('analíticas de clientes', () => {
  const LIB = '/modules/libreria/clientes';
  const AVI = '/modules/avicola/clientes';

  test('resumen, frecuencia y estado de cada cliente, por rubro', async () => {
    const data = await get(`${LIB}/analiticas?dias=90`);
    assert.equal(data.periodo.dias, 90);
    assert.equal(data.resumen.clientes, 1);
    assert.equal(data.resumen.pedidos, 3);
    assert.equal(data.resumen.ventas, 4);
    assert.equal(data.resumen.recurrentes, 1);
    assert.equal(data.resumen.frecuencia_promedio_dias, 10);
    assert.equal(data.resumen.atrasados, 0);
    const [p] = data.clientes;
    assert.equal(p.nombre, 'Pérez, Juan');
    assert.equal(p.pedidos, 3);
    assert.equal(p.total, 3500 * 4 + 700 * 3);
    assert.equal(p.frecuencia_dias, 10);
    assert.equal(p.dias_sin_comprar, 0);
    assert.equal(p.medio_preferido, 'efectivo');
    assert.equal(p.estado, 'al_dia');

    const avi = await get(`${AVI}/analiticas?dias=90`);
    assert.equal(avi.resumen.clientes, 1);
    assert.equal(avi.resumen.pedidos, 2);
    assert.equal(avi.resumen.atrasados, 1);
    const [g] = avi.clientes;
    assert.equal(g.nombre, 'Gómez, Ana');
    assert.equal(g.dias_sin_comprar, 50);
    assert.equal(g.estado, 'atrasado');
  });

  test('medios de pago y productos más pedidos por clientes', async () => {
    const data = await get(`${LIB}/analiticas?dias=90`);
    assert.deepEqual(
      data.medios_pago.map((m) => [m.payment_method, m.pedidos]),
      [['efectivo', 2], ['debito', 1]]
    );
    assert.equal(data.productos[0].name, 'Cuaderno Rivadavia ABC 50 hojas');
    assert.equal(data.productos[0].pedidos, 3);
    assert.equal(data.productos[0].qty, 4);
  });

  test('el período filtra los pedidos viejos', async () => {
    assert.deepEqual((await get(`${LIB}/analiticas?dias=30`)).clientes.map((c) => c.nombre), ['Pérez, Juan']);
    assert.deepEqual((await get(`${AVI}/analiticas?dias=30`)).clientes, []);
    // Un período inválido usa el de 90 días.
    assert.equal((await get(`${LIB}/analiticas?dias=7`)).periodo.dias, 90);
    assert.equal((await get(`${LIB}/analiticas?dias=0`)).periodo.desde, null);
  });

  test('detalle de un cliente: productos que suele pedir, medios de pago y últimos pedidos', async () => {
    const data = await get(`${LIB}/${perez.id}/analiticas?dias=90`);
    assert.equal(data.cliente.label, 'Pérez, Juan');
    assert.equal(data.resumen.pedidos, 3);
    assert.equal(data.resumen.frecuencia_dias, 10);
    assert.deepEqual(data.productos.map((p) => [p.name, p.pedidos]), [
      ['Cuaderno Rivadavia ABC 50 hojas', 3],
      ['Birome BIC azul', 1],
    ]);
    assert.deepEqual(data.medios_pago.map((m) => [m.payment_method, m.pedidos]), [['efectivo', 2], ['debito', 1]]);
    assert.equal(data.pedidos.length, 3);
    assert.equal(data.pedidos[0].payment_method, 'debito');
  });

  test('un cliente de otro rubro no se ve, y cada vendedor entra solo a sus rubros', async () => {
    assert.equal((await api.request('GET', `${LIB}/${gomez.id}/analiticas`, { token: admin })).status, 404);
    assert.equal((await api.request('GET', `${AVI}/analiticas`, { token: vendLibreria })).status, 403);
    assert.deepEqual((await get(`${LIB}/analiticas?dias=90`, vendLibreria)).clientes.map((c) => c.nombre), ['Pérez, Juan']);
  });

  test('otro negocio no ve nada', async () => {
    const data = await get(`${LIB}/analiticas`, otroNegocio);
    assert.equal(data.resumen.pedidos, 0);
    assert.deepEqual(data.clientes, []);
    assert.equal((await api.request('GET', `${LIB}/${perez.id}/analiticas`, { token: otroNegocio })).status, 404);
  });
});
