'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { useAuth } from '@/lib/auth';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, day, money, qty } from '@/lib/format';
import Modal from '@/components/Modal';
import Aviso from '@/components/Aviso';
import Seccion from '@/components/Seccion';
import { Stat, Stats } from '@/components/Stats';
import { Subtitulo } from '@/components/Campo';
import { Badge } from '@/components/ui/badge';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SEG_ON } from '@/components/CambiarMedioPago';
import { cn } from '@/lib/utils';

// Tablero de lo que compran los clientes: cada cuánto vuelven, qué productos se llevan y cómo pagan.
// Solo cuentan las ventas completadas que se cargaron con un cliente.

export const PERIODOS = [
  { dias: 30, label: '30 días' },
  { dias: 90, label: '90 días' },
  { dias: 180, label: '6 meses' },
  { dias: 365, label: '1 año' },
  { dias: 0, label: 'Todo' },
];

const ESTADOS = {
  al_dia: { label: 'al día', badge: 'bg-green-100 text-ok' },
  atrasado: { label: 'atrasado', badge: 'bg-amber-100 text-warn' },
  un_pedido: { label: 'un pedido', badge: 'text-muted-foreground' },
};

function Estado({ estado, className }) {
  return (
    <Badge variant="secondary" className={cn(ESTADOS[estado].badge, className)}>
      {ESTADOS[estado].label}
    </Badge>
  );
}

const nota = (t) => <span className="text-xs text-muted-foreground">{t}</span>;

const ORDENES = {
  pedidos: { label: 'Más pedidos', fn: (a, b) => b.pedidos - a.pedidos || (b.total ?? 0) - (a.total ?? 0) },
  total: { label: 'Más facturado', fn: (a, b) => b.total - a.total },
  ultimo: { label: 'Compra más reciente', fn: (a, b) => a.dias_sin_comprar - b.dias_sin_comprar },
  atraso: { label: 'Más tiempo sin comprar', fn: (a, b) => b.dias_sin_comprar - a.dias_sin_comprar },
  nombre: { label: 'Nombre', fn: (a, b) => a.nombre.localeCompare(b.nombre, 'es') },
};

const medio = (m) => PAYMENT_METHODS[m] ?? m ?? 'Pendiente de pago';
const cadaCuanto = (d) =>
  d === null || d === undefined ? '—' : d < 1 ? 'Varias veces por día' : `Cada ${num(d)} días`;
const hace = (d) => (d === 0 ? 'Hoy' : d === 1 ? 'Ayer' : `Hace ${d} días`);
const num = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 });
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

