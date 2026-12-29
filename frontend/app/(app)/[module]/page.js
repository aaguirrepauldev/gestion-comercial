'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { MODULES } from '@/lib/constants';
import { money, qty, shortDay } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import { useAuth } from '@/lib/auth';
import VentasHistorico from '@/components/VentasHistorico';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Stat, Stats } from '@/components/Stats';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Inicio del rubro. Los administradores ven además el histórico de ventas (día, semana, mes) como tablero;
// los vendedores ven el resumen del día y los últimos 7 días, sin los totales en pesos (solo los ve un admin).
export default function DashboardPage() {
  const { module } = useParams();
  const { user } = useAuth();
  const esAdmin = user?.role === 'admin';
  const { data, error } = useLoad(() => moduleApi(module, '/dashboard'), [module]);

  if (error) return <Aviso tone="error">{error.message}</Aviso>;
  if (!data) return <p className="text-muted-foreground">Cargando…</p>;

  const nota = (t) => <span className="text-xs text-muted-foreground">{t}</span>;

  return (
    <>
      <PageHeader title={`${MODULES[module].icon} ${MODULES[module].name}`} />

      <Stats>
        {esAdmin ? (
          <Stat label="Ventas de hoy" value={money(data.today.total)}>
            {nota(`${data.today.count} operaciones`)}
          </Stat>
        ) : (
          <Stat label="Ventas de hoy" value={data.today.count}>
            {nota('operaciones')}
          </Stat>
        )}
        {data.cash ? (
          <Stat label="Caja" value={<span className="text-ok">Abierta</span>}>
            {nota(`Efectivo esperado ${money(data.cash.expected_cash)}`)}
          </Stat>
        ) : (
          <Stat label="Caja" value={<span className="text-destructive">Cerrada</span>}>
            <Link className="text-xs text-primary hover:underline" href={`/${module}/caja`}>
              Abrir caja →
            </Link>
          </Stat>
        )}
        <Stat
          label="Stock bajo"
          value={<span className={data.lowStock.length ? 'text-destructive' : 'text-ok'}>{data.lowStock.length}</span>}
        >
          {nota('productos bajo el mínimo')}
        </Stat>
        {/* El costo solo llega para los administradores */}
        {data.inventory.cost_value !== undefined ? (
          <Stat label="Inventario (a costo)" value={money(data.inventory.cost_value)}>
            {nota(`${data.inventory.products} productos · venta ${money(data.inventory.retail_value)}`)}
          </Stat>
        ) : (
          <Stat label="Inventario (a precio de venta)" value={money(data.inventory.retail_value)}>
            {nota(`${data.inventory.products} productos`)}
          </Stat>
        )}
      </Stats>

      {esAdmin && (
        <section className="mt-2 mb-[18px]">
          <VentasHistorico module={module} />
        </section>
      )}

      <section className="grid grid-cols-1 items-start gap-x-[18px] min-[1101px]:grid-cols-2">
        {!esAdmin && (
          <Seccion title="Últimos 7 días">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Día</TableHead>
                  <TableHead className="text-right">Operaciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.last7Days.map((d) => (
                  <TableRow key={d.day}>
                    <TableCell>{shortDay(d.day)}</TableCell>
                    <TableCell className="text-right tabular-nums">{d.count}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Seccion>
        )}

        <Seccion title="Más vendidos hoy">
          {data.topProducts.length === 0 ? (
            <p className="text-muted-foreground">Todavía no hay ventas hoy.</p>
          ) : (
            <Table>
              <TableBody>
                {data.topProducts.map((p) => (
                  <TableRow key={p.name}>
                    <TableCell className="whitespace-normal">{p.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{qty(p.qty, p.unit)}</TableCell>
                    {esAdmin && <TableCell className="text-right tabular-nums">{money(p.total)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {!esAdmin && (
            <>
              <h2 className="mt-3 text-base font-semibold">Reponer</h2>
              <Reponer data={data} />
            </>
          )}
        </Seccion>

        {esAdmin && (
          <Seccion title="Reponer">
            <Reponer data={data} />
          </Seccion>
        )}
      </section>
    </>
  );
}

function Reponer({ data }) {
  if (data.lowStock.length === 0) return <p className="text-muted-foreground">Todo el stock está por encima del mínimo.</p>;
  return (
    <Table>
      <TableBody>
        {data.lowStock.map((p) => (
          <TableRow key={p.id}>
            <TableCell className="whitespace-normal">{p.name}</TableCell>
            <TableCell className="text-right text-destructive tabular-nums">{qty(p.stock, p.unit)}</TableCell>
            <TableCell className="text-right text-muted-foreground tabular-nums">mín. {qty(p.min_stock, p.unit)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
