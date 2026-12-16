'use client';

import { useEffect, useState } from 'react';
import { api, moduleApi } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { PAYMENT_METHODS } from '@/lib/constants';
import { day, money, shortDay } from '@/lib/format';
import Modal from '@/components/Modal';
import SalesTable from '@/components/SalesTable';
import VentaDetalle from '@/components/VentaDetalle';
import CambiarMedioPago from '@/components/CambiarMedioPago';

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
      <header className="hist-head">
        <div className="hist-head-top">
          <div className="hist-title">
            <span className="hist-icon" aria-hidden="true">📈</span>
            <div>
              <h2>Histórico de ventas</h2>
              <p className="muted small">
                {data
                  ? `Del ${day(data.desde)} al ${day(data.hasta)} · ${data.dias} ${data.dias === 1 ? 'día' : 'días'}`
                  : 'Cargando…'}
              </p>
            </div>
          </div>
          {data && (
            <button className="btn outline small hist-csv" onClick={() => descargarCsv(data)} title="Descargar en CSV (Excel)">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Descargar CSV</span>
            </button>
          )}
        </div>

        <div className="hist-controls">
          <div className="segmented" role="radiogroup" aria-label="Agrupar por">
            {AGRUPACIONES.map(([key, label]) => (
              <button
                key={key}
                role="radio"
                aria-checked={agrupar === key}
                className={agrupar === key ? 'on' : ''}
                onClick={() => cambiarAgrupacion(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="date-range" role="group" aria-label="Rango de fechas">
            <svg className="date-range-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <line x1="16" y1="2" x2="16" y2="6" />
              <line x1="8" y1="2" x2="8" y2="6" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <label>
              <span>Desde</span>
              <input
                type="date"
                value={rango.desde || data?.desde || ''}
                max={rango.hasta || data?.hasta}
                onChange={(e) => setRango((r) => ({ ...r, desde: e.target.value }))}
              />
            </label>
            <span className="date-range-sep" aria-hidden="true">→</span>
            <label>
              <span>Hasta</span>
              <input
                type="date"
                value={rango.hasta || data?.hasta || ''}
                min={rango.desde || data?.desde}
                onChange={(e) => setRango((r) => ({ ...r, hasta: e.target.value }))}
              />
            </label>
            {(rango.desde || rango.hasta) && (
              <button className="date-range-reset" onClick={() => setRango({ desde: '', hasta: '' })} title="Volver al rango por defecto">
                ✕<span className="sr-only">Restablecer rango</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {error && <div className="alert error">{error.message}</div>}
      {!data ? (
        !error && <p className="muted">Cargando…</p>
      ) : (
        <div style={loading ? { opacity: 0.6 } : undefined}>
          <section className="stats">
            <div className="card stat">
              <span className="muted">Total vendido</span>
              <strong>{money(t.total)}</strong>
            </div>
            <div className="card stat">
              <span className="muted">Ventas</span>
              <strong>{t.ventas.toLocaleString('es-AR')}</strong>
            </div>
            <div className="card stat">
              <span className="muted">Ticket promedio</span>
              <strong>{money(t.ticket_promedio)}</strong>
            </div>
            <div className="card stat">
              <span className="muted">Anuladas</span>
              <strong>{t.anuladas.ventas.toLocaleString('es-AR')}</strong>
              <span className="small muted">{money(t.anuladas.total)} (no suman)</span>
            </div>
          </section>

          <section className="card">
            <div className="table-x">
              <table className="hover historico">
                <thead>
                  <tr>
                    <th>{agrupar === 'dia' ? 'Día' : agrupar === 'semana' ? 'Semana' : 'Mes'}</th>
                    <th className="num">Ventas</th>
                    {MEDIOS.map((m) => (
                      <th key={m} className="num">{MEDIOS_LABEL[m]}</th>
                    ))}
                    <th className="num">Total</th>
                    <th className="bar-col" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((p) => (
                    <tr key={p.periodo} onClick={() => abrir(p)} title={agrupar === 'dia' ? 'Ver las ventas del día' : 'Ver por día'}>
                      <td>
                        {periodoLabel(agrupar, p)}
                        {p.anuladas.ventas > 0 && <span className="small muted"> · {p.anuladas.ventas} anul.</span>}
                      </td>
                      <td className="num">{p.ventas || <span className="muted">—</span>}</td>
                      {MEDIOS.map((m) => (
                        <td key={m} className="num">
                          {p.medios[m]?.total ? money(p.medios[m].total) : <span className="muted">—</span>}
                        </td>
                      ))}
                      <td className="num">
                        <strong>{money(p.total)}</strong>
                      </td>
                      <td className="bar-col">
                        <span className="bar-track">
                          <span className="bar-fill" style={{ width: `${(p.total / max) * 100}%` }} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total{paginas > 1 && <span className="muted"> (todo el rango)</span>}</th>
                    <th className="num">{t.ventas}</th>
                    {MEDIOS.map((m) => (
                      <th key={m} className="num">{money(t.medios[m]?.total)}</th>
                    ))}
                    <th className="num">{money(t.total)}</th>
                    <th className="bar-col" />
                  </tr>
                </tfoot>
              </table>
            </div>
            {paginas > 1 && (
              <nav className="pager" aria-label="Páginas del histórico">
                <button className="btn outline small" disabled={actual === 0} onClick={() => setPagina(0)} title="Primera página">
                  «
                </button>
                <button className="btn outline small" disabled={actual === 0} onClick={() => setPagina(actual - 1)}>
                  ‹ Anterior
                </button>
                <span className="small muted">
                  Página {actual + 1} de {paginas} · {actual * POR_PAGINA + 1}–{actual * POR_PAGINA + visibles.length} de{' '}
                  {periodos.length}
                </span>
                <button className="btn outline small" disabled={actual === paginas - 1} onClick={() => setPagina(actual + 1)}>
                  Siguiente ›
                </button>
                <button
                  className="btn outline small"
                  disabled={actual === paginas - 1}
                  onClick={() => setPagina(paginas - 1)}
                  title="Última página"
                >
                  »
                </button>
              </nav>
            )}
          </section>
        </div>
      )}

      {diaAbierto && (
        <Modal title={`Ventas del ${day(diaAbierto)}`} wide onClose={() => setDiaAbierto(null)}>
          {ventasDia.error && <div className="alert error">{ventasDia.error.message}</div>}
          {!ventasDia.data ? (
            !ventasDia.error && <p className="muted">Cargando…</p>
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
              <div className="row-actions venta-acciones">
                <button className="btn outline" disabled={editandoPago} onClick={() => setEditandoPago(true)}>
                  Cambiar medio de pago
                </button>
              </div>
            )}
            {venta.status === 'completada' && venta.pago_estado === 'pendiente' && (
              <div className="row-actions venta-acciones">
                <button className="btn primary" disabled={cobrando} onClick={() => setCobrando(true)}>
                  Registrar pago
                </button>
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