export function PeriodoSelector({ value, onChange }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={1.5}
      aria-label="Período"
      className="flex-wrap"
      value={String(value)}
      onValueChange={(v) => v && onChange(Number(v))}
    >
      {PERIODOS.map((p) => (
        <ToggleGroupItem key={p.dias} value={String(p.dias)} className={cn('px-3', SEG_ON)}>
          {p.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

// Barras horizontales de un solo color: la parte de los pedidos que se pagó con cada medio.
function MediosDePago({ medios, conImportes = true }) {
  const pedidos = medios.reduce((a, m) => a + m.pedidos, 0);
  if (pedidos === 0) return <p className="text-muted-foreground">Sin pedidos en el período.</p>;
  const max = Math.max(...medios.map((m) => m.pedidos));
  return (
    <div className="grid gap-2.5">
      {medios.map((m) => (
        <div
          key={m.payment_method}
          className="grid grid-cols-[90px_1fr] items-center gap-x-2.5 gap-y-1 sm:grid-cols-[110px_1fr_auto]"
          title={`${medio(m.payment_method)}: ${m.pedidos} pedidos (${pct(m.pedidos, pedidos)}%)${conImportes ? ` · ${money(m.total)}` : ''}`}
        >
          <span className="font-medium">{medio(m.payment_method)}</span>
          <span className="h-2.5 overflow-hidden rounded bg-muted">
            <span className="block h-full min-w-0.5 rounded-r bg-primary" style={{ width: `${(m.pedidos / max) * 100}%` }} />
          </span>
          <span className="whitespace-nowrap max-sm:col-start-2 sm:min-w-[150px] sm:text-right">
            <strong>{pct(m.pedidos, pedidos)}%</strong>
            <span className="text-xs text-muted-foreground">
              {' '}
              {m.pedidos} ped.{conImportes && ` · ${money(m.total)}`}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function ClientesAnaliticas() {
  const [dias, setDias] = useState(90);
  const [orden, setOrden] = useState('pedidos');
  const [detalle, setDetalle] = useState(null);
  const { module } = useParams();
  const { data, error } = useLoad(() => moduleApi(module, `/clientes/analiticas?dias=${dias}`), [module, dias]);
  // Lo facturado solo lo ve un administrador (el servidor no se lo manda a un vendedor).
  const conImportes = useAuth().user?.role === 'admin';

  const clientes = useMemo(() => [...(data?.clientes ?? [])].sort(ORDENES[orden].fn), [data, orden]);
  const atrasados = useMemo(
    () => (data?.clientes ?? []).filter((c) => c.estado === 'atrasado').sort(ORDENES.atraso.fn),
    [data],
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <PeriodoSelector value={dias} onChange={setDias} />
        {data && (
          <span className="text-xs text-muted-foreground">
            {data.periodo.desde ? `Del ${day(data.periodo.desde)} al ${day(data.periodo.hasta)}` : 'Desde el primer pedido'}
          </span>
        )}
      </div>

      {error && <Aviso tone="error">{error.message}</Aviso>}
      {!data ? (
        !error && <p className="text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <Stats>
            <Stat label="Clientes que compraron" value={data.resumen.clientes}>
              {nota(`${data.resumen.pct_con_cliente}% de las ventas se cargaron con cliente`)}
            </Stat>
            <Stat label="Pedidos de clientes" value={data.resumen.pedidos}>
              {nota(
                conImportes
                  ? `Ticket promedio ${money(data.resumen.ticket_promedio)}`
                  : `de ${data.resumen.ventas} ventas en el período`
              )}
            </Stat>
            {conImportes && (
              <Stat label="Facturado a clientes" value={money(data.resumen.total)}>
                {nota(`de ${data.resumen.ventas} ventas en el período`)}
              </Stat>
            )}
            <Stat label="Frecuencia de compra" value={cadaCuanto(data.resumen.frecuencia_promedio_dias)}>
              {nota(`promedio de ${data.resumen.recurrentes} clientes que repitieron`)}
            </Stat>
          </Stats>

          {data.resumen.pedidos === 0 ? (
            <Seccion>
              <p className="text-muted-foreground">
                No hay ventas con cliente en este período. Para que aparezcan acá, elegí el cliente al cobrar en Ventas.
              </p>
            </Seccion>
          ) : (
            <>
              <section className="grid grid-cols-1 items-start gap-x-[18px] min-[1101px]:grid-cols-2">
                <Seccion title="Medios de pago">
                  <MediosDePago medios={data.medios_pago} conImportes={conImportes} />
                </Seccion>
                <Seccion title="Productos que más piden los clientes">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Producto</TableHead>
                        <TableHead className="text-right">Clientes</TableHead>
                        <TableHead className="text-right">Pedidos</TableHead>
                        <TableHead className="text-right">Cantidad</TableHead>
                        {conImportes && <TableHead className="text-right">Total</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.productos.map((p) => (
                        <TableRow key={`${p.name}-${p.unit}`}>
                          <TableCell className="whitespace-normal">{p.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.clientes}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.pedidos}</TableCell>
                          <TableCell className="text-right tabular-nums">{qty(p.qty, p.unit)}</TableCell>
                          {conImportes && <TableCell className="text-right tabular-nums">{money(p.total)}</TableCell>}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Seccion>
              </section>

              {atrasados.length > 0 && (
                <Seccion
                  title={`Hace rato que no compran (${atrasados.length})`}
                  description="Clientes que ya tardaron más del doble de lo que suelen tardar en volver."
                >
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Teléfono</TableHead>
                        <TableHead>Suele comprar</TableHead>
                        <TableHead>Último pedido</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {atrasados.map((c) => (
                        <TableRow key={c.id} className="cursor-pointer" onClick={() => setDetalle(c)}>
                          <TableCell>{c.nombre}</TableCell>
                          <TableCell>{c.telefono ?? <span className="text-muted-foreground">—</span>}</TableCell>
                          <TableCell>{cadaCuanto(c.frecuencia_dias).toLowerCase()}</TableCell>
                          <TableCell className="text-warn">{hace(c.dias_sin_comprar).toLowerCase()}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Seccion>
              )}

              <Seccion
                title="Pedidos por cliente"
                action={
                  <label className="flex items-center gap-2">
                    <span className="text-xs whitespace-nowrap text-muted-foreground">Ordenar por</span>
                    <NativeSelect size="sm" value={orden} onChange={(e) => setOrden(e.target.value)}>
                      {Object.entries(ORDENES)
                        .filter(([key]) => conImportes || key !== 'total')
                        .map(([key, o]) => (
                          <NativeSelectOption key={key} value={key}>
                            {o.label}
                          </NativeSelectOption>
                        ))}
                    </NativeSelect>
                  </label>
                }
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cliente</TableHead>
                      <TableHead className="text-right">Pedidos</TableHead>
                      {conImportes && <TableHead className="text-right">Total</TableHead>}
                      {conImportes && <TableHead className="text-right">Ticket prom.</TableHead>}
                      <TableHead>Frecuencia</TableHead>
                      <TableHead>Último pedido</TableHead>
                      <TableHead>Suele pagar con</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientes.map((c) => (
                      <TableRow key={c.id} className="cursor-pointer" onClick={() => setDetalle(c)}>
                        <TableCell>
                          {c.nombre}
                          {!c.active && (
                            <Badge variant="secondary" className="ml-1.5 bg-red-100 text-destructive">
                              de baja
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.pedidos}</TableCell>
                        {conImportes && <TableCell className="text-right tabular-nums">{money(c.total)}</TableCell>}
                        {conImportes && (
                          <TableCell className="text-right tabular-nums">{money(c.ticket_promedio)}</TableCell>
                        )}
                        <TableCell>{cadaCuanto(c.frecuencia_dias)}</TableCell>
                        <TableCell>{hace(c.dias_sin_comprar)}</TableCell>
                        <TableCell>{c.medio_preferido ? medio(c.medio_preferido) : '—'}</TableCell>
                        <TableCell>
                          <Estado estado={c.estado} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Seccion>
            </>
          )}
        </>
      )}

      {detalle && <ClienteAnalitica cliente={detalle} diasInicial={dias} onClose={() => setDetalle(null)} />}
    </>
  );
}

// Ficha de un cliente: cada cuánto compra, qué suele llevar, cómo paga y sus últimos pedidos.
function ClienteAnalitica({ cliente, diasInicial, onClose }) {
  const [dias, setDias] = useState(diasInicial);
  const { module } = useParams();
  const { data, error } = useLoad(
    () => moduleApi(module, `/clientes/${cliente.id}/analiticas?dias=${dias}`),
    [module, cliente.id, dias],
  );
  const r = data?.resumen;

  return (
    <Modal title={cliente.nombre} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PeriodoSelector value={dias} onChange={setDias} />
        {data?.cliente.telefono && <span className="text-xs text-muted-foreground">Tel. {data.cliente.telefono}</span>}
      </div>
      {error && <Aviso tone="error">{error.message}</Aviso>}
      {!data ? (
        !error && <p className="text-muted-foreground">Cargando…</p>
      ) : r.pedidos === 0 ? (
        <p className="text-muted-foreground">Este cliente no tiene pedidos en el período.</p>
      ) : (
        <>
          <Stats className="mb-1 md:gap-3 [&>div]:p-3 [&_strong]:text-lg">
            <Stat label="Pedidos" value={r.pedidos}>
              {nota(`desde el ${day(r.primer_pedido)}`)}
            </Stat>
            <Stat label="Total comprado" value={money(r.total)}>
              {nota(`Ticket promedio ${money(r.ticket_promedio)}`)}
            </Stat>
            <Stat label="Frecuencia" value={cadaCuanto(r.frecuencia_dias)}>
              {nota(r.pedidos < 2 ? 'Hizo un solo pedido' : 'en promedio')}
            </Stat>
            <Stat
              label="Último pedido"
              value={<span className={r.estado === 'atrasado' ? 'text-warn' : ''}>{hace(r.dias_sin_comprar)}</span>}
            >
              <Estado estado={r.estado} />
            </Stat>
          </Stats>

          <section className="grid grid-cols-1 items-start gap-[18px] min-[1101px]:grid-cols-2">
            <div className="min-w-0">
              <Subtitulo className="mt-0">Productos que suele pedir</Subtitulo>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Producto</TableHead>
                    <TableHead className="text-right">Veces</TableHead>
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.productos.map((p) => (
                    <TableRow key={`${p.name}-${p.unit}`}>
                      <TableCell className="whitespace-normal">
                        {p.name}
                        <div className="text-xs text-muted-foreground">
                          en {pct(p.pedidos, r.pedidos)}% de sus pedidos · última vez {day(p.ultima_vez)}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{p.pedidos}</TableCell>
                      <TableCell className="text-right tabular-nums">{qty(p.qty, p.unit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(p.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div>
              <Subtitulo className="mt-0">Medios de pago</Subtitulo>
              <MediosDePago medios={data.medios_pago} />
            </div>
          </section>

          <Subtitulo>Últimos pedidos</Subtitulo>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>#</TableHead>
                <TableHead>Medio de pago</TableHead>
                <TableHead className="text-right">Ítems</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.pedidos.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{dateTime(s.created_at)}</TableCell>
                  <TableCell>{s.numero}</TableCell>
                  <TableCell>
                    {medio(s.payment_method)}
                    {s.cuenta_nombre && <span className="text-muted-foreground"> · {s.cuenta_nombre}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s.items_count}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(s.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </Modal>
  );
}
