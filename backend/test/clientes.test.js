import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Clientes de cada rubro del negocio: se cargan en el rubro y se pueden asociar (opcionalmente) a una venta de ese rubro.
const CUADERNO = 1; // librería, por unidad

let api, admin, vendedor, otroNegocio, perez;
const sell = (body, token = vendedor) =>
  api.request('POST', '/modules/libreria/sales', {
    token,
    body: { payment_method: 'efectivo', items: [{ product_id: CUADERNO, qty: 1 }], ...body },
  });

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  await api.request('POST', '/modules/libreria/cash/open', { token: vendedor, body: { opening_amount: 0 } });
  const reg = await api.request('POST', '/auth/registro', {
    body: { negocio: 'Otro negocio', modules: ['libreria'], name: 'Otra', username: 'otra', password: 'clave-otra-1' },
  });
  otroNegocio = reg.body.token;
});
after(() => api.close());

describe('clientes', () => {
  test('nombre y apellido son obligatorios; dirección y teléfono no', async () => {
    assert.equal((await api.request('POST', '/modules/libreria/clientes', { token: vendedor, body: { nombre: 'Juan' } })).status, 400);
    assert.equal((await api.request('POST', '/modules/libreria/clientes', { token: vendedor, body: { apellido: 'Pérez' } })).status, 400);
    const telMalo = { nombre: 'Juan', apellido: 'Pérez', telefono: 'llamar' };
    assert.equal((await api.request('POST', '/modules/libreria/clientes', { token: vendedor, body: telMalo })).status, 400);

    const res = await api.request('POST', '/modules/libreria/clientes', {
      token: vendedor,
      body: { nombre: ' Juan ', apellido: 'Pérez', direccion: 'San Martín 123', telefono: '+54 11 4444-5555' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.nombre, 'Juan');
    perez = res.body;
    const sinDatos = await api.request('POST', '/modules/libreria/clientes', { token: admin, body: { nombre: 'Ana', apellido: 'Gómez' } });
    assert.equal(sinDatos.status, 201);
    assert.equal(sinDatos.body.direccion, null);
  });

  test('se listan ordenados por apellido y se buscan por cualquier dato', async () => {
    const { body } = await api.request('GET', '/modules/libreria/clientes', { token: vendedor });
    assert.deepEqual(body.map((c) => c.apellido), ['Gómez', 'Pérez']);
    const busca = async (q) =>
      (await api.request('GET', `/modules/libreria/clientes?q=${encodeURIComponent(q)}`, { token: vendedor })).body.map((c) => c.apellido);
    assert.deepEqual(await busca('juan pérez'), ['Pérez']);
    assert.deepEqual(await busca('PEREZ'), ['Pérez']);
    assert.deepEqual(await busca('san martin 123'), ['Pérez']);
    assert.deepEqual(await busca('4444'), ['Pérez']);
    assert.deepEqual(await busca('san martin 123 x'), []);
    assert.deepEqual(await busca('%'), []);
  });

  test('otro negocio no los ve ni los edita', async () => {
    assert.deepEqual((await api.request('GET', '/modules/libreria/clientes', { token: otroNegocio })).body, []);
    assert.equal((await api.request('GET', `/modules/libreria/clientes/${perez.id}`, { token: otroNegocio })).status, 404);
    const put = await api.request('PUT', `/modules/libreria/clientes/${perez.id}`, { token: otroNegocio, body: { nombre: 'x' } });
    assert.equal(put.status, 404);
    assert.equal((await sell({ cliente_id: perez.id }, otroNegocio)).status, 400);
  });

  test('cada rubro tiene sus propios clientes', async () => {
    const avicola = (await api.request('GET', '/modules/avicola/clientes?all=1', { token: admin })).body;
    assert.deepEqual(avicola, []);
    assert.equal((await api.request('GET', `/modules/avicola/clientes/${perez.id}`, { token: admin })).status, 404);
    const put = await api.request('PUT', `/modules/avicola/clientes/${perez.id}`, { token: admin, body: { nombre: 'x' } });
    assert.equal(put.status, 404);
    // Un vendedor de librería no entra a los clientes de la avícola.
    assert.equal((await api.request('GET', '/modules/avicola/clientes', { token: vendedor })).status, 403);
    const pollo = await api.request('POST', '/modules/avicola/clientes', { token: admin, body: { nombre: 'Rosa', apellido: 'Díaz' } });
    assert.equal(pollo.status, 201);
    assert.equal(pollo.body.module, 'avicola');
    // Un cliente de la avícola no se puede elegir en una venta de la librería.
    assert.equal((await sell({ cliente_id: pollo.body.id })).status, 400);
    const libreria = (await api.request('GET', '/modules/libreria/clientes', { token: vendedor })).body;
    assert.deepEqual(libreria.map((c) => c.apellido), ['Gómez', 'Pérez']);
  });

  test('la venta puede llevar un cliente, que queda con su nombre y dirección', async () => {
    const sinCliente = await sell({});
    assert.equal(sinCliente.status, 201);
    assert.equal(sinCliente.body.cliente_id, null);

    assert.equal((await sell({ cliente_id: 9999 })).status, 400);
    const res = await sell({ cliente_id: perez.id });
    assert.equal(res.status, 201);
    assert.equal(res.body.cliente_id, perez.id);
    assert.equal(res.body.cliente_nombre, 'Pérez, Juan');
    assert.equal(res.body.cliente_direccion, 'San Martín 123');

    // Editar el cliente no cambia las ventas ya hechas.
    const edit = await api.request('PUT', `/modules/libreria/clientes/${perez.id}`, { token: vendedor, body: { direccion: 'Belgrano 50' } });
    assert.equal(edit.body.direccion, 'Belgrano 50');
    assert.equal(edit.body.telefono, '+54 11 4444-5555');
    const venta = await api.request('GET', `/modules/libreria/sales/${res.body.id}`, { token: vendedor });
    assert.equal(venta.body.cliente_direccion, 'San Martín 123');
  });

  test('un cliente dado de baja no aparece ni se puede elegir', async () => {
    await api.request('PUT', `/modules/libreria/clientes/${perez.id}`, { token: admin, body: { active: false } });
    const activos = (await api.request('GET', '/modules/libreria/clientes', { token: vendedor })).body;
    assert.deepEqual(activos.map((c) => c.apellido), ['Gómez']);
    const todos = (await api.request('GET', '/modules/libreria/clientes?all=1', { token: vendedor })).body;
    assert.equal(todos.length, 2);
    assert.equal((await sell({ cliente_id: perez.id })).status, 400);
  });
});
