'use client';

import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { dateTime, day, money, paymentLabel, time } from '@/lib/format';

// Ventas de un día o de una caja. Con `onSelect` cada fila abre su detalle.
// Una venta que se registró pendiente y se cobró otro día muestra la fecha de la venta y cuándo y en qué caja
// se cobró: así aparece tanto en la caja de la venta como en la del cobro y se entiende dónde entró la plata.
export default function SalesTable({ sales, onSelect }) {
  if (sales.length === 0) return <p className="text-sm text-muted-foreground">No hay ventas.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>#</TableHead>
          <TableHead>Hora</TableHead>
          <TableHead>Vendedor</TableHead>
          <TableHead>Cliente</TableHead>
          <TableHead>Medio de pago</TableHead>
          <TableHead className="text-right">Ítems</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Estado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.map((s) => {
          const anulada = s.status === 'anulada';
          const pendiente = !anulada && s.pago_estado === 'pendiente';
          return (
            <TableRow
              key={s.id}
              onClick={onSelect && (() => onSelect(s))}
              className={cn(onSelect && 'cursor-pointer', anulada && 'text-muted-foreground [&>td:not(:last-child)]:line-through')}
            >
              <TableCell>{s.numero}</TableCell>
              <TableCell>
                {s.pagada_at && s.pagada_at.slice(0, 10) !== s.created_at.slice(0, 10) ? (
                  <>
                    {time(s.created_at)}
                    <div className="text-xs text-muted-foreground">{day(s.created_at)}</div>
                  </>
                ) : (
                  time(s.created_at)
                )}
              </TableCell>
              <TableCell>{s.user_name}</TableCell>
              <TableCell>{s.cliente_nombre ?? <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell>
                {paymentLabel(s)}
                {s.pagada_at && (
                  <div className="text-xs text-muted-foreground">
                    Cobrada {dateTime(s.pagada_at)}
                    {s.pago_session_numero && ` · Caja #${s.pago_session_numero}`}
                  </div>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{s.items_count}</TableCell>
              <TableCell className="text-right tabular-nums">{money(s.total)}</TableCell>
              <TableCell>
                <Badge
                  variant="secondary"
                  className={
                    anulada ? 'bg-red-100 text-destructive' : pendiente ? 'bg-amber-100 text-warn' : 'bg-green-100 text-ok'
                  }
                >
                  {pendiente ? 'pendiente de pago' : s.status}
                </Badge>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
