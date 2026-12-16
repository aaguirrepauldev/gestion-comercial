import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Después de cobrar, un admin puede corregir el medio de pago de la venta. La caja y las analíticas se recalculan.
const CUADERNO = 1; // librería, por unidad

let api, admin, vendedor, mp, nacion;
const libreria = (path) => `/modules/libreria${path}`;
const sell = (body = {}) =>
  api.request('POST', libreria('/sales'), {
    token: vendedor,
    body: { payment_method: 'efectivo', items: [{ product_id: CUADERNO, qty: 1 }], ...body },
  });
const changePayment = (id, body, token = admin) =>
  api.request('PUT', libreria(`/sales/${id}/payment`), { token, body });
const caja = async () => (await api.request('GET', libreria('/cash/current'), { token: vendedor })).body;
const byMethod = (summary) => Object.fromEntries(summary.sales_by_method.map((m) => [m.payment_method, m.count]));

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
  mp = (await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'Mercado Pago', alias: 'negocio.mp' } })).body;
  nacion = (await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'Banco Nación', cbu: '0110599520000012345678' } })).body;
});
after(() => api.close());

describe('cambiar el medio de pago de una venta', () => {
  test('un vendedor sin permiso no puede cambiarlo', async () => {
    const venta = (await sell()).body;
    const res = await changePayment(venta.id, { payment_method: 'debito' }, vendedor);
    assert.equal(res.status, 403);
    assert.equal((await api.request('GET', libreria(`/sales/${venta.id}`), { token: admin })).body.payment_method, 'efectivo');
  });

  test('el admin lo cambia, queda el historial y la caja se recalcula', async () => {
    const antes = await caja();
    const venta = (await sell()).body;
    const res = await changePayment(venta.id, { payment_method: 'transferencia', cuenta_id: mp.id });
    assert.equal(res.status, 200);
    assert.equal(res.body.payment_method, 'transferencia');
    assert.equal(res.body.cuenta_id, mp.id);
    assert.equal(res.body.cuenta_nombre, 'Mercado Pago · negocio.mp');
    assert.equal(res.body.payment_changes.length, 1);
    assert.equal(res.body.payment_changes[0].from_method, 'efectivo');
    assert.equal(res.body.payment_changes[0].to_method, 'transferencia');
    assert.equal(res.body.payment_changes[0].user_name, 'Administrador');

    const despues = await caja();
    assert.equal(despues.cash_sales, antes.cash_sales);
    assert.equal(despues.expected_cash, antes.expected_cash);
    assert.ok(despues.transfers_by_account.some((t) => t.cuenta_id === mp.id && t.count === 1));

    // De transferencia a otra cuenta, y después a débito (se borra la cuenta).
    const otraCuenta = await changePayment(venta.id, { payment_method: 'transferencia', cuenta_id: nacion.id });
    assert.equal(otraCuenta.body.cuenta_nombre, 'Banco Nación · …5678');
    const debito = await changePayment(venta.id, { payment_method: 'debito', cuenta_id: nacion.id });
    assert.equal(debito.status, 200);
    assert.equal(debito.body.cuenta_id, null);
    assert.equal(debito.body.cuenta_nombre, null);
    assert.equal(debito.body.payment_changes.length, 3);
    assert.equal(byMethod(await caja()).debito, 1);
  });

  test('valida el medio de pago y la cuenta', async () => {
    const venta = (await sell()).body;
    assert.equal((await changePayment(venta.id, { payment_method: 'cheque' })).status, 400);
    assert.equal((await changePayment(venta.id, { payment_method: 'transferencia' })).status, 400); // falta la cuenta
    assert.equal((await changePayment(venta.id, { payment_method: 'transferencia', cuenta_id: 999 })).status, 400);
    assert.equal((await changePayment(venta.id, { payment_method: 'efectivo' })).status, 400); // ya es efectivo
    assert.equal((await changePayment(999999, { payment_method: 'debito' })).status, 404);
  });

  test('no se cambia una venta anulada', async () => {
    const venta = (await sell()).body;
    await api.request('POST', libreria(`/sales/${venta.id}/cancel`), { token: admin });
    assert.equal((await changePayment(venta.id, { payment_method: 'debito' })).status, 409);
  });

  test('las analíticas de clientes toman el medio nuevo', async () => {
    const cliente = (
      await api.request('POST', '/modules/libreria/clientes', { token: admin, body: { nombre: 'Ana', apellido: 'Pérez' } })
    ).body;
    const venta = (await sell({ cliente_id: cliente.id })).body;
    await changePayment(venta.id, { payment_method: 'credito' });
    const { body } = await api.request('GET', `/modules/libreria/clientes/${cliente.id}/analiticas`, { token: admin });
    const medios = JSON.stringify(body);
    assert.ok(medios.includes('credito'));
    assert.ok(!medios.includes('"efectivo"'));
  });

  test('con la caja cerrada no se puede mover plata desde o hacia efectivo, pero sí entre los otros medios', async () => {
    const efectivo = (await sell()).body;
    const tarjeta = (await sell({ payment_method: 'debito' })).body;
    assert.equal(tarjeta.session_status, 'abierta');
    const { expected_cash } = await caja();
    await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: expected_cash } });

    assert.equal((await changePayment(efectivo.id, { payment_method: 'debito' })).status, 409);
    assert.equal((await changePayment(tarjeta.id, { payment_method: 'efectivo' })).status, 409);
    const res = await changePayment(tarjeta.id, { payment_method: 'credito' });
    assert.equal(res.status, 200);
    assert.equal(res.body.payment_method, 'credito');
    // El detalle avisa que la caja está cerrada, para que la pantalla bloquee el efectivo antes de guardar.
    assert.equal(res.body.session_status, 'cerrada');
  });
});

