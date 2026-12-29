import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Ventas pendientes de pago: se registran sin cobrar (descuentan stock, no suman a la caja), quedan en la
// lista de morosidad y se cobran después en la caja abierta del día del cobro.
const CUADERNO = 1; // librería, por unidad

let api, admin, vendedor;
const libreria = (path) => `/modules/libreria${path}`;
const sell = (body = {}) =>
  api.request('POST', libreria('/sales'), {
    token: vendedor,
    body: { payment_method: 'efectivo', items: [{ product_id: CUADERNO, qty: 1 }], ...body },
  });
const pagar = (id, body, token = vendedor) => api.request('POST', libreria(`/sales/${id}/pago`), { token, body });
const caja = async () => (await api.request('GET', libreria('/cash/current'), { token: vendedor })).body;
const pendientes = async () => (await api.request('GET', libreria('/sales/pendientes'), { token: vendedor })).body;
const stock = async () =>
  (await api.request('GET', libreria('/products'), { token: vendedor })).body.find((p) => p.id === CUADERNO).stock;

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 1000 } });
});
after(() => api.close());

describe('ventas pendientes de pago', () => {
  let venta;

  test('se registra sin medio de pago, descuenta stock y no suma a la caja', async () => {
    const stockAntes = await stock();
    const antes = await caja();
    const res = await sell({ payment_method: 'pendiente' });
    assert.equal(res.status, 201);
    venta = res.body;
    assert.equal(venta.pago_estado, 'pendiente');
    assert.equal(venta.payment_method, null);
    assert.equal(venta.pago_session_id, null);
    assert.equal(await stock(), stockAntes - 1);

    const despues = await caja();
    assert.equal(despues.expected_cash, antes.expected_cash);
    assert.equal(despues.sales_total, antes.sales_total);
    assert.deepEqual(despues.pendientes, { count: 1, total: venta.total });
  });

  test('aparece en la lista de morosidad, aunque no tenga cliente', async () => {
    const lista = await pendientes();
    assert.equal(lista.length, 1);
    assert.equal(lista[0].id, venta.id);
    assert.equal(lista[0].cliente_id, null);
    assert.equal(lista[0].dias, 0);
  });

  test('no se le puede cambiar el medio de pago: hay que registrar el pago', async () => {
    const res = await api.request('PUT', libreria(`/sales/${venta.id}/payment`), {
      token: admin,
      body: { payment_method: 'debito' },
    });
    assert.equal(res.status, 409);
  });

  test('se cobra en la caja abierta del día del cobro, aunque la de la venta ya se haya cerrado', async () => {
    const cajaVenta = await caja();
    await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: cajaVenta.expected_cash } });

    const sinCaja = await pagar(venta.id, { payment_method: 'efectivo' });
    assert.equal(sinCaja.status, 409);

    await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
    const nueva = await caja();
    const res = await pagar(venta.id, { payment_method: 'efectivo' });
    assert.equal(res.status, 200);
    assert.equal(res.body.pago_estado, 'pagada');
    assert.equal(res.body.payment_method, 'efectivo');
    assert.equal(res.body.pago_session_id, nueva.id);
    assert.equal(res.body.session_id, cajaVenta.id);
    assert.equal(res.body.pagada_por_name, 'Vendedor Librería');
    assert.ok(res.body.pagada_at);

    const despues = await caja();
    assert.equal(despues.cash_sales, venta.total);
    assert.equal(despues.expected_cash, venta.total);
    assert.deepEqual(despues.cobros_anteriores, { count: 1, total: venta.total });

    // La caja de la venta (ya cerrada) no cambia: la venta salió de sus pendientes y no suma ahí.
    const cerrada = (await api.request('GET', libreria(`/cash/${cajaVenta.id}`), { token: admin })).body;
    assert.equal(cerrada.sales_total, cajaVenta.sales_total);
    assert.equal(cerrada.pendientes.count, 0);

    // La venta aparece en la lista de las dos cajas: en la de la venta y en la del cobro (con su número).
    const lista = async (id) => (await api.request('GET', libreria(`/sales?session_id=${id}`), { token: admin })).body;
    const enCobro = (await lista(nueva.id)).find((s) => s.id === venta.id);
    assert.ok(enCobro, 'el cobro tiene que aparecer en la caja en la que entró la plata');
    assert.equal(enCobro.pago_session_numero, nueva.numero);
    assert.ok((await lista(cajaVenta.id)).some((s) => s.id === venta.id));
    // Y en las ventas de hoy (se cobró hoy).
    const hoy = (await api.request('GET', libreria('/sales'), { token: vendedor })).body;
    assert.ok(hoy.some((s) => s.id === venta.id));

    assert.deepEqual(await pendientes(), []);
    assert.equal((await pagar(venta.id, { payment_method: 'efectivo' })).status, 409);
  });

  test('una venta pendiente se puede anular aunque su caja esté cerrada, y repone el stock', async () => {
    const otra = (await sell({ payment_method: 'pendiente' })).body;
    const cajaActual = await caja();
    await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: cajaActual.expected_cash } });
    await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });

    const stockAntes = await stock();
    const res = await api.request('POST', libreria(`/sales/${otra.id}/cancel`), { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'anulada');
    assert.equal(await stock(), stockAntes + 1);
    assert.deepEqual(await pendientes(), []);
    assert.equal((await pagar(otra.id, { payment_method: 'efectivo' })).status, 409);
  });

  test('el histórico la cuenta el día de la venta, en la columna pendiente mientras no se cobra', async () => {
    const otra = (await sell({ payment_method: 'pendiente' })).body;
    const hist = async () => (await api.request('GET', libreria('/sales/historico'), { token: admin })).body.totales;
    const antes = await hist();
    assert.equal(antes.medios.pendiente.total, otra.total);
    await pagar(otra.id, { payment_method: 'debito' });
    const despues = await hist();
    assert.equal(despues.medios.pendiente.total, 0);
    assert.equal(despues.total, antes.total);
  });
});
