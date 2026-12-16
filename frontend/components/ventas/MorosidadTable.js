'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { day, money } from '@/lib/format';

// Lista de morosidad: ventas registradas como pendientes de pago (de cualquier día), de la más vieja a la
// más nueva. Una fila abre el detalle; el botón va directo a registrar el pago.
export default function MorosidadTable({ sales, onSelect, onCobrar, cobrarDisabled }) {
  if (sales.length === 0) return <p className="text-sm text-muted-foreground">No hay ventas pendientes de pago.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Fecha</TableHead>
          <TableHead>#</TableHead>
          <TableHead>Cliente</TableHead>
          <TableHead>Vendedor</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Antigüedad</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.map((s) => (
          <TableRow key={s.id} onClick={() => onSelect(s)} className="cursor-pointer">
            <TableCell>{day(s.created_at)}</TableCell>
            <TableCell>{s.numero}</TableCell>
            <TableCell>{s.cliente_nombre ?? <span className="text-muted-foreground">Sin cliente</span>}</TableCell>
            <TableCell>{s.user_name}</TableCell>
            <TableCell className="text-right tabular-nums">{money(s.total)}</TableCell>
            <TableCell>
              <Badge variant="secondary" className={cn(s.dias > 30 ? 'bg-red-100 text-destructive' : 'bg-amber-100 text-warn')}>
                {s.dias === 0 ? 'Hoy' : s.dias === 1 ? '1 día' : `${s.dias} días`}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <Button
                variant="outline"
                size="sm"
                disabled={cobrarDisabled}
                title={cobrarDisabled ? 'Abrí la caja para registrar el pago' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onCobrar(s);
                }}
              >
                Registrar pago
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