describe('vendedor con permiso para cambiar el medio de pago', () => {
  let vendedorId, otro;
  const setPermiso = (value) =>
    api.request('PUT', `/users/${vendedorId}`, { token: admin, body: { puede_cambiar_pago: value } });

  before(async () => {
    vendedorId = (await api.request('GET', '/auth/me', { token: vendedor })).body.id;
    const creado = await api.request('POST', '/users', {
      token: admin,
      body: { username: 'otro', password: 'otro12345', name: 'Otro', role: 'vendedor', modules: ['libreria'] },
    });
    assert.equal(creado.status, 201);
    assert.equal(creado.body.puede_cambiar_pago, false);
    otro = await api.login('otro', 'otro12345');
    await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
  });

  test('el admin lo habilita en el usuario y el vendedor lo ve en su sesión', async () => {
    const res = await setPermiso(true);
    assert.equal(res.status, 200);
    assert.equal(res.body.puede_cambiar_pago, true);
    assert.equal((await api.request('GET', '/auth/me', { token: vendedor })).body.puede_cambiar_pago, true);
    // Editar otros datos sin mandar el campo no lo apaga.
    await api.request('PUT', `/users/${vendedorId}`, { token: admin, body: { name: 'Librería' } });
    assert.equal((await api.request('GET', '/auth/me', { token: vendedor })).body.puede_cambiar_pago, true);
  });

  test('cambia el medio de pago de una venta propia y queda registrado a su nombre', async () => {
    const venta = (await sell()).body;
    const res = await changePayment(venta.id, { payment_method: 'debito' }, vendedor);
    assert.equal(res.status, 200);
    assert.equal(res.body.payment_method, 'debito');
    assert.equal(res.body.payment_changes.at(-1).user_id, vendedorId);
  });

  test('no puede cambiar una venta de otro vendedor', async () => {
    const ajena = (
      await api.request('POST', libreria('/sales'), {
        token: otro,
        body: { payment_method: 'efectivo', items: [{ product_id: CUADERNO, qty: 1 }] },
      })
    ).body;
    assert.equal((await changePayment(ajena.id, { payment_method: 'debito' }, vendedor)).status, 403);
  });

  test('sin el permiso vuelve a quedar bloqueado', async () => {
    await setPermiso(false);
    const venta = (await sell()).body;
    assert.equal((await changePayment(venta.id, { payment_method: 'debito' }, vendedor)).status, 403);
    await setPermiso(true);
  });

  test('con la caja cerrada no puede, aunque sea entre medios que no son efectivo', async () => {
    const venta = (await sell({ payment_method: 'debito' })).body;
    const { expected_cash } = await caja();
    await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: expected_cash } });
    assert.equal((await changePayment(venta.id, { payment_method: 'credito' }, vendedor)).status, 409);
    assert.equal((await changePayment(venta.id, { payment_method: 'credito' })).status, 200); // el admin sí
  });
});
