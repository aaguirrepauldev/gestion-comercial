'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PAYMENT_METHODS } from '@/lib/constants';
import { money, qty, time } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { loadTicket, saveTicket, ticketKey } from '@/lib/ticket';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';
import Receipt from '@/components/Receipt';
import ClientePicker from '@/components/ClientePicker';
import SalesTable from '@/components/SalesTable';
import CambiarMedioPago, { CambiosMedioPago } from '@/components/CambiarMedioPago';
import VentasHistorico from '@/components/VentasHistorico';

export default function VentasPage() {
  const dialog = useDialog();
  const { module } = useParams();
  const { user } = useAuth();
  const [tab, setTab] = useState('vender'); // 'historico' solo para administradores
  const products = useLoad(() => moduleApi(module, '/products'), [module]);
  const cash = useLoad(() => moduleApi(module, '/cash/current'), [module]);
  const sales = useLoad(() => moduleApi(module, '/sales'), [module]);
  const settings = useLoad(() => moduleApi(module, '/settings'), [module]);
  const cuentas = useLoad(() => api('/cuentas'), []);
  const clientes = useLoad(() => moduleApi(module, '/clientes'), [module]);
  const controlStock = Boolean(settings.data?.control_stock);
  const [savingSetting, setSavingSetting] = useState(false);

  const [search, setSearch] = useState('');
  // El ticket en curso se recupera del navegador: no se pierde al ir a otra sección y volver.
  const storageKey = ticketKey(user, module);
  const [saved] = useState(() => loadTicket(storageKey));
  const [cart, setCart] = useState(saved.cart); // [{ product, qty: string }]
  const [payment, setPayment] = useState(saved.payment);
  const [cuentaId, setCuentaId] = useState(saved.cuentaId); // cuenta que recibió la transferencia
  const [cliente, setCliente] = useState(saved.cliente); // cliente (opcional) de la venta
  const [message, setMessage] = useState(null);
  const [messageHover, setMessageHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [editingPayment, setEditingPayment] = useState(false); // formulario para cambiar el medio de pago abierto
  const qtyInputs = useRef(new Map()); // product_id -> input de cantidad del ticket
  const [focusId, setFocusId] = useState(null);
  const [printing, setPrinting] = useState(null); // venta cuyo comprobante se está imprimiendo
  const [autoPrint, setAutoPrint] = useState(true);
  const stopPrinting = useCallback(() => setPrinting(null), []);

  // Guarda el ticket en cada cambio (al cobrar o vaciarlo queda borrado).
  useEffect(() => {
    saveTicket(storageKey, { cart, payment, cuentaId, cliente });
  }, [storageKey, cart, payment, cuentaId, cliente]);

  // Si se cobra o se cambia el ticket en otra pestaña del navegador, esta lo sigue (evita cobrarlo dos veces).
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== storageKey) return;
      const t = loadTicket(storageKey);
      setCart(t.cart);
      setPayment(t.payment);
      setCuentaId(t.cuentaId);
      setCliente(t.cliente);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [storageKey]);

  // Al llegar los productos, las líneas guardadas toman el precio y los datos actuales; las de productos
  // que ya no están (dados de baja) se sacan del ticket.
  useEffect(() => {
    if (!products.data) return;
    const byId = new Map(products.data.map((p) => [p.id, p]));
    setCart((c) => {
      const next = c.filter((l) => byId.has(l.product.id)).map((l) => ({ ...l, product: byId.get(l.product.id) }));
      const same = next.length === c.length && next.every((l, i) => l.product === c[i].product);
      return same ? c : next;
    });
  }, [products.data]);

  // El cliente guardado en el ticket toma sus datos actuales; si lo dieron de baja, se saca.
  useEffect(() => {
    if (!clientes.data) return;
    setCliente((c) => (c ? (clientes.data.find((x) => x.id === c.id) ?? null) : c));
  }, [clientes.data]);

  // El aviso de venta registrada se cierra solo a los 5 segundos. Mientras el mouse está encima o se está
  // imprimiendo el comprobante, la cuenta se frena y vuelve a empezar al salir. Los errores quedan hasta cerrarlos.
  useEffect(() => {
    if (message?.type !== 'ok' || messageHover || printing) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message, messageHover, printing]);
  useEffect(() => {
    if (!message) setMessageHover(false);
  }, [message]);

  // Recuerda en este equipo si se imprime el comprobante al cobrar.
  useEffect(() => {
    try {
      if (localStorage.getItem('gc_auto_print') === '0') setAutoPrint(false);
    } catch {}
  }, []);
  function toggleAutoPrint(value) {
    setAutoPrint(value);
    try {
      localStorage.setItem('gc_auto_print', value ? '1' : '0');
    } catch {}
  }

  // Lleva el foco a la cantidad de una línea recién agregada (para cargar el peso de los productos por kg).
  useEffect(() => {
    if (focusId === null) return;
    const input = qtyInputs.current.get(focusId);
    input?.focus();
    input?.select();
    setFocusId(null);
  }, [focusId, cart]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (products.data ?? []).filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.code?.toLowerCase().includes(q)
    );
  }, [products.data, search]);

  // En los productos por kg el peso se carga en gramos; n queda siempre en la unidad del producto (kg o unidades).
  const lines = cart.map((l) => {
    const entered = Number(l.qty.replace(',', '.'));
    // Por importe: se carga lo que se cobra y el peso sale de dividir por el precio (a gramos, como la balanza).
    if (l.product.unit === 'kg' && l.mode === '$') {
      const importe = Math.round(entered * 100) / 100;
      const n = Math.round((importe / l.product.price) * 1000) / 1000;
      return { ...l, n, importe, subtotal: Number.isFinite(importe) && importe > 0 ? importe : 0 };
    }
    const n = l.product.unit === 'kg' ? entered / 1000 : entered;
    return { ...l, n, subtotal: Number.isFinite(n) ? n * l.product.price : 0 };
  });
  const total = lines.reduce((acc, l) => acc + l.subtotal, 0);

  // Con transferencia, el vendedor elige la cuenta que recibió el pago (si el negocio cargó alguna).
  const cuentasActivas = cuentas.data ?? [];
  const pideCuenta = payment === 'transferencia' && cuentasActivas.length > 0;
  const unicaCuenta = cuentasActivas.length === 1 ? String(cuentasActivas[0].id) : '';
  const cuentaElegida = pideCuenta ? cuentaId || unicaCuenta : '';
  const faltaCuenta = pideCuenta && !cuentaElegida;

  function addToCart(product) {
    setMessage(null);
    // Los productos por kg se agregan sin cantidad y con el foco en el peso, en lugar de sumar 1 kg.
    if (product.unit === 'kg') {
      setCart((c) => (c.some((l) => l.product.id === product.id) ? c : [...c, { product, qty: '' }]));
      setFocusId(product.id);
      return;
    }
    setCart((c) => {
      const existing = c.find((l) => l.product.id === product.id);
      if (existing) {
        return c.map((l) => (l === existing ? { ...l, qty: String(Number(l.qty.replace(',', '.')) + 1) } : l));
      }
      return [...c, { product, qty: '1' }];
    });
  }

  const updateQty = (id, value) => setCart((c) => c.map((l) => (l.product.id === id ? { ...l, qty: value } : l)));
  // Cambia entre cargar gramos o importe; el valor escrito se borra porque ya no significa lo mismo.
  const setMode = (id, mode) => {
    setCart((c) => c.map((l) => (l.product.id === id ? { ...l, mode, qty: '' } : l)));
    setFocusId(id);
  };
  const removeLine = (id) => setCart((c) => c.filter((l) => l.product.id !== id));

  async function clearCart() {
    const ok = await dialog.confirm({
      title: '¿Vaciar el ticket?',
      message: 'Se sacan todos los productos del ticket en curso.',
      confirmLabel: 'Vaciar',
      danger: true,
    });
    if (!ok) return;
    setCart([]);
    setCuentaId('');
    setCliente(null);
    setMessage(null);
  }

  async function checkout() {
    setBusy(true);
    setMessage(null);
    try {
      const sale = await moduleApi(module, '/sales', {
        method: 'POST',
        body: {
          payment_method: payment,
          ...(cuentaElegida && { cuenta_id: Number(cuentaElegida) }),
          ...(cliente && { cliente_id: cliente.id }),
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.n, ...(l.importe !== undefined && { importe: l.importe }) })),
        },
      });
      setCart([]);
      // Cada transferencia pide elegir la cuenta de nuevo, para no anotarla en la equivocada.
      setCuentaId('');
      setCliente(null);
      setMessage({ type: 'ok', text: `Venta #${sale.numero} registrada por ${money(sale.total)}`, sale });
      if (autoPrint) setPrinting(sale);
      products.reload();
      sales.reload();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      // Si dieron de baja una cuenta mientras tanto, se actualiza la lista.
      if (payment === 'transferencia') cuentas.reload();
      if (cliente) clientes.reload();
    } finally {
      setBusy(false);
    }
  }

  async function cancelSale(sale) {
    const ok = await dialog.confirm({
      title: `¿Anular la venta #${sale.numero}?`,
      message: `Se anula la venta por ${money(sale.total)} y se repone el stock.`,
      confirmLabel: 'Anular venta',
      danger: true,
    });
    if (!ok) return;
    try {
      await moduleApi(module, `/sales/${sale.id}/cancel`, { method: 'POST' });
      setDetail(null);
      sales.reload();
      products.reload();
    } catch (err) {
      dialog.alert({ title: 'No se pudo anular la venta', message: err.message, danger: true });
    }
  }

  // Switch del rubro: con el control apagado se vende cualquier producto aunque no tenga stock.
  async function toggleControlStock(value) {
    setSavingSetting(true);
    try {
      await moduleApi(module, '/settings', { method: 'PUT', body: { control_stock: value } });
      settings.reload();
    } catch (err) {
      dialog.alert({ title: 'No se pudo cambiar el control de stock', message: err.message, danger: true });
    } finally {
      setSavingSetting(false);
    }
  }

  const openSale = async (s) => {
    setEditingPayment(false);
    setDetail(await moduleApi(module, `/sales/${s.id}`));
  };

  const cashClosed = cash.data === null && !cash.loading;
  // El admin cambia el medio de pago de cualquier venta. Un vendedor con el permiso, solo de las suyas
  // y mientras la caja de esa venta siga abierta (el servidor valida lo mismo).
  const puedeCambiarPago = (sale) =>
    sale.status === 'completada' &&
    (user.role === 'admin' ||
      (user.puede_cambiar_pago && sale.user_id === user.id && cash.data?.id === sale.session_id));
  const invalid = lines.some((l) => !(l.n > 0) || (l.product.unit === 'unidad' && !Number.isInteger(l.n)));
  const missingWeight = lines.some((l) => l.product.unit === 'kg' && l.qty.trim() === '');

  return (
    <>
      <header className="page-header">
        <h1>Ventas</h1>
        {settings.data && (
          <label
            className="switch"
            title={user.role === 'admin' ? undefined : 'Solo un administrador puede cambiarlo'}
          >
            <input
              type="checkbox"
              role="switch"
              checked={controlStock}
              disabled={user.role !== 'admin' || savingSetting}
              onChange={(e) => toggleControlStock(e.target.checked)}
            />
            <span className="switch-track" aria-hidden="true" />
            Controlar stock
          </label>
        )}
      </header>

      {user.role === 'admin' && (
        <div className="tabs" role="tablist">
          {[
            ['vender', '🧾 Vender'],
            ['historico', '📈 Histórico'],
          ].map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'on' : ''}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'historico' && user.role === 'admin' ? (
        <VentasHistorico module={module} onSelectSale={openSale} />
      ) : (
        <>
          {cashClosed && (
            <div className="alert warn">
              La caja está cerrada. <Link href={`/${module}/caja`}>Abrí la caja</Link> para poder vender.
            </div>
          )}

          <section className="pos">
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
                  <button
                    key={p.id}
                    className="product-tile"
                    onClick={() => addToCart(p)}
                    disabled={(controlStock && p.track_stock && p.stock <= 0) || cashClosed}
                  >
                    <span className="name">{p.name}</span>
                    <span className="price">
                      {money(p.price)}
                      {p.unit === 'kg' ? ' /kg' : ''}
                    </span>
                    {controlStock &&
                      (p.track_stock ? (
                        <span className={`small ${p.stock <= p.min_stock ? 'danger' : 'muted'}`}>
                          Stock: {qty(p.stock, p.unit)}
                        </span>
                      ) : (
                        <span className="small muted">Sin control de stock</span>
                      ))}
                  </button>
                ))}
                {filtered.length === 0 && <p className="muted">Sin resultados.</p>}
              </div>
            </div>

            <div className="card cart">
              <div className="cart-header">
                <h2>Ticket</h2>
                {cart.length > 0 && (
                  <button className="btn ghost small" onClick={clearCart}>
                    Vaciar
                  </button>
                )}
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
                                ref={(el) => (el ? qtyInputs.current.set(l.product.id, el) : qtyInputs.current.delete(l.product.id))}
                                placeholder={l.product.unit === 'kg' ? (l.mode === '$' ? 'Importe' : 'Gramos') : ''}
                                inputMode="decimal"
                                value={l.qty}
                                onChange={(e) => updateQty(l.product.id, e.target.value)}
                              />
                              {l.product.unit === 'kg' ? (
                                <span className="seg" role="group" aria-label="Cargar por peso o por importe">
                                  {[
                                    ['g', 'Por peso (gramos)'],
                                    ['$', 'Por importe ($)'],
                                  ].map(([m, title]) => {
                                    const on = (l.mode === '$' ? '$' : 'g') === m;
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        title={title}
                                        aria-pressed={on}
                                        className={on ? 'on' : ''}
                                        onClick={() => !on && setMode(l.product.id, m)}
                                      >
                                        {m}
                                      </button>
                                    );
                                  })}
                                </span>
                              ) : (
                                <span className="small muted">u.</span>
                              )}
                            </div>
                            {l.mode === '$' && l.n > 0 && (
                              <div className="small muted">≈ {Math.round(l.n * 1000)} g</div>
                            )}
                          </td>
                          <td className="num">{money(l.subtotal)}</td>
                          <td>
                            <button className="btn ghost small" onClick={() => removeLine(l.product.id)}>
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

              <ClientePicker
                clientes={clientes.data ?? []}
                value={cliente}
                onChange={setCliente}
                onCreated={clientes.reload}
                disabled={cashClosed}
              />

              <div className="payment-methods">
                {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                  <button
                    key={key}
                    className={`btn ${payment === key ? 'primary' : 'outline'} small`}
                    onClick={() => setPayment(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {pideCuenta && (
                <label className="cuenta-select">
                  Cuenta que recibió la transferencia
                  <select value={cuentaElegida} onChange={(e) => setCuentaId(e.target.value)}>
                    {!unicaCuenta && <option value="">Elegí la cuenta…</option>}
                    {cuentasActivas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                        {c.alias ? ` · ${c.alias}` : c.cbu ? ` · …${c.cbu.slice(-4)}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {payment === 'transferencia' && cuentas.data?.length === 0 && user.role === 'admin' && (
                <p className="small muted">
                  Podés cargar tus alias y CBU en <Link href="/cuentas">Cuentas</Link> para elegir en cuál entró cada
                  transferencia.
                </p>
              )}

              {message && (
                <div
                  className={`alert ${message.type} alert-row`}
                  role={message.type === 'error' ? 'alert' : 'status'}
                  onMouseEnter={() => setMessageHover(true)}
                  onMouseLeave={() => setMessageHover(false)}
                >
                  <span className="alert-text">{message.text}</span>
                  {message.sale && (
                    <button className="btn outline small" onClick={() => setPrinting(message.sale)}>
                      Imprimir comprobante
                    </button>
                  )}
                  <button className="alert-close" aria-label="Cerrar aviso" title="Cerrar" onClick={() => setMessage(null)}>
                    ✕
                  </button>
                </div>
              )}

              <button
                className="btn primary block lg"
                disabled={busy || lines.length === 0 || invalid || cashClosed || faltaCuenta}
                onClick={checkout}
              >
                {busy ? 'Procesando…' : `Cobrar ${money(total)}`}
              </button>
              <label className="small muted check">
                <input type="checkbox" checked={autoPrint} onChange={(e) => toggleAutoPrint(e.target.checked)} /> Imprimir
                comprobante al cobrar
              </label>
              {faltaCuenta && lines.length > 0 && <p className="small danger">Elegí la cuenta que recibió la transferencia.</p>}
              {missingWeight ? (
                <p className="small danger">Ingresá el peso en gramos de los productos por kg.</p>
              ) : (
                invalid && <p className="small danger">Revisá las cantidades (los productos por unidad van enteros).</p>
              )}
            </div>
          </section>

          <section className="card">
            <h2>Ventas de hoy</h2>
            <SalesTable sales={sales.data ?? []} onSelect={openSale} />
          </section>
        </>
      )}

      {detail && (
        <Modal
          title={`Venta #${detail.numero}`}
          onClose={() => {
            setEditingPayment(false);
            setDetail(null);
          }}
        >
          <div className="venta-detalle">
            <div className="venta-pago">
              <span className="badge pago">{PAYMENT_METHODS[detail.payment_method] ?? detail.payment_method}</span>
              {detail.cuenta_nombre && <span className="venta-cuenta">{detail.cuenta_nombre}</span>}
              {detail.status === 'anulada' && (
                <span className="badge danger">Anulada por {detail.cancelled_by_name}</span>
              )}
            </div>
            <dl className="venta-meta">
              <div>
                <dt>Hora</dt>
                <dd>{time(detail.created_at)}</dd>
              </div>
              <div>
                <dt>Vendedor</dt>
                <dd>{detail.user_name}</dd>
              </div>
              {detail.cliente_nombre && (
                <div className="venta-meta-cliente">
                  <dt>Cliente</dt>
                  <dd>
                    {detail.cliente_nombre}
                    {detail.cliente_direccion && <span className="muted"> · {detail.cliente_direccion}</span>}
                  </dd>
                </div>
              )}
            </dl>
            <CambiosMedioPago changes={detail.payment_changes} />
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
                {detail.items.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <span className="item-nombre">{i.product_name}</span>
                      {/* En celular cantidad y precio van debajo del nombre */}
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
              <strong>{money(detail.total)}</strong>
            </div>
            <div className="row-actions venta-acciones">
              <button className="btn outline" onClick={() => setPrinting(detail)}>
                Imprimir comprobante
              </button>
              {puedeCambiarPago(detail) && (
                <button className="btn outline" disabled={editingPayment} onClick={() => setEditingPayment(true)}>
                  Cambiar medio de pago
                </button>
              )}
              {user.role === 'admin' && detail.status === 'completada' && (
                /* La acción destructiva va aparte, a la derecha. */
                <button className="btn danger push-end" onClick={() => cancelSale(detail)}>
                  Anular venta
                </button>
              )}
            </div>
          </div>
          {editingPayment && puedeCambiarPago(detail) && (
            <CambiarMedioPago
              key={detail.id}
              module={module}
              sale={detail}
              cuentas={cuentas.data ?? []}
              onCancel={() => setEditingPayment(false)}
              onChanged={(updated) => {
                setEditingPayment(false);
                setDetail(updated);
                sales.reload();
                cash.reload();
              }}
            />
          )}
        </Modal>
      )}

      {printing && <Receipt module={module} sale={printing} onDone={stopPrinting} />}
    </>
  );
}
