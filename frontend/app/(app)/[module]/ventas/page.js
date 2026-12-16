'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODULES, PAYMENT_METHODS } from '@/lib/constants';
import { money, qty } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { loadTicket, saveTicket, ticketKey } from '@/lib/ticket';
import { XIcon } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useConfirmar } from '@/components/ventas/useConfirmar';
import VentasHoyTable from '@/components/ventas/VentasHoyTable';
import MorosidadTable from '@/components/ventas/MorosidadTable';
import Receipt from '@/components/Receipt';
import ClientePicker from '@/components/ClientePicker';
import CambiarMedioPago from '@/components/CambiarMedioPago';
import VentaDetalle from '@/components/VentaDetalle';

export default function VentasPage() {
  // Esta pantalla usa shadcn/ui: las confirmaciones van con su AlertDialog (ver useConfirmar).
  const [confirmar, dialogoConfirmar] = useConfirmar();
  const { module } = useParams();
  const { user } = useAuth();
  const products = useLoad(() => moduleApi(module, '/products'), [module]);
  const cash = useLoad(() => moduleApi(module, '/cash/current'), [module]);
  const sales = useLoad(() => moduleApi(module, '/sales'), [module]);
  const pendientes = useLoad(() => moduleApi(module, '/sales/pendientes'), [module]); // lista de morosidad
  const cuentas = useLoad(() => api('/cuentas'), []);
  const clientes = useLoad(() => moduleApi(module, '/clientes'), [module]);

  const [search, setSearch] = useState('');
  // El ticket en curso se recupera del navegador: no se pierde al ir a otra sección y volver.
  const storageKey = ticketKey(user, module);
  const [saved] = useState(() => loadTicket(storageKey));
  const [cart, setCart] = useState(saved.cart); // [{ product, qty: string }]
  const [payment, setPayment] = useState(saved.payment);
  const [cuentaId, setCuentaId] = useState(saved.cuentaId); // cuenta que recibió la transferencia
  const [cliente, setCliente] = useState(saved.cliente); // cliente (opcional) de la venta
  const [presupuesto, setPresupuesto] = useState(saved.presupuesto); // presupuesto del que sale el ticket
  const [message, setMessage] = useState(null);
  const [messageHover, setMessageHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState(null); // error al anular, se muestra dentro del detalle
  const [editingPayment, setEditingPayment] = useState(false); // formulario para cambiar el medio de pago abierto
  const [cobrando, setCobrando] = useState(false); // formulario para registrar el pago de una venta pendiente abierto
  const qtyInputs = useRef(new Map()); // product_id -> input de cantidad del ticket
  const [focusId, setFocusId] = useState(null);
  const [printing, setPrinting] = useState(null); // venta cuyo comprobante se está imprimiendo
  const [autoPrint, setAutoPrint] = useState(true);
  const stopPrinting = useCallback(() => setPrinting(null), []);

  // Guarda el ticket en cada cambio (al cobrar o vaciarlo queda borrado).
  useEffect(() => {
    saveTicket(storageKey, { cart, payment, cuentaId, cliente, presupuesto });
  }, [storageKey, cart, payment, cuentaId, cliente, presupuesto]);

  // Si se cobra o se cambia el ticket en otra pestaña del navegador, esta lo sigue (evita cobrarlo dos veces).
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== storageKey) return;
      const t = loadTicket(storageKey);
      setCart(t.cart);
      setPayment(t.payment);
      setCuentaId(t.cuentaId);
      setCliente(t.cliente);
      setPresupuesto(t.presupuesto);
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
  // Las líneas que vienen de un presupuesto vigente se cobran a su precio (`precio`), no al actual.
  const lines = cart.map((l) => {
    const price = l.precio ?? l.product.price;
    const entered = Number(l.qty.replace(',', '.'));
    // Por importe: se carga lo que se cobra y el peso sale de dividir por el precio (a gramos, como la balanza).
    if (l.product.unit === 'kg' && l.mode === '$') {
      const importe = Math.round(entered * 100) / 100;
      const n = Math.round((importe / price) * 1000) / 1000;
      return { ...l, price, n, importe, subtotal: Number.isFinite(importe) && importe > 0 ? importe : 0 };
    }
    const n = l.product.unit === 'kg' ? entered / 1000 : entered;
    return { ...l, price, n, subtotal: Number.isFinite(n) ? n * price : 0 };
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
    const ok = await confirmar({
      title: '¿Vaciar el ticket?',
      message: 'Se sacan todos los productos del ticket en curso.',
      confirmLabel: 'Vaciar',
      danger: true,
    });
    if (!ok) return;
    setCart([]);
    setCuentaId('');
    setCliente(null);
    setPresupuesto(null);
    setMessage(null);
  }

  // Desvincula el ticket del presupuesto: los productos quedan, pero a precio actual.
  const quitarPresupuesto = () => {
    setPresupuesto(null);
    setCart((c) => c.map(({ precio, ...l }) => l));
  };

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
          ...(presupuesto && { presupuesto_id: presupuesto.id }),
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.n, ...(l.importe !== undefined && { importe: l.importe }) })),
        },
      });
      setCart([]);
      // Cada transferencia pide elegir la cuenta de nuevo, para no anotarla en la equivocada.
      setCuentaId('');
      setCliente(null);
      setPresupuesto(null);
      const pendiente = sale.pago_estado === 'pendiente';
      setMessage({
        type: 'ok',
        text: `Venta #${sale.numero} registrada${pendiente ? ' como pendiente de pago' : ''} por ${money(sale.total)}`,
        sale,
      });
      if (autoPrint) setPrinting(sale);
      products.reload();
      sales.reload();
      if (pendiente) pendientes.reload();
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
    const ok = await confirmar({
      title: `¿Anular la venta #${sale.numero}?`,
      message: `Se anula la venta por ${money(sale.total)} y se repone el stock.`,
      confirmLabel: 'Anular venta',
      danger: true,
    });
    if (!ok) return;
    setDetailError(null);
    try {
      await moduleApi(module, `/sales/${sale.id}/cancel`, { method: 'POST' });
      setDetail(null);
      sales.reload();
      products.reload();
      pendientes.reload();
    } catch (err) {
      setDetailError(`No se pudo anular la venta: ${err.message}`);
    }
  }

  const openSale = async (s, { cobrar = false } = {}) => {
    setEditingPayment(false);
    setCobrando(cobrar);
    setDetailError(null);
    setDetail(await moduleApi(module, `/sales/${s.id}`));
  };
  const closeDetail = () => {
    setEditingPayment(false);
    setCobrando(false);
    setDetailError(null);
    setDetail(null);
  };

  // Los diálogos y menús de shadcn se abren fuera de la pantalla (en un portal): se les pasa el color del rubro.
  const colorRubro = { '--accent': MODULES[module]?.accent };

  const cashClosed = cash.data === null && !cash.loading;
  // El admin cambia el medio de pago de cualquier venta. Un vendedor con el permiso, solo de las suyas
  // y mientras la caja de esa venta siga abierta (el servidor valida lo mismo).
  // La caja que cuenta es la del cobro. Una venta pendiente no se cambia: se le registra el pago.
  const puedeCambiarPago = (sale) =>
    sale.status === 'completada' &&
    sale.pago_estado === 'pagada' &&
    (user.role === 'admin' ||
      (user.puede_cambiar_pago && sale.user_id === user.id && cash.data?.id === sale.pago_session_id));
  const puedeCobrar = (sale) => sale.status === 'completada' && sale.pago_estado === 'pendiente';
  const deuda = (pendientes.data ?? []).reduce((acc, s) => acc + s.total, 0);
  const hoy = new Date().toLocaleDateString('sv'); // 'YYYY-MM-DD' local, para mostrar la fecha de ventas de otros días
  const invalid = lines.some((l) => !(l.n > 0) || (l.product.unit === 'unidad' && !Number.isInteger(l.n)));
  const missingWeight = lines.some((l) => l.product.unit === 'kg' && l.qty.trim() === '');

  return (
    <>
      <header className="mb-[18px] flex items-center justify-between">
        <h1 className="text-[22px] font-bold">Ventas</h1>
      </header>

      {cashClosed && (
        <Alert className={cn('mb-4', TONOS.warn)}>
          <span className="col-span-2">
            La caja está cerrada.{' '}
            <Link href={`/${module}/caja`} className="font-medium underline underline-offset-4">
              Abrí la caja
            </Link>{' '}
            para poder vender.
          </span>
        </Alert>
      )}

      <section className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] min-[1101px]:grid-cols-[minmax(0,1fr)_480px]">
        <Card className="gap-0 p-[18px]">
          <Input
            placeholder="Buscar por nombre o código…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
          />
          <div className="mt-3.5 grid max-h-[560px] grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5 overflow-y-auto p-0.5">
            {filtered.map((p) => (
              <Button
                key={p.id}
                variant="outline"
                className="h-auto flex-col items-start gap-1 p-2.5 text-left whitespace-normal hover:border-primary hover:bg-background hover:ring-1 hover:ring-primary disabled:opacity-45"
                onClick={() => addToCart(p)}
                disabled={cashClosed}
              >
                <span className="min-h-[2.6em] font-semibold">{p.name}</span>
                <span className="font-bold text-primary">
                  {money(p.price)}
                  {p.unit === 'kg' ? ' /kg' : ''}
                </span>
                {p.track_stock ? (
                  <span
                    className={cn(
                      'text-xs font-normal',
                      p.stock <= p.min_stock ? 'text-destructive' : 'text-muted-foreground'
                    )}
                  >
                    Stock: {qty(p.stock, p.unit)}
                  </span>
                ) : (
                  <span className="text-xs font-normal text-muted-foreground">Sin control de stock</span>
                )}
              </Button>
            ))}
            {filtered.length === 0 && <p className="text-sm text-muted-foreground">Sin resultados.</p>}
          </div>
        </Card>

        <Card className="gap-3 p-[18px] min-[1101px]:sticky min-[1101px]:top-6">
          <CardHeader className="px-0">
            <CardTitle className="text-base">Ticket</CardTitle>
            {cart.length > 0 && (
              <CardAction>
                <Button variant="ghost" size="sm" onClick={clearCart}>
                  Vaciar
                </Button>
              </CardAction>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-3 px-0">
            {presupuesto && (
              <Alert className={cn('flex items-center justify-between gap-2', TONOS.warn)}>
                <span>
                  Desde el presupuesto #{presupuesto.numero}
                  {presupuesto.vigente ? ', con sus precios.' : ': está vencido, se cobra a precios actuales.'}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Quitar el presupuesto"
                  title="Quitar el presupuesto"
                  onClick={quitarPresupuesto}
                >
                  <XIcon />
                </Button>
              </Alert>
            )}

            <div className="min-h-[260px]">
              {lines.length === 0 ? (
                <p className="text-sm text-muted-foreground">Seleccioná productos para agregarlos.</p>
              ) : (
                // En el celular las celdas van más juntas para que entren el subtotal y la ✕.
                <Table className="[&_td]:px-1 sm:[&_td]:px-2">
                  <TableBody>
                    {lines.map((l) => (
                      <TableRow key={l.product.id} className="hover:bg-transparent">
                        <TableCell className="whitespace-normal">
                          {l.product.name}
                          <div className="text-xs text-muted-foreground">
                            {money(l.price)}
                            {l.product.unit === 'kg' ? ' /kg' : ''}
                            {l.precio !== undefined && l.precio !== l.product.price && ' · precio del presupuesto'}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Input
                              className="h-8 w-14 px-2 text-right sm:w-[72px]"
                              ref={(el) =>
                                el ? qtyInputs.current.set(l.product.id, el) : qtyInputs.current.delete(l.product.id)
                              }
                              placeholder={l.product.unit === 'kg' ? (l.mode === '$' ? 'Importe' : 'Gramos') : ''}
                              inputMode="decimal"
                              value={l.qty}
                              onChange={(e) => updateQty(l.product.id, e.target.value)}
                            />
                            {l.product.unit === 'kg' ? (
                              <ToggleGroup
                                type="single"
                                variant="outline"
                                size="sm"
                                aria-label="Cargar por peso o por importe"
                                value={l.mode === '$' ? '$' : 'g'}
                                // Radix deja destildar el elegido (llega ''): se ignora, siempre hay uno.
                                onValueChange={(m) => m && setMode(l.product.id, m)}
                              >
                                <ToggleGroupItem value="g" title="Por peso (gramos)" className={cn('px-2.5', SEG_ON)}>
                                  g
                                </ToggleGroupItem>
                                <ToggleGroupItem value="$" title="Por importe ($)" className={cn('px-2.5', SEG_ON)}>
                                  $
                                </ToggleGroupItem>
                              </ToggleGroup>
                            ) : (
                              <span className="text-xs text-muted-foreground">u.</span>
                            )}
                          </div>
                          {l.mode === '$' && l.n > 0 && (
                            <div className="mt-1 text-xs text-muted-foreground">≈ {Math.round(l.n * 1000)} g</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.subtotal)}</TableCell>
                        <TableCell className="w-0 pr-0">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Sacar ${l.product.name}`}
                            onClick={() => removeLine(l.product.id)}
                          >
                            <XIcon />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            <div className="flex items-baseline justify-between border-t border-border pt-3 text-base">
              <span>Total</span>
              <strong className="text-[26px] tabular-nums">{money(total)}</strong>
            </div>

            <ClientePicker
              clientes={clientes.data ?? []}
              value={cliente}
              onChange={setCliente}
              onCreated={clientes.reload}
              disabled={cashClosed}
            />

            <ToggleGroup
              type="single"
              variant="outline"
              spacing={1.5}
              aria-label="Medio de pago"
              className="grid w-full grid-cols-2 sm:grid-cols-4"
              value={payment}
              onValueChange={(key) => key && setPayment(key)}
            >
              {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                <ToggleGroupItem key={key} value={key} className={cn('w-full', SEG_ON)}>
                  {label}
                </ToggleGroupItem>
              ))}
              {/* Se registra la venta (descuenta stock) y se cobra otro día desde "Pendientes de pago". */}
              <ToggleGroupItem
                value="pendiente"
                className={cn(
                  'col-span-2 w-full sm:col-span-4',
                  'data-[state=on]:border-amber-500 data-[state=on]:bg-amber-500 data-[state=on]:text-white'
                )}
              >
                Pendiente de pago
              </ToggleGroupItem>
            </ToggleGroup>

            {pideCuenta && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cuenta-transferencia">Cuenta que recibió la transferencia</Label>
                <Select value={cuentaElegida} onValueChange={setCuentaId}>
                  <SelectTrigger id="cuenta-transferencia" className="w-full">
                    <SelectValue placeholder="Elegí la cuenta…" />
                  </SelectTrigger>
                  <SelectContent position="popper" style={colorRubro}>
                    {cuentasActivas.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.nombre}
                        {c.alias ? ` · ${c.alias}` : c.cbu ? ` · …${c.cbu.slice(-4)}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {payment === 'transferencia' && cuentas.data?.length === 0 && user.role === 'admin' && (
              <p className="text-xs text-muted-foreground">
                Podés cargar tus alias y CBU en{' '}
                <Link href="/cuentas" className="text-primary underline-offset-4 hover:underline">
                  Cuentas
                </Link>{' '}
                para elegir en cuál entró cada transferencia.
              </p>
            )}

            {message && (
              <Alert
                className={cn('flex flex-wrap items-center gap-2', TONOS[message.type])}
                role={message.type === 'error' ? 'alert' : 'status'}
                onMouseEnter={() => setMessageHover(true)}
                onMouseLeave={() => setMessageHover(false)}
              >
                <span className="flex-1">{message.text}</span>
                {message.sale && (
                  <Button variant="outline" size="sm" onClick={() => setPrinting(message.sale)}>
                    Imprimir comprobante
                  </Button>
                )}
                <Button variant="ghost" size="icon-xs" aria-label="Cerrar aviso" title="Cerrar" onClick={() => setMessage(null)}>
                  <XIcon />
                </Button>
              </Alert>
            )}

            <Button
              size="lg"
              className="h-12 w-full text-base"
              disabled={busy || lines.length === 0 || invalid || cashClosed || faltaCuenta}
              onClick={checkout}
            >
              {busy
                ? 'Procesando…'
                : payment === 'pendiente'
                  ? `Registrar pendiente de pago ${money(total)}`
                  : `Cobrar ${money(total)}`}
            </Button>
            <div className="flex items-center gap-2">
              <Checkbox
                id="auto-print"
                checked={autoPrint}
                onCheckedChange={(value) => toggleAutoPrint(value === true)}
              />
              <Label htmlFor="auto-print" className="text-xs font-normal text-muted-foreground">
                Imprimir comprobante al cobrar
              </Label>
            </div>
            {faltaCuenta && lines.length > 0 && (
              <p className="text-xs text-destructive">Elegí la cuenta que recibió la transferencia.</p>
            )}
            {missingWeight ? (
              <p className="text-xs text-destructive">Ingresá el peso en gramos de los productos por kg.</p>
            ) : (
              invalid && (
                <p className="text-xs text-destructive">Revisá las cantidades (los productos por unidad van enteros).</p>
              )
            )}
          </CardContent>
        </Card>
      </section>

      <Card className="mt-[18px] gap-3 p-[18px]">
        <CardTitle className="text-base">Ventas de hoy</CardTitle>
        <VentasHoyTable sales={sales.data ?? []} onSelect={openSale} />
      </Card>

      <Card className="mt-[18px] gap-3 p-[18px]">
        <CardHeader className="px-0">
          <CardTitle className="text-base">Pendientes de pago</CardTitle>
          {pendientes.data?.length > 0 && (
            <CardAction className="text-sm text-muted-foreground">
              {pendientes.data.length} {pendientes.data.length === 1 ? 'venta' : 'ventas'} · adeudado{' '}
              <strong className="text-foreground tabular-nums">{money(deuda)}</strong>
            </CardAction>
          )}
        </CardHeader>
        <MorosidadTable
          sales={pendientes.data ?? []}
          onSelect={openSale}
          onCobrar={(s) => openSale(s, { cobrar: true })}
          cobrarDisabled={cashClosed}
        />
      </Card>

      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        {detail && (
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]" style={colorRubro}>
            <DialogHeader>
              <DialogTitle>Venta #{detail.numero}</DialogTitle>
            </DialogHeader>
            {/* VentaDetalle y CambiarMedioPago se comparten con el histórico: siguen con el CSS de siempre. */}
            <div>
              <VentaDetalle sale={detail} conFecha={detail.created_at.slice(0, 10) !== hoy}>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setPrinting(detail)}>
                    Imprimir comprobante
                  </Button>
                  {puedeCambiarPago(detail) && (
                    <Button variant="outline" disabled={editingPayment} onClick={() => setEditingPayment(true)}>
                      Cambiar medio de pago
                    </Button>
                  )}
                  {puedeCobrar(detail) && (
                    <Button
                      disabled={cobrando || cashClosed}
                      title={cashClosed ? 'Abrí la caja para registrar el pago' : undefined}
                      onClick={() => setCobrando(true)}
                    >
                      Registrar pago
                    </Button>
                  )}
                  {user.role === 'admin' && detail.status === 'completada' && (
                    /* La acción destructiva va aparte, a la derecha. */
                    <Button variant="destructive" className="ml-auto" onClick={() => cancelSale(detail)}>
                      Anular venta
                    </Button>
                  )}
                </div>
                {detailError && (
                  <Alert className={cn('mt-3', TONOS.error)} role="alert">
                    <span className="col-span-2">{detailError}</span>
                  </Alert>
                )}
              </VentaDetalle>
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
              {cobrando && puedeCobrar(detail) && !cashClosed && (
                <CambiarMedioPago
                  key={`cobrar-${detail.id}`}
                  cobrar
                  module={module}
                  sale={detail}
                  cuentas={cuentas.data ?? []}
                  onCancel={() => setCobrando(false)}
                  onChanged={(updated) => {
                    setCobrando(false);
                    setDetail(updated);
                    sales.reload();
                    pendientes.reload();
                    cash.reload();
                  }}
                />
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>

      {dialogoConfirmar}

      {printing && <Receipt module={module} sale={printing} onDone={stopPrinting} />}
    </>
  );
}

// Colores de los avisos, los mismos que usaba el CSS de siempre (.alert.ok / .warn / .error).
const TONOS = {
  ok: 'border-green-200 bg-green-50 text-ok',
  warn: 'border-amber-200 bg-amber-50 text-warn',
  error: 'border-red-200 bg-red-50 text-destructive',
};

// Botón elegido de un ToggleGroup con el color del rubro (por defecto shadcn lo pinta en gris).
const SEG_ON = 'data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';
