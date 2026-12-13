import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

// Presupuestos: los habilita el superadmin por negocio, tienen cliente obligatorio, precios fijos al emitir,
// vencimiento calculado con la fecha y se convierten en una venta que respeta sus precios.
const CUADERNO = 1; // librería, por unidad, $3500
const UNIVERSITARIO = 2; // librería, por unidad, $5200
const POLLO = 11; // avícola, por kg

let api, superadmin, admin, vendedor, cliente, clienteAvicola;
const lib = (path) => `/modules/libreria${path}`;
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const enDias = (n) => {
  const d = new Date(`${hoy}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const crear = (body, token = vendedor, module = 'libreria') =>
  api.request('POST', `/modules/${module}/presupuestos`, {
    token,
    body: { cliente_id: cliente.id, vence_el: enDias(15), items: [{ product_id: CUADERNO, qty: 2 }], ...body },
  });
const vender = (body, token = vendedor) =>
  api.request('POST', lib('/sales'), { token, body: { payment_method: 'efectivo', ...body } });

before(async () => {
  api = await startServer();
  superadmin = await api.login('superadmin', 'superadmin123');
  admin = await api.login('admin', 'admin123');
  vendedor = await api.login('libreria', 'libreria123');
  cliente = (
    await api.request('POST', lib('/clientes'), { token: vendedor, body: { nombre: 'Ana', apellido: 'Gómez', telefono: '1234' } })
  ).body;
  clienteAvicola = (
    await api.request('POST', '/modules/avicola/clientes', { token: admin, body: { nombre: 'Luis', apellido: 'Díaz' } })
  ).body;
  await api.request('POST', lib('/cash/open'), { token: vendedor, body: { opening_amount: 0 } });
});
after(() => api.close());

describe('presupuestos', () => {
  test('sin habilitar, el negocio no puede usarlos', async () => {
    const me = await api.request('GET', '/auth/me', { token: admin });
    assert.equal(me.body.negocio.presupuestos, false);
    assert.equal((await api.request('GET', lib('/presupuestos'), { token: admin })).status, 403);
    assert.equal((await crear({})).status, 403);
  });

  test('solo el superadmin los habilita, desde Plataforma', async () => {
    assert.equal((await api.request('PUT', '/plataforma/negocios/1', { token: admin, body: { presupuestos: true } })).status, 403);
    const res = await api.request('PUT', '/plataforma/negocios/1', { token: superadmin, body: { presupuestos: true } });
    assert.equal(res.status, 200);
    assert.equal(res.body.presupuestos, true);
    const me = await api.request('GET', '/auth/me', { token: vendedor });
    assert.equal(me.body.negocio.presupuestos, true);
  });

  test('cliente, productos y vencimiento son obligatorios', async () => {
    assert.equal((await crear({ cliente_id: null })).status, 400);
    assert.equal((await crear({ cliente_id: clienteAvicola.id })).status, 400); // cliente de otro rubro
    assert.equal((await crear({ items: [] })).status, 400);
    assert.equal((await crear({ vence_el: '' })).status, 400);
    assert.equal((await crear({ vence_el: enDias(-1) })).status, 400); // antes de la fecha
    assert.equal((await crear({ items: [{ product_id: CUADERNO, qty: 1.5 }] })).status, 400);
    assert.equal((await crear({ items: [{ product_id: POLLO, qty: 1 }] })).status, 404); // producto de otro rubro
  });

  test('se emite con número propio, copia del cliente y precios del momento', async () => {
    const res = await crear({
      items: [
        { product_id: CUADERNO, qty: 2 },
        { product_id: UNIVERSITARIO, qty: 1 },
        { product_id: CUADERNO, qty: 1 },
      ],
      notas: 'Entrega en 48 h',
    });
    assert.equal(res.status, 201);
    const p = res.body;
    assert.equal(p.numero, 1);
    assert.equal(p.fecha, hoy);
    assert.equal(p.estado, 'vigente');
    assert.equal(p.cliente_nombre, 'Gómez, Ana');
    assert.equal(p.cliente_telefono, '1234');
    assert.equal(p.notas, 'Entrega en 48 h');
    assert.equal(p.items.length, 2);
    assert.deepEqual(
      p.items.map((i) => [i.product_id, i.qty, i.unit_price, i.subtotal]),
      [
        [CUADERNO, 3, 3500, 10500],
        [UNIVERSITARIO, 1, 5200, 5200],
      ]
    );
    assert.equal(p.total, 15700);
    assert.equal((await crear({})).body.numero, 2);
  });

  test('un presupuesto con fecha de vencimiento pasada figura vencido', async () => {
    const res = await crear({ fecha: enDias(-30), vence_el: enDias(-1) });
    assert.equal(res.status, 201);
    assert.equal(res.body.estado, 'vencido');
    const vencidos = await api.request('GET', lib('/presupuestos?estado=vencido'), { token: vendedor });
    assert.deepEqual(vencidos.body.map((p) => p.id), [res.body.id]);
    const vigentes = await api.request('GET', lib('/presupuestos?estado=vigente'), { token: vendedor });
    assert.ok(vigentes.body.every((p) => p.estado === 'vigente'));
    const delCliente = await api.request('GET', lib(`/presupuestos?cliente_id=${cliente.id}`), { token: vendedor });
    assert.equal(delCliente.body.length, 3);
  });

  test('al convertirlo, la venta respeta los precios del presupuesto vigente', async () => {
    const p = (await crear({ items: [{ product_id: CUADERNO, qty: 2 }] })).body;
    // Sube el precio después de emitir el presupuesto.
    await api.request('PUT', lib(`/products/${CUADERNO}`), { token: admin, body: { price: 4000 } });
    const venta = await vender({
      presupuesto_id: p.id,
      cliente_id: cliente.id,
      items: [
        { product_id: CUADERNO, qty: 2 },
        { product_id: UNIVERSITARIO, qty: 1 }, // agregado aparte: va a precio actual
      ],
    });
    assert.equal(venta.status, 201);
    assert.equal(venta.body.total, 2 * 3500 + 5200);
    assert.deepEqual(venta.body.presupuesto, { id: p.id, numero: p.numero });
    const convertido = (await api.request('GET', lib(`/presupuestos/${p.id}`), { token: vendedor })).body;
    assert.equal(convertido.estado, 'convertido');
    assert.equal(convertido.sale_id, venta.body.id);
    assert.equal(convertido.sale_numero, venta.body.numero);

    // No se convierte dos veces.
    const otra = await vender({ presupuesto_id: p.id, items: [{ product_id: CUADERNO, qty: 1 }] });
    assert.equal(otra.status, 409);

    // Si se anula la venta, el presupuesto vuelve a estar vigente.
    assert.equal((await api.request('POST', lib(`/sales/${venta.body.id}/cancel`), { token: admin })).status, 200);
    const devuelto = (await api.request('GET', lib(`/presupuestos/${p.id}`), { token: vendedor })).body;
    assert.equal(devuelto.estado, 'vigente');
    assert.equal(devuelto.sale_id, null);
  });

  test('un presupuesto vencido se puede convertir, pero a precios actuales', async () => {
    const p = (await crear({ fecha: enDias(-30), vence_el: enDias(-1) })).body;
    assert.equal(p.items[0].unit_price, 4000); // se emitió con el precio nuevo
    await api.request('PUT', lib(`/products/${CUADERNO}`), { token: admin, body: { price: 4500 } });
    const venta = await vender({ presupuesto_id: p.id, items: [{ product_id: CUADERNO, qty: 2 }] });
    assert.equal(venta.status, 201);
    assert.equal(venta.body.total, 9000);
  });

  test('solo el admin anula, y no uno ya convertido', async () => {
    const p = (await crear({})).body;
    assert.equal((await api.request('POST', lib(`/presupuestos/${p.id}/cancel`), { token: vendedor })).status, 403);
    const res = await api.request('POST', lib(`/presupuestos/${p.id}/cancel`), { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.estado, 'anulado');
    assert.equal((await vender({ presupuesto_id: p.id, items: [{ product_id: CUADERNO, qty: 1 }] })).status, 409);

    const q = (await crear({})).body;
    await vender({ presupuesto_id: q.id, items: [{ product_id: CUADERNO, qty: 2 }] });
    assert.equal((await api.request('POST', lib(`/presupuestos/${q.id}/cancel`), { token: admin })).status, 409);
  });

  test('otro negocio no ve los presupuestos ajenos', async () => {
    const reg = await api.request('POST', '/auth/registro', {
      body: { negocio: 'Otra librería', modules: ['libreria'], name: 'Otra', username: 'otra', password: 'clave-otra-1' },
    });
    const otro = reg.body.token;
    assert.equal((await api.request('GET', lib('/presupuestos'), { token: otro })).status, 403);
    await api.request('PUT', `/plataforma/negocios/${reg.body.user.negocio.id}`, { token: superadmin, body: { presupuestos: true } });
    assert.deepEqual((await api.request('GET', lib('/presupuestos'), { token: otro })).body, []);
    assert.equal((await api.request('GET', lib('/presupuestos/1'), { token: otro })).status, 404);
  });
});
