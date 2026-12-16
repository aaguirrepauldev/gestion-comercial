'use client';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ESTADOS_NEGOCIO } from '@/lib/constants';
import { day, money } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import Etiqueta from '@/components/Etiqueta';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Estado de la suscripción del negocio y cómo pagarla (por ahora, transferencia).
export default function SuscripcionPage() {
  const { user } = useAuth();
  const { data, error } = useLoad(() => api('/suscripcion'), []);

  if (user.role !== 'admin') return <Aviso tone="error">Requiere rol administrador.</Aviso>;
  if (error) return <Aviso tone="error">{error.message}</Aviso>;
  if (!data) return <p className="text-muted-foreground">Cargando…</p>;

  const estado = ESTADOS_NEGOCIO[data.estado] ?? { label: data.estado, badge: '' };
  const fila = 'flex items-center justify-between gap-3 border-b border-dashed py-1.5 last:border-0';

  return (
    <>
      <PageHeader title="Mi suscripción" />

      <div className="grid grid-cols-1 items-start gap-x-[18px] min-[1101px]:grid-cols-2">
        <Seccion title={data.nombre}>
          <div>
            <div className={fila}>
              <span>Estado</span>
              <Etiqueta tono={estado.badge}>{estado.label}</Etiqueta>
            </div>
            <div className={fila}>
              <span>{data.estado === 'prueba' ? 'La prueba termina el' : 'Pagado hasta el'}</span>
              <strong>{data.vence_el ? day(data.vence_el) : 'Sin vencimiento'}</strong>
            </div>
            {data.dias_restantes !== null && data.dias_restantes >= 0 && (
              <div className={fila}>
                <span>Días restantes</span>
                <span>{data.dias_restantes}</span>
              </div>
            )}
            {data.precio_mensual && (
              <div className={fila}>
                <span>Precio mensual</span>
                <span className="tabular-nums">{money(data.precio_mensual)}</span>
              </div>
            )}
          </div>
        </Seccion>

        <Seccion title="Cómo pagar">
          {data.datos_transferencia ? (
            <>
              <p className="text-muted-foreground">Transferí a esta cuenta y mandanos el comprobante. Lo acreditamos en el día.</p>
              <pre className="rounded-md border bg-muted/50 p-3 font-[inherit] whitespace-pre-wrap">{data.datos_transferencia}</pre>
            </>
          ) : (
            <p className="text-muted-foreground">Escribinos y te pasamos los datos para transferir.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Al acreditar el pago se extiende el vencimiento. Si se vence, tus datos no se borran: el sistema queda en
            modo consulta hasta que se renueva.
          </p>
        </Seccion>
      </div>

      <Seccion title="Pagos registrados">
        {data.pagos.length === 0 ? (
          <p className="text-muted-foreground">Todavía no hay pagos.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Medio</TableHead>
                <TableHead>Referencia</TableHead>
                <TableHead>Cubre hasta</TableHead>
                <TableHead className="text-right">Monto</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.pagos.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{day(p.fecha)}</TableCell>
                  <TableCell className="capitalize">{p.metodo}</TableCell>
                  <TableCell>{p.referencia ?? '—'}</TableCell>
                  <TableCell>{day(p.hasta)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.monto)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Seccion>
    </>
  );
}
