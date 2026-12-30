import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Una caja cerrada solo la corrige un administrador: monto inicial, efectivo contado y observaciones.
let api, admin, vendedor, cerrada;
const libreria = (path) => `/modules/libreria${path}`;
const editar = (id, body, token = admin) => api.request('PUT', libreria(`/cash/${id}`), { token, body });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 1000 } });
  await api.request('POST', libreria('/sales'), {
    token: vendedor,
    body: { payment_method: 'efectivo', items: [{ product_id: 1, qty: 1 }] },
  });
  cerrada = (await api.request('POST', libreria('/cash/close'), { token: vendedor, body: { counted_cash: 4500 } })).body;
});
after(() => api.close());

describe('modificar una caja cerrada', () => {
  test('un vendedor no puede modificarla', async () => {
    const res = await editar(cerrada.id, { counted_cash: 9999 }, vendedor);
    assert.equal(res.status, 403);
    const caja = (await api.request('GET', libreria(`/cash/${cerrada.id}`), { token: admin })).body;
    assert.equal(caja.counted_cash, 4500);
    assert.equal(caja.changes.length, 0);
  });

  test('el admin la corrige: se recalculan esperado y diferencia, y queda el historial', async () => {
    assert.equal(cerrada.expected_cash, 4500);
    const res = await editar(cerrada.id, { opening_amount: 1200, counted_cash: 4600, notes: 'Se contó mal el cambio' });
    assert.equal(res.status, 200);
    assert.equal(res.body.opening_amount, 1200);
    assert.equal(res.body.expected_cash, 4700);
    assert.equal(res.body.counted_cash, 4600);
    assert.equal(res.body.difference, -100);
    assert.equal(res.body.notes, 'Se contó mal el cambio');
    assert.deepEqual(
      res.body.changes.map((c) => [c.field, c.from_value, c.to_value, c.user_name]),
      [
        ['opening_amount', '1000', '1200', 'Administrador'],
        ['counted_cash', '4500', '4600', 'Administrador'],
        ['notes', null, 'Se contó mal el cambio', 'Administrador'],
      ]
    );
    const historial = (await api.request('GET', libreria('/cash/history'), { token: admin })).body;
    assert.equal(historial.find((c) => c.id === cerrada.id).difference, -100);
  });

  test('valida los valores y que haya cambios', async () => {
    assert.equal((await editar(cerrada.id, { counted_cash: -1 })).status, 400);
    assert.equal((await editar(cerrada.id, { opening_amount: 'abc' })).status, 400);
    assert.equal((await editar(cerrada.id, { counted_cash: 4600 })).status, 400);
    assert.equal((await editar(999999, { counted_cash: 1 })).status, 404);
  });

  test('una caja abierta no se edita por acá', async () => {
    const abierta = (await api.request('POST', libreria('/cash/open'), { token: admin, body: { opening_amount: 0 } })).body;
    assert.equal((await editar(abierta.id, { opening_amount: 50 })).status, 409);
  });
});
