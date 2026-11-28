import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Cuentas que reciben transferencias: el admin las carga y el vendedor elige una al cobrar con transferencia.
const CUADERNO = 1; // librería, por unidad

let api, admin, vendedor, otroNegocio, mp, nacion;
const libreria = (path) => `/modules/libreria${path}`;
const sell = (body, token = vendedor) =>
  api.request('POST', libreria('/sales'), {
    token,
    body: { payment_method: 'transferencia', items: [{ product_id: CUADERNO, qty: 1 }], ...body },
  });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', libreria('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
  const reg = await api.request('POST', '/auth/registro', {
    body: { negocio: 'Otro negocio', modules: ['libreria'], name: 'Otra', username: 'otra', password: 'clave-otra-1' },
  });
  otroNegocio = reg.body.token;
});
after(() => api.close());

describe('cuentas para transferencias', () => {
  test('sin cuentas cargadas se puede cobrar con transferencia sin elegir cuenta', async () => {
    const res = await sell({});
    assert.equal(res.status, 201);
    assert.equal(res.body.cuenta_id, null);
  });

  test('solo un admin las carga, y se validan alias y CBU', async () => {
    const body = { nombre: 'Mercado Pago', alias: 'Negocio.MP' };
    assert.equal((await api.request('POST', '/cuentas', { token: vendedor, body })).status, 403);
    assert.equal((await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'X' } })).status, 400);
    assert.equal((await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'X', cbu: '123' } })).status, 400);
    assert.equal((await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'X', alias: 'a b' } })).status, 400);
    const ambos = await api.request('POST', '/cuentas', {
      token: admin,
      body: { nombre: 'X', alias: 'negocio.x', cbu: '0110599520000012345678' },
    });
    assert.equal(ambos.status, 400);

    const res = await api.request('POST', '/cuentas', { token: admin, body });
    assert.equal(res.status, 201);
    assert.equal(res.body.alias, 'negocio.mp');
    mp = res.body;
    nacion = (
      await api.request('POST', '/cuentas', {
        token: admin,
        body: { nombre: 'Banco Nación', cbu: '0110 5995 2000 0012 3456 78' },
      })
    ).body;
    assert.equal(nacion.cbu, '0110599520000012345678');
  });

  test('el vendedor ve las cuentas activas de su negocio, y otro negocio no las ve', async () => {
    const { body } = await api.request('GET', '/cuentas', { token: vendedor });
    assert.deepEqual(body.map((c) => c.nombre), ['Banco Nación', 'Mercado Pago']);
    assert.deepEqual((await api.request('GET', '/cuentas', { token: otroNegocio })).body, []);
    assert.equal((await api.request('PUT', `/cuentas/${mp.id}`, { token: otroNegocio, body: { nombre: 'x' } })).status, 404);
  });

  test('con cuentas cargadas, la transferencia pide elegir una del negocio', async () => {
    assert.equal((await sell({})).status, 400);
    assert.equal((await sell({ cuenta_id: 9999 })).status, 400);
    const res = await sell({ cuenta_id: mp.id });
    assert.equal(res.status, 201);
    assert.equal(res.body.cuenta_id, mp.id);
    assert.equal(res.body.cuenta_nombre, 'Mercado Pago · negocio.mp');
    // En efectivo no se guarda cuenta aunque venga.
    const efectivo = await sell({ payment_method: 'efectivo', cuenta_id: mp.id });
    assert.equal(efectivo.body.cuenta_id, null);
  });

  test('la caja separa las transferencias por cuenta', async () => {
    await sell({ cuenta_id: nacion.id });
    await sell({ cuenta_id: mp.id });
    const { body } = await api.request('GET', libreria('/cash/current'), { token: vendedor });
    const porCuenta = Object.fromEntries(body.transfers_by_account.map((t) => [t.cuenta_nombre, t.count]));
    assert.deepEqual(porCuenta, { 'Mercado Pago · negocio.mp': 2, 'Banco Nación · …5678': 1, 'Sin cuenta indicada': 1 });
  });

  test('al editar se puede pasar de alias a CBU, pero no quedar con los dos', async () => {
    const otra = (await api.request('POST', '/cuentas', { token: admin, body: { nombre: 'Brubank', alias: 'negocio.bru' } })).body;
    const conAmbos = await api.request('PUT', `/cuentas/${otra.id}`, { token: admin, body: { cbu: '1430001713000000000011' } });
    assert.equal(conAmbos.status, 400);
    const res = await api.request('PUT', `/cuentas/${otra.id}`, {
      token: admin,
      body: { alias: '', cbu: '1430001713000000000011', active: false },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.alias, null);
    assert.equal(res.body.cbu, '1430001713000000000011');
  });

  test('editar o dar de baja una cuenta no cambia las ventas ya hechas', async () => {
    const res = await api.request('PUT', `/cuentas/${mp.id}`, { token: admin, body: { nombre: 'MP', active: false } });
    assert.equal(res.status, 200);
    assert.equal(res.body.alias, 'negocio.mp');
    assert.equal((await sell({ cuenta_id: mp.id })).status, 400);
    assert.deepEqual((await api.request('GET', '/cuentas', { token: vendedor })).body.map((c) => c.nombre), ['Banco Nación']);
    const todas = await api.request('GET', '/cuentas?all=1', { token: admin });
    assert.equal(todas.body.length, 3);
    const ventas = await api.request('GET', libreria('/sales'), { token: vendedor });
    assert.ok(ventas.body.some((s) => s.cuenta_nombre === 'Mercado Pago · negocio.mp'));
  });
});
