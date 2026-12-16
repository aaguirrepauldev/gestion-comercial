'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { MODULES } from '@/lib/constants';
import { useLoad } from '@/lib/useLoad';
import { useDebounced } from '@/lib/useDebounced';
import ClienteForm, { EMPTY_CLIENTE } from '@/components/ClienteForm';
import ClientesAnaliticas from '@/components/ClientesAnaliticas';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Clientes del rubro (los de la librería no son los de la avícola: piden cosas distintas). En Ventas se puede elegir uno para que su nombre
// y dirección salgan en el comprobante. Un cliente que ya no se usa se da de baja (no se borra).
// Se abre en el Listado, para ver enseguida los clientes cargados. La pestaña Analíticas muestra cada cuánto
// compra cada cliente, qué productos pide y cómo paga.
export default function ClientesPage() {
  const [tab, setTab] = useState('listado');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const { module } = useParams();
  const clientes = useLoad(
    () => moduleApi(module, `/clientes?all=1${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    [module, q],
  );
  const [editing, setEditing] = useState(null);

  return (
    <>
      <PageHeader title={`Clientes de ${MODULES[module].name}`}>
        <Button onClick={() => setEditing(EMPTY_CLIENTE)}>+ Nuevo cliente</Button>
      </PageHeader>

      <Tabs value={tab} onValueChange={setTab} className="gap-[18px]">
        <TabsList>
          <TabsTrigger value="listado">📇 Listado</TabsTrigger>
          <TabsTrigger value="analiticas">📊 Analíticas</TabsTrigger>
        </TabsList>

        <TabsContent value="analiticas">
          <ClientesAnaliticas />
        </TabsContent>

        <TabsContent value="listado">
          <Seccion>
            <Input
              className="max-w-[420px]"
              placeholder="Buscar por nombre, apellido, teléfono o dirección…"
              aria-label="Buscar clientes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {clientes.error && <Aviso tone="error">{clientes.error.message}</Aviso>}
            {clientes.data?.length === 0 ? (
              <p className="text-muted-foreground">
                {q ? 'No hay clientes que coincidan con la búsqueda.' : 'Todavía no cargaste ningún cliente.'}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Apellido y nombre</TableHead>
                    <TableHead>Dirección</TableHead>
                    <TableHead>Teléfono</TableHead>
                    <TableHead>Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(clientes.data ?? []).map((c) => (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => setEditing({ ...c, active: !!c.active })}>
                      <TableCell>
                        {c.apellido}, {c.nombre}
                      </TableCell>
                      <TableCell>{c.direccion ?? <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell>{c.telefono ?? <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={c.active ? 'bg-green-100 text-ok' : 'bg-red-100 text-destructive'}
                        >
                          {c.active ? 'activo' : 'de baja'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Seccion>
        </TabsContent>
      </Tabs>

      {editing && (
        <ClienteForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            clientes.reload();
          }}
        />
      )}
    </>
  );
}
