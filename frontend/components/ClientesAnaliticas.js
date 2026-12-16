'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, day, money, qty } from '@/lib/format';
import Modal from '@/components/Modal';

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
  al_dia: { label: 'al día', badge: 'ok' },
  atrasado: { label: 'atrasado', badge: 'warn' },
  un_pedido: { label: 'un pedido', badge: '' },
};

const ORDENES = {
  pedidos: { label: 'Más pedidos', fn: (a, b) => b.pedidos - a.pedidos || b.total - a.total },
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
    <div className="filters" role="group" aria-label="Período">
      {PERIODOS.map((p) => (
        <button
          key={p.dias}
          className={`btn small ${value === p.dias ? 'primary' : 'outline'}`}
          aria-pressed={value === p.dias}
          onClick={() => onChange(p.dias)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

// Barras horizontales de un solo color: la parte de los pedidos que se pagó con cada medio.
function MediosDePago({ medios }) {
  const pedidos = medios.reduce((a, m) => a + m.pedidos, 0);
  if (pedidos === 0) return <p className="muted">Sin pedidos en el período.</p>;
  const max = Math.max(...medios.map((m) => m.pedidos));
  return (
    <div className="bars">
      {medios.map((m) => (
        <div
          key={m.payment_method}
          className="bar-row"
          title={`${medio(m.payment_method)}: ${m.pedidos} pedidos (${pct(m.pedidos, pedidos)}%) · ${money(m.total)}`}
        >
          <span className="bar-label">{medio(m.payment_method)}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(m.pedidos / max) * 100}%` }} />
          </span>
          <span className="bar-value">
            <strong>{pct(m.pedidos, pedidos)}%</strong>
            <span className="muted small">
              {' '}
              {m.pedidos} ped. · {money(m.total)}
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

  const clientes = useMemo(() => [...(data?.clientes ?? [])].sort(ORDENES[orden].fn), [data, orden]);
  const atrasados = useMemo(
    () => (data?.clientes ?? []).filter((c) => c.estado === 'atrasado').sort(ORDENES.atraso.fn),
    [data],
  );

  return (
    <>
      <div className="toolbar">
        <PeriodoSelector value={dias} onChange={setDias} />
        {data && (
          <span className="muted small">
            {data.periodo.desde
              ? `Del ${day(data.periodo.desde)} al ${day(data.periodo.hasta)}`
              : 'Desde el primer pedido'}
          </span>
        )}
      </div>

      {error && <div className="alert error">{error.message}</div>}
      {!data ? (
        !error && <p className="muted">Cargando…</p>
      ) : (
        <>
          <section className="stats">
            <div className="card stat">
              <span className="muted">Clientes que compraron</span>
              <strong>{data.resumen.clientes}</strong>
              <span className="small muted">{data.resumen.pct_con_cliente}% de las ventas se cargaron con cliente</span>
            </div>
            <div className="card stat">
              <span className="muted">Pedidos de clientes</span>
              <strong>{data.resumen.pedidos}</strong>
              <span className="small muted">Ticket promedio {money(data.resumen.ticket_promedio)}</span>
            </div>
            <div className="card stat">
              <span className="muted">Facturado a clientes</span>
              <strong>{money(data.resumen.total)}</strong>
              <span className="small muted">de {data.resumen.ventas} ventas en el período</span>
            </div>
            <div className="card stat">
              <span className="muted">Frecuencia de compra</span>
              <strong>{cadaCuanto(data.resumen.frecuencia_promedio_dias)}</strong>
              <span className="small muted">promedio de {data.resumen.recurrentes} clientes que repitieron</span>
            </div>
          </section>

          {data.resumen.pedidos === 0 ? (
            <section className="card">
              <p className="muted">
                No hay ventas con cliente en este período. Para que aparezcan acá, elegí el cliente al cobrar en Ventas.
              </p>
            </section>
          ) : (
            <>
              <section className="grid-2">
                <div className="card">
                  <h2>Medios de pago</h2>
                  <MediosDePago medios={data.medios_pago} />
                </div>
                <div className="card">
                  <h2>Productos que más piden los clientes</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th className="num">Clientes</th>
                        <th className="num">Pedidos</th>
                        <th className="num">Cantidad</th>
                        <th className="num">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.productos.map((p) => (
                        <tr key={`${p.name}-${p.unit}`}>
                          <td>{p.name}</td>
                          <td className="num">{p.clientes}</td>
                          <td className="num">{p.pedidos}</td>
                          <td className="num">{qty(p.qty, p.unit)}</td>
                          <td className="num">{money(p.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {atrasados.length > 0 && (
                <section className="card">
                  <h2>Hace rato que no compran ({atrasados.length})</h2>
                  <p className="muted small">
                    Clientes que ya tardaron más del doble de lo que suelen tardar en volver.
                  </p>
                  <table className="hover">
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Teléfono</th>
                        <th>Suele comprar</th>
                        <th>Último pedido</th>
                      </tr>
                    </thead>
                    <tbody>
                      {atrasados.map((c) => (
                        <tr key={c.id} onClick={() => setDetalle(c)}>
                          <td>{c.nombre}</td>
                          <td>{c.telefono ?? <span className="muted">—</span>}</td>
                          <td>{cadaCuanto(c.frecuencia_dias).toLowerCase()}</td>
                          <td className="warn">{hace(c.dias_sin_comprar).toLowerCase()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}

              <section className="card">
                <div className="page-header">
                  <h2 style={{ margin: 0 }}>Pedidos por cliente</h2>
                  <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <span className="muted small">Ordenar por</span>
                    <select value={orden} onChange={(e) => setOrden(e.target.value)}>
                      {Object.entries(ORDENES).map(([key, o]) => (
                        <option key={key} value={key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="hover">
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th className="num">Pedidos</th>
                        <th className="num">Total</th>
                        <th className="num">Ticket prom.</th>
                        <th>Frecuencia</th>
                        <th>Último pedido</th>
                        <th>Suele pagar con</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientes.map((c) => (
                        <tr key={c.id} onClick={() => setDetalle(c)}>
                          <td>
                            {c.nombre}
                            {!c.active && (
                              <span className="badge danger" style={{ marginLeft: 6 }}>
                                de baja
                              </span>
                            )}
                          </td>
                          <td className="num">{c.pedidos}</td>
                          <td className="num">{money(c.total)}</td>
                          <td className="num">{money(c.ticket_promedio)}</td>
                          <td>{cadaCuanto(c.frecuencia_dias)}</td>
                          <td>{hace(c.dias_sin_comprar)}</td>
                          <td>{c.medio_preferido ? medio(c.medio_preferido) : '—'}</td>
                          <td>
                            <span className={`badge ${ESTADOS[c.estado].badge}`}>{ESTADOS[c.estado].label}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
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
      <div className="toolbar">
        <PeriodoSelector value={dias} onChange={setDias} />
        {data?.cliente.telefono && <span className="muted small">Tel. {data.cliente.telefono}</span>}
      </div>
      {error && <div className="alert error">{error.message}</div>}
      {!data ? (
        !error && <p className="muted">Cargando…</p>
      ) : r.pedidos === 0 ? (
        <p className="muted">Este cliente no tiene pedidos en el período.</p>
      ) : (
        <>
          <section className="stats">
            <div className="card stat">
              <span className="muted">Pedidos</span>
              <strong>{r.pedidos}</strong>
              <span className="small muted">desde el {day(r.primer_pedido)}</span>
            </div>
            <div className="card stat">
              <span className="muted">Total comprado</span>
              <strong>{money(r.total)}</strong>
              <span className="small muted">Ticket promedio {money(r.ticket_promedio)}</span>
            </div>
            <div className="card stat">
              <span className="muted">Frecuencia</span>
              <strong>{cadaCuanto(r.frecuencia_dias)}</strong>
              <span className="small muted">{r.pedidos < 2 ? 'Hizo un solo pedido' : 'en promedio'}</span>
            </div>
            <div className="card stat">
              <span className="muted">Último pedido</span>
              <strong className={r.estado === 'atrasado' ? 'warn' : ''}>{hace(r.dias_sin_comprar)}</strong>
              <span className={`badge ${ESTADOS[r.estado].badge}`}>{ESTADOS[r.estado].label}</span>
            </div>
          </section>

          <section className="grid-2">
            <div>
              <h3>Productos que suele pedir</h3>
              <table>
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th className="num">Veces</th>
                    <th className="num">Cantidad</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.productos.map((p) => (
                    <tr key={`${p.name}-${p.unit}`}>
                      <td>
                        {p.name}
                        <div className="muted small">
                          en {pct(p.pedidos, r.pedidos)}% de sus pedidos · última vez {day(p.ultima_vez)}
                        </div>
                      </td>
                      <td className="num">{p.pedidos}</td>
                      <td className="num">{qty(p.qty, p.unit)}</td>
                      <td className="num">{money(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3>Medios de pago</h3>
              <MediosDePago medios={data.medios_pago} />
            </div>
          </section>

          <h3>Últimos pedidos</h3>
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>#</th>
                <th>Medio de pago</th>
                <th className="num">Ítems</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.pedidos.map((s) => (
                <tr key={s.id}>
                  <td>{dateTime(s.created_at)}</td>
                  <td>{s.numero}</td>
                  <td>
                    {medio(s.payment_method)}
                    {s.cuenta_nombre && <span className="muted"> · {s.cuenta_nombre}</span>}
                  </td>
                  <td className="num">{s.items_count}</td>
                  <td className="num">{money(s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
