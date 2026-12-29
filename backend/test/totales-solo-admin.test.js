import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Los totales de ventas (del día, de la caja, por medio de pago, de los clientes) solo los ve un administrador.
// El vendedor sigue viendo el total de cada venta y lo que necesita para cerrar la caja (efectivo esperado).
const CUADERNO = 1; // librería, $3500
const BIROME = 3; // librería, $700

let api, admin, vendedor, clienteId;
const libreria = (path) => `/modules/libreria${path}`;
const get = async (path, token) => {
  const res = await api.request('GET', libreria(path), { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 1000 } });
  const c = await api.request('POST', libreria('/clientes'), { token: vendedor, body: { nombre: 'Ana', apellido: 'Pérez' } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  clienteId = c.body.id;
  for (const [payment_method, product_id, qty] of [['efectivo', CUADERNO, 1], ['debito', BIROME, 2]]) {
    const res = await api.request('POST', libreria('/sales'), {
      token: vendedor,
      body: { payment_method, cliente_id: clienteId, items: [{ product_id, qty }] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.total, product_id === CUADERNO ? 3500 : 1400); // el total de cada venta sí lo ve
  }
});
after(() => api.close());

describe('totales de ventas solo para administradores', () => {
  test('inicio: el vendedor ve cantidades, el admin también los importes', async () => {
    const v = await get('/dashboard', vendedor);
    assert.equal(v.today.count, 2);
    assert.equal(v.today.total, undefined);
    assert.ok(v.last7Days.every((d) => d.total === undefined && typeof d.count === 'number'));
    assert.ok(v.topProducts.length > 0 && v.topProducts.every((p) => p.total === undefined && p.qty > 0));
    assert.equal(v.cash.sales_total, undefined);
    assert.equal(v.cash.expected_cash, 4500);

    const a = await get('/dashboard', admin);
    assert.equal(a.today.total, 4900);
    assert.equal(a.cash.sales_total, 4900);
  });

  test('caja abierta: el vendedor ve el efectivo esperado pero no lo cobrado por medio de pago', async () => {
    const v = await get('/cash/current', vendedor);
    for (const campo of ['sales_total', 'sales_by_method', 'transfers_by_account']) assert.equal(v[campo], undefined, campo);
    assert.deepEqual(v.cobros_anteriores, { count: 0 });
    assert.equal(v.sales_count, 2);
    assert.equal(v.cash_sales, 3500);
    assert.equal(v.expected_cash, 4500);

    const a = await get('/cash/current', admin);
    assert.equal(a.sales_total, 4900);
    assert.equal(a.sales_by_method.length, 2);
  });

  test('cierre y cajas anteriores: el vendedor cierra sin ver el total vendido', async () => {
    const res = await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: 4500 } });
    assert.equal(res.status, 200);
    assert.equal(res.body.difference, 0);
    assert.equal(res.body.sales_total, undefined);

    const [vh] = await get('/cash/history', vendedor);
    assert.equal(vh.sales_total, undefined);
    assert.equal(vh.expected_cash, 4500);
    assert.equal((await get(`/cash/${vh.id}`, vendedor)).sales_by_method, undefined);

    const [ah] = await get('/cash/history', admin);
    assert.equal(ah.sales_total, 4900);
    assert.equal((await get(`/cash/${ah.id}`, admin)).sales_total, 4900);
  });

  test('analíticas de clientes: el vendedor ve pedidos y frecuencia, no lo facturado', async () => {
    const v = await get('/clientes/analiticas', vendedor);
    assert.equal(v.resumen.pedidos, 2);
    assert.equal(v.resumen.total, undefined);
    assert.equal(v.resumen.ticket_promedio, undefined);
    assert.ok(v.medios_pago.every((m) => m.total === undefined && m.pedidos > 0));
    assert.ok(v.productos.every((p) => p.total === undefined));
    assert.equal(v.clientes[0].pedidos, 2);
    assert.equal(v.clientes[0].total, undefined);

    const a = await get('/clientes/analiticas', admin);
    assert.equal(a.resumen.total, 4900);
    assert.equal(a.clientes[0].total, 4900);
  });

  test('el histórico de ventas sigue siendo solo para el admin', async () => {
    const res = await api.request('GET', libreria('/sales/historico'), { token: vendedor });
    assert.equal(res.status, 403);
  });
});
