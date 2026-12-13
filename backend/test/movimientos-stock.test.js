import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { db } from '../src/db.js';

// Grilla de movimientos de stock: todos los movimientos, paginados del lado del servidor y filtrables por fecha.
let api, admin, vendedor, producto;
const libreria = (path) => `/modules/libreria${path}`;
const movimientos = (query, token = admin) => api.request('GET', libreria(`/products/movements?${query}`), { token });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  const res = await api.request('POST', libreria('/products'), {
    token: admin,
    body: { name: 'Goma de borrar paginada', price: 100, stock: 0 },
  });
  producto = res.body.id;
  // 23 ingresos, uno por día del 1 al 23 de noviembre.
  for (let i = 1; i <= 23; i++) {
    const mov = await api.request('POST', libreria(`/products/${producto}/stock`), {
      token: admin,
      body: { type: 'ingreso', qty: 1, note: `día ${i}` },
    });
    assert.equal(mov.status, 200);
  }
  const ids = db.prepare('SELECT id FROM stock_movements WHERE product_id = ? ORDER BY id').all(producto);
  ids.forEach(({ id }, i) =>
    db.prepare('UPDATE stock_movements SET created_at = ? WHERE id = ?').run(`2026-11-${String(i + 1).padStart(2, '0')} 10:00:00`, id)
  );
});
after(() => api.close());

describe('movimientos de stock paginados', () => {
  test('sin page sigue devolviendo la lista', async () => {
    const res = await movimientos(`product_id=${producto}&limit=5`);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.equal(res.body.length, 5);
  });

  test('devuelve páginas de 10, del más reciente al más viejo', async () => {
    const p1 = (await movimientos(`product_id=${producto}&page=1`)).body;
    assert.equal(p1.total, 23);
    assert.equal(p1.pages, 3);
    assert.equal(p1.page_size, 10);
    assert.equal(p1.items.length, 10);
    assert.equal(p1.items[0].note, 'día 23');
    const p3 = (await movimientos(`product_id=${producto}&page=3`)).body;
    assert.equal(p3.items.length, 3);
    assert.equal(p3.items.at(-1).note, 'día 1');
    // Una página fuera de rango devuelve la última.
    const p9 = (await movimientos(`product_id=${producto}&page=9`)).body;
    assert.equal(p9.page, 3);
  });

  test('filtra por rango de fechas inclusive', async () => {
    const res = (await movimientos(`product_id=${producto}&page=1&desde=2026-11-05&hasta=2026-11-09`)).body;
    assert.equal(res.total, 5);
    assert.deepEqual(res.items.map((m) => m.note), ['día 9', 'día 8', 'día 7', 'día 6', 'día 5']);
    const soloDesde = (await movimientos(`product_id=${producto}&page=1&desde=2026-11-20`)).body;
    assert.equal(soloDesde.total, 4);
  });

  test('rechaza fechas inválidas o invertidas', async () => {
    assert.equal((await movimientos('page=1&desde=2026-13-01')).status, 400);
    assert.equal((await movimientos('page=1&desde=2026-11-10&hasta=2026-11-01')).status, 400);
  });

  test('un vendedor también puede consultarlos', async () => {
    const res = await movimientos(`product_id=${producto}&page=1`, vendedor);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 23);
  });
});
