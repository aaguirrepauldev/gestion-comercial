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
import { Dato, Datos, ItemsTabla, TotalBox } from '@/components/VentaDetalle';
import { SEG_ON } from '@/components/CambiarMedioPago';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Campo, FormActions } from '@/components/Campo';
import { XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

// Presupuestos del rubro: se arman con productos y cliente, tienen fecha y vencimiento, y se imprimen en A4 o se
// guardan como PDF desde el diálogo de impresión. Un presupuesto vigente se convierte en venta con sus precios.
// Los habilita el superadmin por negocio.

const ESTADOS = {
  vigente: { label: 'Vigente', badge: 'bg-green-100 text-ok' },
  vencido: { label: 'Vencido', badge: 'bg-amber-100 text-warn' },
  convertido: { label: 'Convertido', badge: 'text-muted-foreground' },
  anulado: { label: 'Anulado', badge: 'bg-red-100 text-destructive' },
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
  return (
    <Badge variant="secondary" className={e.badge}>
      {e.label}
    </Badge>
  );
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
    return (
      <Aviso tone="warn">Los presupuestos no están habilitados para este negocio. Pedile al soporte que los active.</Aviso>
    );
  }

  const open = async (p) => setDetail(await moduleApi(module, `/presupuestos/${p.id}`));

  return (
    <>
      <PageHeader title="Presupuestos">
        {!creating && <Button onClick={() => setCreating(true)}>+ Nuevo presupuesto</Button>}
      </PageHeader>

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
        <Seccion>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={1.5}
            aria-label="Estado"
            className="flex-wrap"
            // Radix no admite '' como valor: "Todos" va como 'todos'.
            value={filtro || 'todos'}
            onValueChange={(v) => v && setFiltro(v === 'todos' ? '' : v)}
          >
            {FILTROS.map(([key, label]) => (
              <ToggleGroupItem key={key} value={key || 'todos'} className={cn('px-3', SEG_ON)}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {lista.error && <Aviso tone="error">{lista.error.message}</Aviso>}
          {lista.data?.length === 0 ? (
            <p className="text-muted-foreground">No hay presupuestos{filtro ? ' con ese estado' : ''}.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead className="text-right">Ítems</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(lista.data ?? []).map((p) => (
                  <TableRow
                    key={p.id}
                    onClick={() => open(p)}
                    className={cn(
                      'cursor-pointer',
                      p.estado === 'anulado' && 'text-muted-foreground [&>td:not(:last-child)]:line-through'
                    )}
                  >
                    <TableCell>{p.numero}</TableCell>
                    <TableCell>{day(p.fecha)}</TableCell>
                    <TableCell>{p.cliente_nombre}</TableCell>
                    <TableCell>{day(p.vence_el)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.items_count}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(p.total)}</TableCell>
                    <TableCell>
                      <EstadoBadge estado={p.estado} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Seccion>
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
    <section className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] min-[1101px]:grid-cols-[minmax(0,1fr)_520px]">
      <Card className="gap-0 p-[18px]">
        <Input
          placeholder="Buscar por nombre o código…"
          aria-label="Buscar productos"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />
        <div className="mt-3.5 grid max-h-[60vh] grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5 overflow-y-auto p-0.5">
          {filtered.map((p) => (
            <Button
              key={p.id}
              variant="outline"
              className="h-auto flex-col items-start gap-1 p-2.5 text-left whitespace-normal hover:border-primary hover:bg-background hover:ring-1 hover:ring-primary"
              onClick={() => add(p)}
            >
              <span className="min-h-[2.6em] font-semibold">{p.name}</span>
              <span className="font-bold text-primary">
                {money(p.price)}
                {p.unit === 'kg' ? ' /kg' : ''}
              </span>
            </Button>
          ))}
          {products.data && filtered.length === 0 && <p className="text-sm text-muted-foreground">Sin resultados.</p>}
        </div>
      </Card>

      <Card className="gap-3 p-[18px] min-[1101px]:sticky min-[1101px]:top-6">
        <CardHeader className="px-0">
          <CardTitle className="text-base">Nuevo presupuesto</CardTitle>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-0">
          <ClientePicker
            clientes={clientes.data ?? []}
            value={cliente}
            onChange={setCliente}
            onCreated={clientes.reload}
            required
          />

          <div className="grid grid-cols-2 gap-2.5">
            <Campo label="Fecha">
              <Input type="date" value={fecha} onChange={(e) => changeFecha(e.target.value)} required />
            </Campo>
            <Campo label="Válido hasta">
              <Input type="date" value={venceEl} min={fecha} onChange={(e) => setVenceEl(e.target.value)} required />
            </Campo>
          </div>

          <div className="min-h-[260px]">
            {lines.length === 0 ? (
              <p className="text-sm text-muted-foreground">Seleccioná productos para agregarlos.</p>
            ) : (
              <Table className="[&_td]:px-1 sm:[&_td]:px-2">
                <TableBody>
                  {lines.map((l) => (
                    <TableRow key={l.product.id} className="hover:bg-transparent">
                      <TableCell className="whitespace-normal">
                        {l.product.name}
                        <div className="text-xs text-muted-foreground">
                          {money(l.product.price)}
                          {l.product.unit === 'kg' ? ' /kg' : ''}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Input
                            className="h-8 w-14 px-2 text-right sm:w-[72px]"
                            inputMode="decimal"
                            value={l.qty}
                            aria-label={`Cantidad de ${l.product.name}`}
                            onChange={(e) => updateQty(l.product.id, e.target.value)}
                          />
                          <span className="text-xs text-muted-foreground">{l.product.unit === 'kg' ? 'kg' : 'u.'}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(l.subtotal)}</TableCell>
                      <TableCell className="w-0 pr-0">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => remove(l.product.id)}
                          aria-label={`Quitar ${l.product.name}`}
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

          <div className="flex items-baseline justify-between border-t pt-3 text-base">
            <span>Total</span>
            <strong className="text-[26px] tabular-nums">{money(total)}</strong>
          </div>

          <Campo label="Observaciones (opcional)">
            <Textarea rows={2} maxLength={500} value={notas} onChange={(e) => setNotas(e.target.value)} />
          </Campo>

          {error && <Aviso tone="error">{error}</Aviso>}
          {invalid && (
            <p className="text-xs text-destructive">Revisá las cantidades (los productos por unidad van enteros).</p>
          )}

          <FormActions>
            <Button variant="outline" onClick={onCancel} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={busy || !cliente || lines.length === 0 || invalid || !fecha || !venceEl}>
              {busy ? 'Guardando…' : 'Guardar e imprimir'}
            </Button>
          </FormActions>
          {!cliente && lines.length > 0 && <p className="text-xs text-muted-foreground">Elegí el cliente del presupuesto.</p>}
        </CardContent>
      </Card>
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
      <div>
        <div className="mb-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <EstadoBadge estado={p.estado} />
          {p.estado === 'convertido' && <span className="font-medium text-muted-foreground">Venta #{p.sale_numero}</span>}
          {p.estado === 'anulado' && (
            <span className="font-medium text-muted-foreground">Anulado por {p.cancelled_by_name}</span>
          )}
        </div>
        <Datos>
          <Dato label="Fecha">{day(p.fecha)}</Dato>
          <Dato label="Válido hasta">{day(p.vence_el)}</Dato>
          <Dato label="Hecho por">{p.user_name}</Dato>
          <Dato label="Cliente" className="col-span-full">
            {p.cliente_nombre}
            {p.cliente_direccion && <span className="font-normal text-muted-foreground"> · {p.cliente_direccion}</span>}
            {p.cliente_telefono && <span className="font-normal text-muted-foreground"> · {p.cliente_telefono}</span>}
          </Dato>
        </Datos>
        <ItemsTabla items={p.items} />
        <TotalBox total={p.total} />
        {p.notas && <p className="mt-3 text-xs">Observaciones: {p.notas}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={onPrint} title="En el diálogo de impresión elegí «Guardar como PDF»">
            Imprimir / PDF
          </Button>
          {convertible && <Button onClick={convertir}>Convertir en venta</Button>}
          {user.role === 'admin' && convertible && (
            <Button variant="destructive" className="sm:ml-auto" onClick={anular}>
              Anular
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Presupuesto N° {numeroPresupuesto(p.numero)} de {MODULES[module].name}. Para guardarlo como PDF, en el diálogo
          de impresión elegí «Guardar como PDF».
        </p>
      </div>
    </Modal>
  );
}
