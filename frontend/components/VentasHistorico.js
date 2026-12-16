'use client';

import { useEffect, useState } from 'react';
import { api, moduleApi } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { PAYMENT_METHODS } from '@/lib/constants';
import { day, money, shortDay } from '@/lib/format';
import Modal from '@/components/Modal';
import SalesTable from '@/components/SalesTable';
import VentaDetalle from '@/components/VentaDetalle';
import CambiarMedioPago, { SEG_ON } from '@/components/CambiarMedioPago';
import Aviso from '@/components/Aviso';
import DateRange from '@/components/DateRange';
import Pager from '@/components/Pager';
import Seccion from '@/components/Seccion';
import { Stat, Stats } from '@/components/Stats';
import { DownloadIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

// Histórico de ventas del rubro (solo administradores; se muestra en Inicio): por día, semana o mes,
// con totales y desglose por medio de pago. Las anuladas no suman; se muestran aparte.

const AGRUPACIONES = [
  ['dia', 'Por día'],
  ['semana', 'Por semana'],
  ['mes', 'Por mes'],
];
// Las ventas que siguen sin cobrarse van en su propia columna (suman al total vendido del día de la venta).
const MEDIOS_LABEL = { ...PAYMENT_METHODS, pendiente: 'Pendiente' };
const MEDIOS = Object.keys(MEDIOS_LABEL);
const POR_PAGINA = 15;

const mesLabel = (d) => {
  const s = new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function periodoLabel(agrupar, p) {
  if (agrupar === 'dia') return shortDay(p.periodo);
  if (agrupar === 'semana') return `${day(p.desde).slice(0, 5)} al ${day(p.hasta).slice(0, 5)}`;
  return mesLabel(p.periodo);
}

function descargarCsv(data) {
  const header = ['Desde', 'Hasta', 'Ventas', ...MEDIOS.map((m) => MEDIOS_LABEL[m]), 'Total', 'Ticket promedio', 'Anuladas', 'Importe anulado'];
  const fila = (p, desde, hasta) => [
    desde, hasta, p.ventas, ...MEDIOS.map((m) => p.medios[m]?.total ?? 0), p.total, p.ticket_promedio, p.anuladas.ventas, p.anuladas.total,
  ];
  const rows = [header, ...data.periodos.map((p) => fila(p, p.desde, p.hasta)), fila(data.totales, data.desde, data.hasta)];
  rows[rows.length - 1][0] = 'Total';
  // Punto y coma: Excel en español lo abre en columnas sin preguntar.
  const csv = rows.map((r) => r.map((v) => String(v).replace('.', ',')).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `historico-ventas-${data.agrupar}-${data.desde}-a-${data.hasta}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function VentasHistorico({ module }) {
  const [agrupar, setAgrupar] = useState('dia');
  const [rango, setRango] = useState({ desde: '', hasta: '' }); // vacío = rango por defecto del servidor
  const [diaAbierto, setDiaAbierto] = useState(null);
  const [venta, setVenta] = useState(null); // detalle de una venta del día abierto
  const [pagina, setPagina] = useState(0);
  const [editandoPago, setEditandoPago] = useState(false);
  const [cobrando, setCobrando] = useState(false); // registrar el pago de una venta pendiente
  const cuentas = useLoad(() => api('/cuentas'), []);

  const query = new URLSearchParams({ agrupar, ...(rango.desde && { desde: rango.desde }), ...(rango.hasta && { hasta: rango.hasta }) });
  const { data, error, loading, reload } = useLoad(() => moduleApi(module, `/sales/historico?${query}`), [module, query.toString()]);
  const ventasDia = useLoad(
    () => (diaAbierto ? moduleApi(module, `/sales?date=${diaAbierto}`) : Promise.resolve(null)),
    [module, diaAbierto],
  );

  const cambiarAgrupacion = (a) => {
    setAgrupar(a);
    setRango({ desde: '', hasta: '' });
  };
  // Semana o mes: abre ese período por día. Día: muestra sus ventas.
  const abrir = (p) => {
    if (agrupar === 'dia') setDiaAbierto(p.periodo);
    else {
      setAgrupar('dia');
      setRango({ desde: p.desde, hasta: p.hasta });
    }
  };

  const periodos = data ? [...data.periodos].reverse() : []; // el más reciente arriba
  const max = Math.max(1, ...periodos.map((p) => p.total)); // la escala de las barras es la de todo el rango
  // Cada consulta nueva (otra agrupación o rango) vuelve a la primera página.
  useEffect(() => setPagina(0), [data]);
  const paginas = Math.max(1, Math.ceil(periodos.length / POR_PAGINA));
  const actual = Math.min(pagina, paginas - 1);
  const visibles = periodos.slice(actual * POR_PAGINA, (actual + 1) * POR_PAGINA);
  const t = data?.totales;

  return (
    <>
      <Card className="mb-[18px] gap-3.5 px-[18px] py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-[38px] flex-none place-items-center rounded-[10px] bg-primary/10 text-[19px]" aria-hidden="true">
              📈
            </span>
            <div>
              <h2 className="text-[17px] font-semibold">Histórico de ventas</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {data
                  ? `Del ${day(data.desde)} al ${day(data.hasta)} · ${data.dias} ${data.dias === 1 ? 'día' : 'días'}`
                  : 'Cargando…'}
              </p>
            </div>
          </div>
          {data && (
            <Button variant="outline" size="sm" onClick={() => descargarCsv(data)} title="Descargar en CSV (Excel)">
              <DownloadIcon />
              <span className="max-md:sr-only">Descargar CSV</span>
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Agrupar por"
            className="w-full md:w-fit"
            value={agrupar}
            onValueChange={(key) => key && cambiarAgrupacion(key)}
          >
            {AGRUPACIONES.map(([key, label]) => (
              <ToggleGroupItem key={key} value={key} className={cn('flex-1 px-3.5 md:flex-none', SEG_ON)}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <DateRange
            desde={rango.desde || data?.desde || ''}
            hasta={rango.hasta || data?.hasta || ''}
            onChange={(next) => setRango((r) => ({ ...r, ...next }))}
            onReset={rango.desde || rango.hasta ? () => setRango({ desde: '', hasta: '' }) : undefined}
            resetLabel="Volver al rango por defecto"
          />
        </div>
      </Card>

      {error && <Aviso tone="error" className="mb-4">{error.message}</Aviso>}
      {!data ? (
        !error && <p className="text-muted-foreground">Cargando…</p>
      ) : (
        <div className={cn(loading && 'opacity-60')}>
          <Stats>
            <Stat label="Total vendido" value={money(t.total)} />
            <Stat label="Ventas" value={t.ventas.toLocaleString('es-AR')} />
            <Stat label="Ticket promedio" value={money(t.ticket_promedio)} />
            <Stat label="Anuladas" value={t.anuladas.ventas.toLocaleString('es-AR')}>
              <span className="text-xs text-muted-foreground">{money(t.anuladas.total)} (no suman)</span>
            </Stat>
          </Stats>

          <Seccion>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{agrupar === 'dia' ? 'Día' : agrupar === 'semana' ? 'Semana' : 'Mes'}</TableHead>
                  <TableHead className="text-right">Ventas</TableHead>
                  {MEDIOS.map((m) => (
                    <TableHead key={m} className="text-right">
                      {MEDIOS_LABEL[m]}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="w-[22%] min-w-[120px]" aria-hidden="true" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((p) => (
                  <TableRow
                    key={p.periodo}
                    className="cursor-pointer"
                    onClick={() => abrir(p)}
                    title={agrupar === 'dia' ? 'Ver las ventas del día' : 'Ver por día'}
                  >
                    <TableCell>
                      {periodoLabel(agrupar, p)}
                      {p.anuladas.ventas > 0 && (
                        <span className="text-xs text-muted-foreground"> · {p.anuladas.ventas} anul.</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.ventas || <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    {MEDIOS.map((m) => (
                      <TableCell key={m} className="text-right tabular-nums">
                        {p.medios[m]?.total ? money(p.medios[m].total) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-semibold tabular-nums">{money(p.total)}</TableCell>
                    <TableCell>
                      <span className="block h-2.5 overflow-hidden rounded bg-muted">
                        <span
                          className="block h-full min-w-0.5 rounded-r bg-primary"
                          style={{ width: `${(p.total / max) * 100}%` }}
                        />
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter className="bg-transparent [&_td]:font-semibold">
                <TableRow className="border-t-2 hover:bg-transparent">
                  <TableCell>
                    Total{paginas > 1 && <span className="font-normal text-muted-foreground"> (todo el rango)</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{t.ventas}</TableCell>
                  {MEDIOS.map((m) => (
                    <TableCell key={m} className="text-right tabular-nums">
                      {money(t.medios[m]?.total)}
                    </TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums">{money(t.total)}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
            <Pager page={actual + 1} pages={paginas} onPage={(n) => setPagina(n - 1)} label="Páginas del histórico">
              Página {actual + 1} de {paginas} · {actual * POR_PAGINA + 1}–{actual * POR_PAGINA + visibles.length} de{' '}
              {periodos.length}
            </Pager>
          </Seccion>
        </div>
      )}

      {diaAbierto && (
        <Modal title={`Ventas del ${day(diaAbierto)}`} wide onClose={() => setDiaAbierto(null)}>
          {ventasDia.error && <Aviso tone="error">{ventasDia.error.message}</Aviso>}
          {!ventasDia.data ? (
            !ventasDia.error && <p className="text-muted-foreground">Cargando…</p>
          ) : (
            <SalesTable
              sales={ventasDia.data}
              onSelect={async (s) => {
                setEditandoPago(false);
                setCobrando(false);
                setVenta(await moduleApi(module, `/sales/${s.id}`));
              }}
            />
          )}
        </Modal>
      )}

      {venta && (
        // El histórico es solo de administradores, que pueden corregir el medio de pago de cualquier venta.
        // Anular se sigue haciendo desde Ventas.
        <Modal
          title={`Venta #${venta.numero}`}
          onClose={() => {
            setEditandoPago(false);
            setCobrando(false);
            setVenta(null);
          }}
        >
          <VentaDetalle sale={venta} conFecha>
            {venta.status === 'completada' && venta.pago_estado === 'pagada' && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="outline" disabled={editandoPago} onClick={() => setEditandoPago(true)}>
                  Cambiar medio de pago
                </Button>
              </div>
            )}
            {venta.status === 'completada' && venta.pago_estado === 'pendiente' && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={cobrando} onClick={() => setCobrando(true)}>
                  Registrar pago
                </Button>
              </div>
            )}
          </VentaDetalle>
          {cobrando && venta.status === 'completada' && venta.pago_estado === 'pendiente' && (
            <CambiarMedioPago
              key={`cobrar-${venta.id}`}
              cobrar
              module={module}
              sale={venta}
              cuentas={cuentas.data ?? []}
              onCancel={() => setCobrando(false)}
              onChanged={(updated) => {
                setCobrando(false);
                setVenta(updated);
                ventasDia.reload();
                reload();
              }}
            />
          )}
          {editandoPago && venta.status === 'completada' && venta.pago_estado === 'pagada' && (
            <CambiarMedioPago
              key={venta.id}
              module={module}
              sale={venta}
              cuentas={cuentas.data ?? []}
              onCancel={() => setEditandoPago(false)}
              onChanged={(updated) => {
                setEditandoPago(false);
                setVenta(updated);
                ventasDia.reload();
                reload();
              }}
            />
          )}
        </Modal>
      )}
    </>
  );
}
