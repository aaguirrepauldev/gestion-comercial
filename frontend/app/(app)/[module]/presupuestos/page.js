'use client';

import { useCallback, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/constants';
import { day, money, qty } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { loadTicket, saveTicket, ticketKey } from '@/lib/ticket';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';
import ClientePicker from '@/components/ClientePicker';
import PresupuestoPrint, { numeroPresupuesto } from '@/components/PresupuestoPrint';

// Presupuestos del rubro: se arman con productos y cliente, tienen fecha y vencimiento, y se imprimen en A4 o se
// guardan como PDF desde el diálogo de impresión. Un presupuesto vigente se convierte en venta con sus precios.
// Los habilita el superadmin por negocio.

const ESTADOS = {
  vigente: { label: 'Vigente', badge: 'ok' },
  vencido: { label: 'Vencido', badge: 'warn' },
  convertido: { label: 'Convertido', badge: '' },
  anulado: { label: 'Anulado', badge: 'danger' },
};
const FILTROS = [['', 'Todos'], ['vigente', 'Vigentes'], ['vencido', 'Vencidos'], ['convertido', 'Convertidos'], ['anulado', 'Anulados']];
const DIAS_VALIDEZ = 15;

// Fecha 'YYYY-MM-DD' en la hora de este equipo.
const hoy = () => new Date().toLocaleDateString('en-CA');
function sumarDias(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function EstadoBadge({ estado }) {
  const e = ESTADOS[estado] ?? { label: estado, badge: '' };
  return <span className={`badge ${e.badge}`}>{e.label}</span>;
}

export default function PresupuestosPage() {
  const { module } = useParams();
  const { user } = useAuth();
  const [filtro, setFiltro] = useState('');
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState(null);
  const [printing, setPrinting] = useState(null);
  const stopPrinting = useCallback(() => setPrinting(null), []);
  const lista = useLoad(
    () => (user.negocio?.presupuestos ? moduleApi(module, `/presupuestos${filtro ? `?estado=${filtro}` : ''}`) : []),
    [module, filtro, user.negocio?.presupuestos]
  );

  if (!user.negocio?.presupuestos) {
    return <div className="alert warn">Los presupuestos no están habilitados para este negocio. Pedile al soporte que los active.</div>;
  }

  const open = async (p) => setDetail(await moduleApi(module, `/presupuestos/${p.id}`));

  return (
    <>
      <header className="page-header">
        <h1>Presupuestos</h1>
        {!creating && (
          <div className="form-actions">
            <button className="btn primary" onClick={() => setCreating(true)}>
              + Nuevo presupuesto
            </button>
          </div>
        )}
      </header>

      {creating ? (
        <NuevoPresupuesto
          module={module}
          onCancel={() => setCreating(false)}
          onSaved={(p) => {
            setCreating(false);
            lista.reload();
            setDetail(p);
            setPrinting(p);
          }}
        />
      ) : (
        <section className="card">
          <div className="filters presupuesto-filtros" role="group" aria-label="Estado">
            {FILTROS.map(([key, label]) => (
              <button
                key={key}
                className={`btn small ${filtro === key ? 'primary' : 'outline'}`}
                aria-pressed={filtro === key}
                onClick={() => setFiltro(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {lista.error && <div className="alert error">{lista.error.message}</div>}
          {lista.data?.length === 0 ? (
            <p className="muted">No hay presupuestos{filtro ? ' con ese estado' : ''}.</p>
          ) : (
            <div>
              <table className="hover">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Vence</th>
                    <th className="num">Ítems</th>
                    <th className="num">Total</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {(lista.data ?? []).map((p) => (
                    <tr key={p.id} onClick={() => open(p)} className={p.estado === 'anulado' ? 'struck' : ''}>
                      <td>{p.numero}</td>
                      <td>{day(p.fecha)}</td>
                      <td>{p.cliente_nombre}</td>
                      <td>{day(p.vence_el)}</td>
                      <td className="num">{p.items_count}</td>
                      <td className="num">{money(p.total)}</td>
                      <td>
                        <EstadoBadge estado={p.estado} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {detail && (
        <PresupuestoDetalle
          module={module}
          presupuesto={detail}
          onClose={() => setDetail(null)}
          onPrint={() => setPrinting(detail)}
          onChanged={(p) => {
            setDetail(p);
            lista.reload();
          }}
        />
      )}

      {printing && <PresupuestoPrint module={module} presupuesto={printing} onDone={stopPrinting} />}
    </>
  );
}

// Arma un presupuesto: productos del rubro (a su precio actual, que queda fijo), cliente obligatorio, fecha,
// vencimiento y observaciones. Los productos por kg se cargan en kg con decimales.
function NuevoPresupuesto({ module, onCancel, onSaved }) {
  const products = useLoad(() => moduleApi(module, '/products'), [module]);
  const clientes = useLoad(() => moduleApi(module, '/clientes'), [module]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]); // [{ product, qty: string }]
  const [cliente, setCliente] = useState(null);
  const [fecha, setFecha] = useState(hoy);
  const [venceEl, setVenceEl] = useState(() => sumarDias(hoy(), DIAS_VALIDEZ));
  const [notas, setNotas] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products.data ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.code?.toLowerCase().includes(q));
  }, [products.data, search]);

  const lines = cart.map((l) => {
    const n = Number(l.qty.replace(',', '.'));
    return { ...l, n, subtotal: Number.isFinite(n) ? Math.round(n * l.product.price * 100) / 100 : 0 };
  });
  const total = lines.reduce((acc, l) => acc + l.subtotal, 0);
  const invalid = lines.some((l) => !(l.n > 0) || (l.product.unit === 'unidad' && !Number.isInteger(l.n)));

  function add(product) {
    setError('');
    setCart((c) => {
      const existing = c.find((l) => l.product.id === product.id);
      if (existing) {
        return c.map((l) => (l === existing ? { ...l, qty: String(Number(l.qty.replace(',', '.')) + 1) } : l));
      }
      return [...c, { product, qty: '1' }];
    });
  }
  const updateQty = (id, value) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, qty: value } : l)));
  const remove = (id) => setCart((c) => c.filter((l) => l.product.id !== id));

  // Al cambiar la fecha, el vencimiento se corre la misma cantidad de días.
  function changeFecha(value) {
    if (value && fecha && venceEl) {
      const dias = Math.round((Date.parse(venceEl) - Date.parse(fecha)) / 86_400_000);
      setVenceEl(sumarDias(value, Math.max(dias, 0)));
    }
    setFecha(value);
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const p = await moduleApi(module, '/presupuestos', {
        method: 'POST',
        body: {
          cliente_id: cliente?.id,
          fecha,
          vence_el: venceEl,
          notas,
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.n })),
        },
      });
      onSaved(p);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="presupuesto-editor">
      <div className="card">
        <input
          className="search"
          placeholder="Buscar por nombre o código…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />
        <div className="product-grid">
          {filtered.map((p) => (
            <button key={p.id} className="product-tile" onClick={() => add(p)}>
              <span className="name">{p.name}</span>
              <span className="price">
                {money(p.price)}
                {p.unit === 'kg' ? ' /kg' : ''}
              </span>
            </button>
          ))}
          {products.data && filtered.length === 0 && <p className="muted">Sin resultados.</p>}
        </div>
      </div>

      <div className="card cart">
        <div className="cart-header">
          <h2>Nuevo presupuesto</h2>
        </div>

        <ClientePicker
          clientes={clientes.data ?? []}
          value={cliente}
          onChange={setCliente}
          onCreated={clientes.reload}
          required
        />

        <div className="presupuesto-fechas">
          <label>
            Fecha
            <input type="date" value={fecha} onChange={(e) => changeFecha(e.target.value)} required />
          </label>
          <label>
            Válido hasta
            <input type="date" value={venceEl} min={fecha} onChange={(e) => setVenceEl(e.target.value)} required />
          </label>
        </div>

        <div className="cart-items">
          {lines.length === 0 ? (
            <p className="muted">Seleccioná productos para agregarlos.</p>
          ) : (
            <table>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.product.id}>
                    <td>
                      {l.product.name}
                      <div className="small muted">
                        {money(l.product.price)}
                        {l.product.unit === 'kg' ? ' /kg' : ''}
                      </div>
                    </td>
                    <td className="qty-cell">
                      <div className="qty-field">
                        <input
                          className="qty-input"
                          inputMode="decimal"
                          value={l.qty}
                          aria-label={`Cantidad de ${l.product.name}`}
                          onChange={(e) => updateQty(l.product.id, e.target.value)}
                        />
                        <span className="small muted">{l.product.unit === 'kg' ? 'kg' : 'u.'}</span>
                      </div>
                    </td>
                    <td className="num">{money(l.subtotal)}</td>
                    <td>
                      <button className="btn ghost small" onClick={() => remove(l.product.id)} aria-label="Quitar">
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="cart-total">
          <span>Total</span>
          <strong>{money(total)}</strong>
        </div>

        <label className="presupuesto-notas">
          Observaciones (opcional)
          <textarea rows={2} maxLength={500} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </label>

        {error && <div className="alert error">{error}</div>}
        {invalid && <p className="small danger">Revisá las cantidades (los productos por unidad van enteros).</p>}

        <div className="form-actions">
          <button className="btn outline" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button
            className="btn primary"
            onClick={save}
            disabled={busy || !cliente || lines.length === 0 || invalid || !fecha || !venceEl}
          >
            {busy ? 'Guardando…' : 'Guardar e imprimir'}
          </button>
        </div>
        {!cliente && lines.length > 0 && <p className="small muted">Elegí el cliente del presupuesto.</p>}
      </div>
    </section>
  );
}

function PresupuestoDetalle({ module, presupuesto: p, onClose, onPrint, onChanged }) {
  const { user } = useAuth();
  const router = useRouter();
  const dialog = useDialog();
  const convertible = p.estado === 'vigente' || p.estado === 'vencido';

  async function anular() {
    const ok = await dialog.confirm({
      title: `¿Anular el presupuesto #${p.numero}?`,
      message: 'Queda en el listado como anulado y ya no se puede convertir en venta.',
      confirmLabel: 'Anular presupuesto',
      danger: true,
    });
    if (!ok) return;
    try {
      onChanged(await moduleApi(module, `/presupuestos/${p.id}/cancel`, { method: 'POST' }));
    } catch (err) {
      dialog.alert({ title: 'No se pudo anular el presupuesto', message: err.message, danger: true });
    }
  }

  // Pasa los productos y el cliente al ticket de Ventas. Si el presupuesto sigue vigente, cada línea lleva su
  // precio; la venta queda vinculada al presupuesto al cobrarla.
  async function convertir() {
    const key = ticketKey(user, module);
    const actual = loadTicket(key);
    if (actual.cart.length > 0) {
      const ok = await dialog.confirm({
        title: 'Ya hay un ticket en curso',
        message: 'Si seguís, se reemplaza el ticket que estás armando en Ventas por los productos de este presupuesto.',
        confirmLabel: 'Reemplazar ticket',
      });
      if (!ok) return;
    }
    if (p.estado === 'vencido') {
      const ok = await dialog.confirm({
        title: 'El presupuesto está vencido',
        message: `Venció el ${day(p.vence_el)}. La venta se va a cobrar a los precios actuales.`,
        confirmLabel: 'Seguir',
      });
      if (!ok) return;
    }
    try {
      const [products, cliente] = await Promise.all([
        moduleApi(module, '/products'),
        moduleApi(module, `/clientes/${p.cliente_id}`).catch(() => null),
      ]);
      const byId = new Map(products.map((x) => [x.id, x]));
      const faltan = p.items.filter((i) => !byId.has(i.product_id));
      const vigente = p.estado === 'vigente';
      const cart = p.items
        .filter((i) => byId.has(i.product_id))
        .map((i) => ({
          product: byId.get(i.product_id),
          // En Ventas los productos por kg se cargan en gramos.
          qty: String(i.unit === 'kg' ? Math.round(i.qty * 1000) : i.qty),
          ...(vigente && { precio: i.unit_price }),
        }));
      if (cart.length === 0) throw new Error('Los productos de este presupuesto ya no están a la venta.');
      if (faltan.length > 0) {
        await dialog.alert({
          title: 'Hay productos que ya no están a la venta',
          message: `No se pasan al ticket: ${faltan.map((i) => i.product_name).join(', ')}.`,
        });
      }
      saveTicket(key, {
        cart,
        payment: actual.payment,
        cuentaId: '',
        cliente: cliente?.active ? cliente : null,
        presupuesto: { id: p.id, numero: p.numero, vigente },
      });
      router.push(`/${module}/ventas`);
    } catch (err) {
      dialog.alert({ title: 'No se pudo pasar a Ventas', message: err.message, danger: true });
    }
  }

  return (
    <Modal title={`Presupuesto #${p.numero}`} onClose={onClose}>
      <div className="venta-detalle">
        <div className="venta-pago">
          <EstadoBadge estado={p.estado} />
          {p.estado === 'convertido' && <span className="venta-cuenta">Venta #{p.sale_numero}</span>}
          {p.estado === 'anulado' && <span className="venta-cuenta">Anulado por {p.cancelled_by_name}</span>}
        </div>
        <dl className="venta-meta">
          <div>
            <dt>Fecha</dt>
            <dd>{day(p.fecha)}</dd>
          </div>
          <div>
            <dt>Válido hasta</dt>
            <dd>{day(p.vence_el)}</dd>
          </div>
          <div>
            <dt>Hecho por</dt>
            <dd>{p.user_name}</dd>
          </div>
          <div className="venta-meta-cliente">
            <dt>Cliente</dt>
            <dd>
              {p.cliente_nombre}
              {p.cliente_direccion && <span className="muted"> · {p.cliente_direccion}</span>}
              {p.cliente_telefono && <span className="muted"> · {p.cliente_telefono}</span>}
            </dd>
          </div>
        </dl>
        <table className="venta-items">
          <thead>
            <tr>
              <th>Producto</th>
              <th className="num col-cant">Cantidad</th>
              <th className="num col-precio">Precio</th>
              <th className="num">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {p.items.map((i) => (
              <tr key={i.id}>
                <td>
                  <span className="item-nombre">{i.product_name}</span>
                  <span className="item-sub muted small">
                    {qty(i.qty, i.unit)} × {money(i.unit_price)}
                  </span>
                </td>
                <td className="num col-cant">{qty(i.qty, i.unit)}</td>
                <td className="num col-precio muted">{money(i.unit_price)}</td>
                <td className="num strong">{money(i.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="venta-total">
          <span>Total</span>
          <strong>{money(p.total)}</strong>
        </div>
        {p.notas && <p className="small">Observaciones: {p.notas}</p>}
        <div className="row-actions venta-acciones">
          <button className="btn outline" onClick={onPrint} title="En el diálogo de impresión elegí «Guardar como PDF»">
            Imprimir / PDF
          </button>
          {convertible && (
            <button className="btn primary" onClick={convertir}>
              Convertir en venta
            </button>
          )}
          {user.role === 'admin' && convertible && (
            <button className="btn danger push-end" onClick={anular}>
              Anular
            </button>
          )}
        </div>
        <p className="small muted">
          Presupuesto N° {numeroPresupuesto(p.numero)} de {MODULES[module].name}. Para guardarlo como PDF, en el diálogo
          de impresión elegí «Guardar como PDF».
        </p>
      </div>
    </Modal>
  );
}
