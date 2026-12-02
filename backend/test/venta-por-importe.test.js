import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// En los productos por kg el vendedor puede cargar el importe final en lugar del peso de la balanza.
const POLLO = 11; // avícola, por kg

let api, admin, vendedor, precio;
const avicola = (path) => `/modules/avicola${path}`;
const sell = (item) =>
  api.request('POST', avicola('/sales'), {
    token: vendedor,
    body: { payment_method: 'efectivo', items: [{ product_id: POLLO, ...item }] },
  });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('avicola', 'avicola123');
  await api.request('POST', avicola('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
  const products = await api.request('GET', avicola('/products?all=1'), { token: admin });
  precio = products.body.find((p) => p.id === POLLO).price;
});

after(() => api.close());

describe('venta por importe', () => {
  test('cobra el importe exacto aunque el peso se redondee a gramos', async () => {
    const importe = 5000;
    const qty = Math.round((importe / precio) * 1000) / 1000;
    const res = await sell({ qty, importe });
    assert.equal(res.status, 201);
    assert.equal(res.body.total, importe);
  });

  test('rechaza un importe que no coincide con el peso', async () => {
    const res = await sell({ qty: 1, importe: precio * 2 });
    assert.equal(res.status, 400);
  });

  test('rechaza un importe en cero o negativo', async () => {
    assert.equal((await sell({ qty: 1, importe: 0 })).status, 400);
    assert.equal((await sell({ qty: 1, importe: -precio })).status, 400);
  });

  test('sin importe se cobra peso por precio como siempre', async () => {
    const res = await sell({ qty: 0.5 });
    assert.equal(res.status, 201);
    assert.equal(res.body.total, Math.round(precio * 0.5 * 100) / 100);
  });
});
