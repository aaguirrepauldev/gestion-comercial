import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Productos que no controlan stock (p. ej. pollo y supremas en la avícola): se venden aunque no haya existencias.
const POLLO = 11; // avícola, kg, stock 85.5, mínimo 20

let api, admin, vendedor;
const avicola = (path) => `/modules/avicola${path}`;
const getProduct = async (id) =>
  (await api.request('GET', avicola('/products?all=1'), { token: admin })).body.find((p) => p.id === id);
const sell = (qty) =>
  api.request('POST', avicola('/sales'), {
    token: vendedor,
    body: { payment_method: 'efectivo', items: [{ product_id: POLLO, qty }] },
  });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('avicola', 'avicola123');
  await api.request('POST', avicola('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
});

describe('control de stock del rubro (switch de Ventas)', () => {
  test('por defecto está apagado: se vende más que el stock y no se descuenta', async () => {
    const settings = await api.request('GET', avicola('/settings'), { token: vendedor });
    assert.deepEqual(settings.body, { control_stock: 0 });
    const before = await getProduct(POLLO);
    const res = await sell(100);
    assert.equal(res.status, 201);
    assert.equal((await getProduct(POLLO)).stock, before.stock);
    const dash = await api.request('GET', avicola('/dashboard'), { token: admin });
    assert.deepEqual(dash.body.lowStock, []);
  });

  test('solo un admin lo cambia', async () => {
    const res = await api.request('PUT', avicola('/settings'), { token: vendedor, body: { control_stock: true } });
    assert.equal(res.status, 403);
  });

  test('una venta sin control no repone stock al anularse aunque después se active', async () => {
    const before = await getProduct(POLLO);
    const sale = await sell(1);
    await api.request('PUT', avicola('/settings'), { token: admin, body: { control_stock: true } });
    const cancel = await api.request('POST', avicola(`/sales/${sale.body.id}/cancel`), { token: admin });
    assert.equal(cancel.status, 200);
    assert.equal((await getProduct(POLLO)).stock, before.stock);
  });
});

describe('producto sin control de stock (con el rubro controlando)', () => {
  after(() => api.close());

  test('por defecto un producto controla stock y no se vende de más', async () => {
    assert.equal((await getProduct(POLLO)).track_stock, 1);
    assert.equal((await sell(100)).status, 409);
  });

  test('sin control de stock se vende cualquier cantidad y el stock no cambia', async () => {
    const put = await api.request('PUT', avicola(`/products/${POLLO}`), { token: admin, body: { track_stock: false } });
    assert.equal(put.status, 200);
    assert.equal(put.body.track_stock, 0);

    const before = await getProduct(POLLO);
    const res = await sell(100);
    assert.equal(res.status, 201);
    assert.equal((await getProduct(POLLO)).stock, before.stock);

    const cancel = await api.request('POST', avicola(`/sales/${res.body.id}/cancel`), { token: admin });
    assert.equal(cancel.status, 200);
    assert.equal((await getProduct(POLLO)).stock, before.stock);
  });

  test('no aparece en stock bajo ni admite movimientos', async () => {
    const low = await api.request('GET', avicola('/products?low=1'), { token: admin });
    assert.ok(!low.body.some((p) => p.id === POLLO));
    const mov = await api.request('POST', avicola(`/products/${POLLO}/stock`), {
      token: admin,
      body: { type: 'ingreso', qty: 1 },
    });
    assert.equal(mov.status, 400);
  });

  test('sin controlar stock se crea aunque el stock mínimo y el costo vengan vacíos', async () => {
    const res = await api.request('POST', avicola('/products'), {
      token: admin,
      body: { code: '', name: 'Menudos', category: '', unit: 'kg', cost: '', price: '1500', stock: '', min_stock: '', track_stock: 0 },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const p = await getProduct(res.body.id);
    assert.equal(p.track_stock, 0);
    assert.equal(p.min_stock, 0);
    assert.equal(p.cost, 0);
  });

  test('editar otros datos no cambia la opción', async () => {
    await api.request('PUT', avicola(`/products/${POLLO}`), { token: admin, body: { price: 3700 } });
    assert.equal((await getProduct(POLLO)).track_stock, 0);
  });
});
