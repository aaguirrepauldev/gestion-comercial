'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PAYMENT_METHODS } from '@/lib/constants';
import { money, paymentLabel, qty, time } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { loadTicket, saveTicket, ticketKey } from '@/lib/ticket';
import { beep, findByCode, useScanFocus } from '@/lib/barcode';
import CameraScanner from '@/components/CameraScanner';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';
import Receipt from '@/components/Receipt';
import SalesTable from '@/components/SalesTable';

export default function VentasPage() {
  const dialog = useDialog();
  const { module } = useParams();
  const { user } = useAuth();
  const products = useLoad(() => moduleApi(module, '/products'), [module]);
  const cash = useLoad(() => moduleApi(module, '/cash/current'), [module]);
  const sales = useLoad(() => moduleApi(module, '/sales'), [module]);
  const settings = useLoad(() => moduleApi(module, '/settings'), [module]);
  const cuentas = useLoad(() => api('/cuentas'), []);
  const controlStock = Boolean(settings.data?.control_stock);
  const [savingSetting, setSavingSetting] = useState(false);

  const [search, setSearch] = useState('');
  const searchRef = useRef(null);
  const [scanMsg, setScanMsg] = useState(null); // resultado del último escaneo
  const [camera, setCamera] = useState(false);
  useScanFocus(searchRef, !camera);
  // El ticket en curso se recupera del navegador: no se pierde al ir a otra sección y volver.
  const storageKey = ticketKey(user, module);
  const [saved] = useState(() => loadTicket(storageKey));
  const [cart, setCart] = useState(saved.cart); // [{ product, qty: string }]
  const [payment, setPayment] = useState(saved.payment);
  const [cuentaId, setCuentaId] = useState(saved.cuentaId); // cuenta que recibió la transferencia
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const qtyInputs = useRef(new Map()); // product_id -> input de cantidad del ticket
  const [focusId, setFocusId] = useState(null);
  const [printing, setPrinting] = useState(null); // venta cuyo comprobante se está imprimiendo
  const [autoPrint, setAutoPrint] = useState(true);
  const stopPrinting = useCallback(() => setPrinting(null), []);

  // Guarda el ticket en cada cambio (al cobrar o vaciarlo queda borrado).
  useEffect(() => {
    saveTicket(storageKey, { cart, payment, cuentaId });
  }, [storageKey, cart, payment, cuentaId]);

  // Si se cobra o se cambia el ticket en otra pestaña del navegador, esta lo sigue (evita cobrarlo dos veces).
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== storageKey) return;
      const t = loadTicket(storageKey);
      setCart(t.cart);
      setPayment(t.payment);
      setCuentaId(t.cuentaId);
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
      (p) => !q || p.name.toLowerCase().includes(q) || p.code?.toLowerCase().includes(q) || p.barcode?.includes(q)
    );
  }, [products.data, search]);

  // En los productos por kg el peso se carga en gramos; n queda siempre en la unidad del producto (kg o unidades).
  const cashClosed = cash.data === null && !cash.loading;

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

  // Lo que entra por el lector de códigos (o la cámara): agrega el producto o avisa por qué no se pudo.
  function addScanned(product, code) {
    let result;
    if (!product) result = { ok: false, text: `No hay ningún producto con el código ${code}.` };
    else if (cashClosed) result = { ok: false, text: 'La caja está cerrada: abrila para poder vender.' };
    else if (controlStock && product.track_stock && product.stock <= 0) {
      result = { ok: false, text: `${product.name}: sin stock.` };
    } else {
      addToCart(product);
      result = { ok: true, text: product.unit === 'kg' ? `${product.name}: ingresá el peso.` : `${product.name} agregado.` };
    }
    beep(result.ok);
    setScanMsg(result);
    return result;
  }

  // Enter en el buscador: el lector manda el código seguido de Enter. Si no es un código exacto pero la
  // búsqueda dejó un solo producto, se agrega ese (sirve también para buscar a mano y confirmar con Enter).
  function onSearchKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const text = search.trim();
    if (!text) return;
    const product = findByCode(products.data ?? [], text) ?? (filtered.length === 1 ? filtered[0] : null);
    if (addScanned(product, text).ok) setSearch('');
    else e.currentTarget.select(); // el próximo escaneo reemplaza el código que no se encontró
  }

  function onCameraCode(code) {
    const product = findByCode(products.data ?? [], code);
    const result = addScanned(product, code);
    // Los productos por kg necesitan el peso: se cierra la cámara para cargarlo en el ticket.
    if (result.ok && product.unit === 'kg') setCamera(false);
    return result;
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
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.n, ...(l.importe !== undefined && { importe: l.importe }) })),
        },
      });
      setCart([]);
      // Cada transferencia pide elegir la cuenta de nuevo, para no anotarla en la equivocada.
      setCuentaId('');
      setMessage({ type: 'ok', text: `Venta #${sale.numero} registrada por ${money(sale.total)}`, sale });
      if (autoPrint) setPrinting(sale);
      products.reload();
      sales.reload();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      // Si dieron de baja una cuenta mientras tanto, se actualiza la lista.
      if (payment === 'transferencia') cuentas.reload();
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

      {cashClosed && (
        <div className="alert warn">
          La caja está cerrada. <Link href={`/${module}/caja`}>Abrí la caja</Link> para poder vender.
        </div>
      )}

      <section className="pos">
        <div className="card">
          <div className="scan-row">
            <input
              ref={searchRef}
              className="search"
              placeholder="Escaneá el código de barras o buscá por nombre…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setScanMsg(null);
              }}
              onKeyDown={onSearchKeyDown}
              autoFocus
            />
            <button className="btn outline" onClick={() => setCamera(true)} title="Leer el código con la cámara">
              📷 Cámara
            </button>
          </div>
          {scanMsg && <div className={`alert ${scanMsg.ok ? 'ok' : 'error'} small`}>{scanMsg.text}</div>}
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
                        <input
                          className="qty-input"
                          ref={(el) => (el ? qtyInputs.current.set(l.product.id, el) : qtyInputs.current.delete(l.product.id))}
                          placeholder={l.product.unit === 'kg' ? (l.mode === '$' ? 'Importe' : 'Gramos') : ''}
                          inputMode="decimal"
                          value={l.qty}
                          onChange={(e) => updateQty(l.product.id, e.target.value)}
                          // Con Enter se vuelve al buscador para seguir escaneando.
                          onKeyDown={(e) => e.key === 'Enter' && searchRef.current?.focus()}
                        />
                        {l.product.unit === 'kg' ? (
                          <select
                            className="small"
                            value={l.mode === '$' ? '$' : 'g'}
                            onChange={(e) => setMode(l.product.id, e.target.value)}
                            aria-label="Cargar por peso o por importe"
                          >
                            <option value="g">g</option>
                            <option value="$">$</option>
                          </select>
                        ) : (
                          <span className="small muted">u.</span>
                        )}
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
            <div className={`alert ${message.type} alert-row`}>
              <span>{message.text}</span>
              {message.sale && (
                <button className="btn outline small" onClick={() => setPrinting(message.sale)}>
                  Imprimir comprobante
                </button>
              )}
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
        <SalesTable sales={sales.data ?? []} onSelect={async (s) => setDetail(await moduleApi(module, `/sales/${s.id}`))} />
      </section>

      {detail && (
        <Modal title={`Venta #${detail.numero}`} onClose={() => setDetail(null)}>
          <p className="muted">
            {time(detail.created_at)} · {detail.user_name} · {paymentLabel(detail)}
            {detail.status === 'anulada' && <span className="badge danger"> Anulada por {detail.cancelled_by_name}</span>}
          </p>
          <table>
            <tbody>
              {detail.items.map((i) => (
                <tr key={i.id}>
                  <td>{i.product_name}</td>
                  <td className="num">{qty(i.qty, i.unit)}</td>
                  <td className="num">{money(i.unit_price)}</td>
                  <td className="num">{money(i.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cart-total">
            <span>Total</span>
            <strong>{money(detail.total)}</strong>
          </div>
          <div className="row-actions">
            <button className="btn outline" onClick={() => setPrinting(detail)}>
              Imprimir comprobante
            </button>
            {user.role === 'admin' && detail.status === 'completada' && (
              <button className="btn danger" onClick={() => cancelSale(detail)}>
                Anular venta
              </button>
            )}
          </div>
        </Modal>
      )}

      {camera && <CameraScanner title="Escanear productos" onDetected={onCameraCode} onClose={() => setCamera(false)} />}
      {printing && <Receipt module={module} sale={printing} onDone={stopPrinting} />}
    </>
  );
}
