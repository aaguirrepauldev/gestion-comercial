import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { db } from '../src/db.js';

// Histórico de ventas por día, semana y mes: solo administradores, sin anuladas, separado por negocio y rubro.
const CUADERNO = 1; // librería, $3500
const BIROME = 3; // librería, $700
const POLLO = 11; // avícola, kg

let api, admin, vendLibreria, vendAvicola, otroNegocio;
const URL = '/modules/libreria/sales/historico';

const sell = (module, token, body) => api.request('POST', `/modules/${module}/sales`, { token, body });
const setFecha = (saleId, when) => db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run(when, saleId);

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
  await api.request('POST', '/modules/libreria/cash/open', { token: otroNegocio, body: { opening_amount: 0 } });

  // Librería, noviembre 2026. Lunes 2/11 al domingo 8/11 es una semana; lunes 9/11 empieza la siguiente.
  const ventas = [
    ['2026-11-02 09:00:00', 'efectivo', [{ product_id: CUADERNO, qty: 1 }]], // 3500
    ['2026-11-02 21:30:00', 'debito', [{ product_id: BIROME, qty: 2 }]], // 1400
    ['2026-11-08 23:59:00', 'transferencia', [{ product_id: BIROME, qty: 1 }]], // 700 (domingo)
    ['2026-11-09 00:00:00', 'efectivo', [{ product_id: CUADERNO, qty: 2 }]], // 7000 (lunes)
    ['2026-10-31 12:00:00', 'credito', [{ product_id: BIROME, qty: 5 }]], // 3500 (octubre)
  ];
  for (const [when, payment_method, items] of ventas) {
    const body = { payment_method, items };
    if (payment_method === 'transferencia') {
      const c = await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'Banco', alias: 'mi.alias' } });
      body.cuenta_id = c.body?.id;
    }
    const res = await sell('libreria', vendLibreria, body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    setFecha(res.body.id, when);
  }
  // Anulada el 2/11: no suma, se informa aparte.
  const anulada = await sell('libreria', vendLibreria, { payment_method: 'efectivo', items: [{ product_id: BIROME, qty: 10 }] });
  await api.request('POST', `/modules/libreria/sales/${anulada.body.id}/cancel`, { token: admin });
  setFecha(anulada.body.id, '2026-11-02 10:00:00');
  // Otro rubro y otro negocio, mismo día: no cuentan.
  const avi = await sell('avicola', vendAvicola, { payment_method: 'efectivo', items: [{ product_id: POLLO, qty: 1 }] });
  setFecha(avi.body.id, '2026-11-02 10:00:00');
});
after(() => api.close());

const get = async (query, token = admin) => {
  const res = await api.request('GET', `${URL}?${query}`, { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

describe('histórico de ventas', () => {
  test('por día: completa días vacíos, desglosa medios y separa anuladas', async () => {
    const h = await get('agrupar=dia&desde=2026-11-01&hasta=2026-11-09');
    assert.equal(h.periodos.length, 9);
    assert.deepEqual(h.periodos.map((p) => p.periodo).slice(0, 2), ['2026-11-01', '2026-11-02']);
    const d2 = h.periodos[1];
    assert.equal(d2.ventas, 2);
    assert.equal(d2.total, 4900);
    assert.equal(d2.ticket_promedio, 2450);
    assert.deepEqual(d2.medios.efectivo, { ventas: 1, total: 3500 });
    assert.deepEqual(d2.medios.debito, { ventas: 1, total: 1400 });
    assert.deepEqual(d2.anuladas, { ventas: 1, total: 7000 });
    assert.equal(h.periodos[0].ventas, 0);
    assert.equal(h.periodos[0].total, 0);
    assert.equal(h.totales.ventas, 4);
    assert.equal(h.totales.total, 12600);
    assert.deepEqual(h.totales.medios.transferencia, { ventas: 1, total: 700 });
  });

  test('por semana: de lunes a domingo, recortada al rango', async () => {
    const h = await get('agrupar=semana&desde=2026-11-01&hasta=2026-11-15');
    assert.deepEqual(
      h.periodos.map((p) => [p.periodo, p.desde, p.hasta, p.ventas, p.total]),
      [
        ['2026-10-26', '2026-11-01', '2026-11-01', 0, 0], // la venta del 31/10 queda fuera del rango
        ['2026-11-02', '2026-11-02', '2026-11-08', 3, 5600],
        ['2026-11-09', '2026-11-09', '2026-11-15', 1, 7000],
      ]
    );
  });

  test('por mes', async () => {
    const h = await get('agrupar=mes&desde=2026-10-01&hasta=2026-11-30');
    assert.deepEqual(
      h.periodos.map((p) => [p.periodo, p.ventas, p.total]),
      [
        ['2026-10-01', 1, 3500],
        ['2026-11-01', 4, 12600],
      ]
    );
    assert.deepEqual(h.totales.medios.credito, { ventas: 1, total: 3500 });
    assert.equal(h.totales.total, 16100);
  });

  test('rango por defecto: 30 días, 12 semanas o 12 meses hasta hoy', async () => {
    assert.equal((await get('agrupar=dia')).periodos.length, 30);
    assert.equal((await get('agrupar=semana')).periodos.length, 12);
    assert.equal((await get('agrupar=mes')).periodos.length, 12);
  });

  test('otro negocio no ve las ventas de este', async () => {
    const h = await get('agrupar=mes&desde=2026-10-01&hasta=2026-11-30', otroNegocio);
    assert.equal(h.totales.ventas, 0);
  });

  test('un vendedor no puede verlo', async () => {
    const res = await api.request('GET', `${URL}?agrupar=dia`, { token: vendLibreria });
    assert.equal(res.status, 403);
  });

  test('valida parámetros', async () => {
    for (const q of ['agrupar=anio', 'desde=2026-13-01', 'desde=2026-11-10&hasta=2026-11-01', 'agrupar=dia&desde=2020-01-01&hasta=2026-01-01']) {
      const res = await api.request('GET', `${URL}?${q}`, { token: admin });
      assert.equal(res.status, 400, q);
    }
  });
});
