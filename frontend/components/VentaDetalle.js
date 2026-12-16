'use client';

import { PAYMENT_METHODS } from '@/lib/constants';
import { dateTime, money, qty, time } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CambiosMedioPago } from '@/components/CambiarMedioPago';

// Datos de una venta (medio de pago, vendedor, cliente, productos y total). Las acciones van como children.
// `conFecha` muestra fecha y hora en lugar de solo la hora (para ventas de otros días).
export default function VentaDetalle({ sale, conFecha = false, children }) {
  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {sale.pago_estado === 'pendiente' ? (
          <Badge variant="secondary" className="bg-amber-100 px-2.5 py-1 text-xs text-warn">
            Pendiente de pago
          </Badge>
        ) : (
          <Badge variant="outline" className="border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-primary">
            {PAYMENT_METHODS[sale.payment_method] ?? sale.payment_method}
          </Badge>
        )}
        {sale.cuenta_nombre && <span className="font-medium text-muted-foreground">{sale.cuenta_nombre}</span>}
        {sale.status === 'anulada' && (
          <Badge variant="secondary" className="bg-red-100 text-destructive">
            Anulada por {sale.cancelled_by_name}
          </Badge>
        )}
      </div>
      <Datos>
        <Dato label={conFecha ? 'Fecha' : 'Hora'}>{conFecha ? dateTime(sale.created_at) : time(sale.created_at)}</Dato>
        <Dato label="Vendedor">{sale.user_name}</Dato>
        {sale.presupuesto && <Dato label="Presupuesto">#{sale.presupuesto.numero}</Dato>}
        {sale.pagada_at && (
          <Dato label="Cobrada">
            {dateTime(sale.pagada_at)} · {sale.pagada_por_name}
            {sale.pago_session_numero && (
              <span className="font-normal text-muted-foreground"> · Caja #{sale.pago_session_numero}</span>
            )}
          </Dato>
        )}
        {sale.cliente_nombre && (
          <Dato label="Cliente" className="col-span-full">
            {sale.cliente_nombre}
            {sale.cliente_direccion && <span className="font-normal text-muted-foreground"> · {sale.cliente_direccion}</span>}
          </Dato>
        )}
      </Datos>
      <CambiosMedioPago changes={sale.payment_changes} />
      <ItemsTabla items={sale.items} />
      <TotalBox total={sale.total} />
      {children}
    </div>
  );
}

export function Dato({ label, className, children }) {
  return (
    <div className={className}>
      <dt className="mb-0.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

// Recuadro gris con los datos de una venta o presupuesto (cada uno es un <Dato>).
export function Datos({ children }) {
  return (
    <dl className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-x-4 gap-y-3 rounded-lg border bg-muted/50 px-3.5 py-3">
      {children}
    </dl>
  );
}

const HEAD = 'text-[11px] tracking-wider text-muted-foreground uppercase';

// Productos de una venta o presupuesto. En el celular cantidad y precio van debajo del nombre.
export function ItemsTabla({ items }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={HEAD}>Producto</TableHead>
          <TableHead className={`hidden text-right sm:table-cell ${HEAD}`}>Cantidad</TableHead>
          <TableHead className={`hidden text-right sm:table-cell ${HEAD}`}>Precio</TableHead>
          <TableHead className={`text-right ${HEAD}`}>Subtotal</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((i) => (
          <TableRow key={i.id} className="hover:bg-transparent">
            <TableCell className="py-2.5 whitespace-normal">
              <span className="font-medium">{i.product_name}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">
                {qty(i.qty, i.unit)} × {money(i.unit_price)}
              </span>
            </TableCell>
            <TableCell className="hidden py-2.5 text-right tabular-nums sm:table-cell">{qty(i.qty, i.unit)}</TableCell>
            <TableCell className="hidden py-2.5 text-right text-muted-foreground tabular-nums sm:table-cell">
              {money(i.unit_price)}
            </TableCell>
            <TableCell className="py-2.5 text-right font-semibold tabular-nums">{money(i.subtotal)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function TotalBox({ total }) {
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-primary/10 px-4 py-3.5">
      <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Total</span>
      <strong className="text-[22px] text-primary tabular-nums sm:text-[26px]">{money(total)}</strong>
    </div>
  );
}
