import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { parseBarcode } from '../src/routes/products.js';

let api, admin;
const libreria = (path) => `/modules/libreria${path}`;
const avicola = (path) => `/modules/avicola${path}`;
const crear = (body, mod = libreria) => api.request('POST', mod('/products'), { token: admin, body });
const productos = async (q = '') =>
  (await api.request('GET', libreria(`/products?all=1${q ? `&q=${encodeURIComponent(q)}` : ''}`), { token: admin })).body;

before(async () => {
  api = await startServer();
  admin = await api.login('admin', 'admin123');
});
after(() => api.close());

describe('código de barras de los productos', () => {
  test('se limpia lo que escribe el lector y se rechaza lo que no es un código', () => {
    assert.equal(parseBarcode(' 7790 0001 '), '77900001');
    assert.equal(parseBarcode('012345678905'), '012345678905');
    assert.equal(parseBarcode(''), null);
    assert.equal(parseBarcode(undefined), null);
    assert.throws(() => parseBarcode('ñandú'), /inválido/);
  });

  let cuaderno;
  test('se guarda al crear y se puede buscar por él', async () => {
    const res = await crear({ name: 'Cuaderno con EAN', price: 1000, barcode: '7790001000017' });
    assert.equal(res.status, 201);
    cuaderno = res.body;
    assert.equal(cuaderno.barcode, '7790001000017');
    const found = await productos('7790001000017');
    assert.deepEqual(found.map((p) => p.id), [cuaderno.id]);
  });

  test('no se repite dentro del rubro, pero sí en otro rubro', async () => {
    const repetido = await crear({ name: 'Otro', price: 10, barcode: '7790001000017' });
    assert.equal(repetido.status, 409);
    assert.match(repetido.body.error, /Cuaderno con EAN/);
    const otroRubro = await crear({ name: 'Mismo código en avícola', price: 10, barcode: '7790001000017' }, avicola);
    assert.equal(otroRubro.status, 201);
  });

  test('se edita, se borra y no choca consigo mismo', async () => {
    const put = (body) => api.request('PUT', libreria(`/products/${cuaderno.id}`), { token: admin, body });
    assert.equal((await put({ price: 1200 })).body.barcode, '7790001000017');
    assert.equal((await put({ barcode: '7790001000024' })).body.barcode, '7790001000024');
    assert.equal((await put({ barcode: '' })).body.barcode, null);
    const otro = await crear({ name: 'Lápiz', price: 100, barcode: '7790001000031' });
    assert.equal((await put({ barcode: '7790001000031' })).status, 409);
    assert.equal((await put({ barcode: '7790001000017' })).status, 200);
    assert.ok(otro.body.id);
  });

  test('la importación por CSV carga, identifica y valida códigos de barras', async () => {
    const rows = [
      { line: 2, code: '', barcode: '7790001000017', name: 'Cuaderno con EAN', price: '1.500' },
      { line: 3, code: 'LIB-900', barcode: '7790001000048', name: 'Goma', price: '300' },
      { line: 4, code: 'LIB-901', barcode: '7790001000048', name: 'Goma repetida', price: '300' },
      { line: 5, code: 'LIB-902', barcode: '7790001000031', name: 'Usa el del lápiz', price: '300' },
    ];
    const res = await api.request('POST', libreria('/products/import'), { token: admin, body: { rows } });
    assert.equal(res.status, 201);
    const [actualiza, crea, repetida, ocupado] = res.body.rows;
    assert.equal(actualiza.action, 'update');
    assert.equal(actualiza.id, cuaderno.id);
    assert.equal(crea.action, 'create');
    assert.match(repetida.error, /repetido/);
    assert.match(ocupado.error, /Lápiz/);
    const goma = (await productos('LIB-900'))[0];
    assert.equal(goma.barcode, '7790001000048');
    assert.equal((await productos('7790001000017'))[0].price, 1500);
  });
});
