'use client';

import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, money, qty, time } from '@/lib/format';
import { CambiosMedioPago } from '@/components/CambiarMedioPago';

// Datos de una venta (medio de pago, vendedor, cliente, productos y total). Las acciones van como children.
// `conFecha` muestra fecha y hora en lugar de solo la hora (para ventas de otros días).
export default function VentaDetalle({ sale, conFecha = false, children }) {
  return (
    <div className="venta-detalle">
      <div className="venta-pago">
        {sale.pago_estado === 'pendiente' ? (
          <span className="badge warn">Pendiente de pago</span>
        ) : (
          <span className="badge pago">{PAYMENT_METHODS[sale.payment_method] ?? sale.payment_method}</span>
        )}
        {sale.cuenta_nombre && <span className="venta-cuenta">{sale.cuenta_nombre}</span>}
        {sale.status === 'anulada' && (
          <span className="badge danger">Anulada por {sale.cancelled_by_name}</span>
        )}
      </div>
      <dl className="venta-meta">
        <div>
          <dt>{conFecha ? 'Fecha' : 'Hora'}</dt>
          <dd>{conFecha ? dateTime(sale.created_at) : time(sale.created_at)}</dd>
        </div>
        <div>
          <dt>Vendedor</dt>
          <dd>{sale.user_name}</dd>
        </div>
        {sale.presupuesto && (
          <div>
            <dt>Presupuesto</dt>
            <dd>#{sale.presupuesto.numero}</dd>
          </div>
        )}
        {sale.pagada_at && (
          <div>
            <dt>Cobrada</dt>
            <dd>
              {dateTime(sale.pagada_at)} · {sale.pagada_por_name}
              {sale.pago_session_numero && <span className="muted"> · Caja #{sale.pago_session_numero}</span>}
            </dd>
          </div>
        )}
        {sale.cliente_nombre && (
          <div className="venta-meta-cliente">
            <dt>Cliente</dt>
            <dd>
              {sale.cliente_nombre}
              {sale.cliente_direccion && <span className="muted"> · {sale.cliente_direccion}</span>}
            </dd>
          </div>
        )}
      </dl>
      <CambiosMedioPago changes={sale.payment_changes} />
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
          {sale.items.map((i) => (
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
        <strong>{money(sale.total)}</strong>
      </div>
      {children}
    </div>
  );
}
