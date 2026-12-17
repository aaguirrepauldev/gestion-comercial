'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { STOCK_MOVEMENT_TYPES } from '@/lib/constants';
import { downloadCatalogTemplate, parseCatalog, readTextFile } from '@/lib/csv';
import { dateTime, money, qty } from '@/lib/format';
import { useDebounced } from '@/lib/useDebounced';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import DateRange from '@/components/DateRange';
import Pager from '@/components/Pager';
import { Campo, FormActions, Opcion } from '@/components/Campo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

const EMPTY_PRODUCT = { code: '', name: '', category: '', unit: 'unidad', cost: '', price: '', stock: '', min_stock: '', track_stock: 1 };

export default function StockPage() {
  const dialog = useDialog();
  const { module } = useParams();
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState(null); // producto (o EMPTY_PRODUCT para alta)
  const [moving, setMoving] = useState(null); // producto al que se le registra un movimiento
  const [importing, setImporting] = useState(false);

  const debouncedSearch = useDebounced(search.trim());

  const query = new URLSearchParams({
    ...(debouncedSearch && { q: debouncedSearch }),
    ...(onlyLow && { low: '1' }),
    ...(showInactive && { all: '1' }),
  }).toString();
  const products = useLoad(() => moduleApi(module, `/products?${query}`), [module, query]);
  const [movementsVersion, setMovementsVersion] = useState(0);

  const refresh = () => {
    products.reload();
    setMovementsVersion((v) => v + 1);
  };

  async function toggleActive(p) {
    if (
      p.active &&
      !(await dialog.confirm({
        title: `¿Desactivar "${p.name}"?`,
        message: 'Dejará de aparecer en ventas. Podés volver a activarlo cuando quieras.',
        confirmLabel: 'Desactivar',
        danger: true,
      }))
    )
      return;
    try {
      await moduleApi(module, `/products/${p.id}`, { method: 'PUT', body: { active: !p.active } });
      refresh();
    } catch (err) {
      dialog.alert({ title: 'No se pudo actualizar el producto', message: err.message, danger: true });
    }
  }

  return (
    <>
      <PageHeader title="Stock">
        {isAdmin && (
          <>
            <Button variant="outline" onClick={() => setImporting(true)}>
              Importar CSV
            </Button>
            <Button onClick={() => setEditing(EMPTY_PRODUCT)}>+ Nuevo producto</Button>
          </>
        )}
      </PageHeader>

      <Seccion>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Input
            className="max-w-[420px]"
            placeholder="Buscar por nombre, código o categoría…"
            aria-label="Buscar productos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Opcion>
            <Checkbox checked={onlyLow} onCheckedChange={(v) => setOnlyLow(v === true)} /> Solo stock bajo
          </Opcion>
          {isAdmin && (
            <Opcion>
              <Checkbox checked={showInactive} onCheckedChange={(v) => setShowInactive(v === true)} /> Ver inactivos
            </Opcion>
          )}
        </div>

        {products.error && <Aviso tone="error">{products.error.message}</Aviso>}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Producto</TableHead>
              <TableHead>Categoría</TableHead>
              {isAdmin && <TableHead className="text-right">Costo</TableHead>}
              <TableHead className="text-right">Precio</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              <TableHead className="text-right">Mínimo</TableHead>
              {isAdmin && <TableHead className="text-right">Acciones</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(products.data ?? []).map((p) => (
              <TableRow
                key={p.id}
                className={cn(!p.active && 'text-muted-foreground [&>td:not(:last-child)]:line-through')}
              >
                <TableCell className="text-muted-foreground">{p.code}</TableCell>
                <TableCell className="whitespace-normal">
                  {p.name} {p.unit === 'kg' && <Badge variant="secondary">kg</Badge>}
                </TableCell>
                <TableCell className="text-muted-foreground">{p.category}</TableCell>
                {isAdmin && <TableCell className="text-right tabular-nums">{money(p.cost)}</TableCell>}
                <TableCell className="text-right tabular-nums">{money(p.price)}</TableCell>
                {p.track_stock ? (
                  <>
                    <TableCell
                      className={cn('text-right tabular-nums', p.stock <= p.min_stock && 'font-semibold text-destructive')}
                    >
                      {p.stock < 0 && (
                        <Badge
                          variant="secondary"
                          className="mr-1 bg-red-100 text-destructive"
                          title="Se vendió más de lo que había cargado"
                        >
                          Negativo
                        </Badge>
                      )}
                      {qty(p.stock, p.unit)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {qty(p.min_stock, p.unit)}
                    </TableCell>
                  </>
                ) : (
                  <TableCell className="text-right text-muted-foreground" colSpan={2}>
                    No controla stock
                  </TableCell>
                )}
                {isAdmin && (
                  <TableCell className="text-right">
                    {/* Tres lugares fijos: si el producto no admite movimientos queda el hueco y las filas no se corren. */}
                    <div className="inline-grid grid-cols-[96px_64px_86px] justify-end gap-1.5">
                      {p.active && p.track_stock ? (
                        <Button variant="outline" size="sm" onClick={() => setMoving(p)}>
                          Movimiento
                        </Button>
                      ) : (
                        <span aria-hidden="true" />
                      )}
                      <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                        Editar
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className={
                          p.active
                            ? 'text-destructive hover:border-red-200 hover:bg-red-50 hover:text-destructive'
                            : 'text-ok hover:border-green-200 hover:bg-green-50 hover:text-ok'
                        }
                        onClick={() => toggleActive(p)}
                      >
                        {p.active ? 'Desactivar' : 'Activar'}
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {products.data?.length === 0 && <p className="text-muted-foreground">No hay productos.</p>}
      </Seccion>

      <StockMovements module={module} version={movementsVersion} />

      {editing && (
        <ProductForm
          module={module}
          product={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {importing && <ImportCatalog module={module} onClose={() => setImporting(false)} onImported={refresh} />}
      {moving && (
        <StockMovementForm
          module={module}
          product={moving}
          onClose={() => setMoving(null)}
          onSaved={() => {
            setMoving(null);
            refresh();
          }}
        />
      )}
    </>
  );
}

const MOVEMENTS_PAGE_SIZE = 10;

// Todos los movimientos de stock del rubro, paginados en el servidor y filtrables por fecha.
// `version` cambia cuando se registra un movimiento o se edita un producto, para recargar la página actual.
function StockMovements({ module, version }) {
  const [range, setRange] = useState({ desde: '', hasta: '' });
  const [page, setPage] = useState(1);

  const query = new URLSearchParams({
    page: String(page),
    page_size: String(MOVEMENTS_PAGE_SIZE),
    ...(range.desde && { desde: range.desde }),
    ...(range.hasta && { hasta: range.hasta }),
  }).toString();
  const { data, error, loading } = useLoad(() => moduleApi(module, `/products/movements?${query}`), [module, query, version]);

  // Cambiar el rango vuelve a la primera página.
  const changeRange = (next) => {
    setRange((r) => ({ ...r, ...next }));
    setPage(1);
  };
  const items = data?.items ?? [];
  const current = data?.page ?? page;
  const pages = data?.pages ?? 1;
  const first = data && data.total ? (current - 1) * data.page_size + 1 : 0;

  return (
    <Seccion
      title="Movimientos de stock"
      description={
        data
          ? data.total
            ? `${data.total.toLocaleString('es-AR')} movimiento${data.total === 1 ? '' : 's'}${range.desde || range.hasta ? ' en el rango' : ''}`
            : 'Sin movimientos'
          : 'Cargando…'
      }
      action={
        <DateRange
          desde={range.desde}
          hasta={range.hasta}
          onChange={changeRange}
          onReset={range.desde || range.hasta ? () => changeRange({ desde: '', hasta: '' }) : undefined}
        />
      }
    >
      {error && <Aviso tone="error">{error.message}</Aviso>}
      <Table className={cn(loading && 'opacity-60')}>
        <TableHeader>
          <TableRow>
            <TableHead>Fecha</TableHead>
            <TableHead>Producto</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead className="text-right">Cantidad</TableHead>
            <TableHead className="text-right">Stock resultante</TableHead>
            <TableHead>Usuario</TableHead>
            <TableHead>Nota</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((m) => (
            <TableRow key={m.id}>
              <TableCell>{dateTime(m.created_at)}</TableCell>
              <TableCell>{m.product_name}</TableCell>
              <TableCell>{STOCK_MOVEMENT_TYPES[m.type]}</TableCell>
              <TableCell className={cn('text-right tabular-nums', m.qty < 0 ? 'text-destructive' : 'text-ok')}>
                {m.qty > 0 ? '+' : ''}
                {qty(m.qty, m.unit)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{qty(m.stock_after, m.unit)}</TableCell>
              <TableCell>{m.user_name}</TableCell>
              <TableCell className="text-muted-foreground">{m.note}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {data && data.total === 0 && (
        <p className="text-muted-foreground">
          {range.desde || range.hasta ? 'No hay movimientos en ese rango de fechas.' : 'Todavía no hay movimientos.'}
        </p>
      )}

      <Pager page={current} pages={pages} onPage={setPage} label="Páginas de movimientos">
        Página {current} de {pages} · {first}–{first + items.length - 1} de {data?.total.toLocaleString('es-AR')}
      </Pager>
    </Seccion>
  );
}

function ProductForm({ module, product, onClose, onSaved }) {
  const isNew = !product.id;
  const [form, setForm] = useState({ ...product, code: product.code ?? '', category: product.category ?? '' });
  const [error, setError] = useState('');
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const { stock, ...rest } = form;
      await moduleApi(module, isNew ? '/products' : `/products/${product.id}`, {
        method: isNew ? 'POST' : 'PUT',
        body: isNew ? form : rest,
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal title={isNew ? 'Nuevo producto' : `Editar: ${product.name}`} onClose={onClose}>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Campo label="Nombre" className="sm:col-span-2">
          <Input value={form.name} onChange={set('name')} required autoFocus />
        </Campo>
        <Campo label="Código">
          <Input value={form.code} onChange={set('code')} />
        </Campo>
        <Campo label="Categoría">
          <Input value={form.category} onChange={set('category')} />
        </Campo>
        <Campo label="Unidad de venta">
          <NativeSelect value={form.unit} onChange={set('unit')}>
            <NativeSelectOption value="unidad">Por unidad</NativeSelectOption>
            <NativeSelectOption value="kg">Por kilo (kg)</NativeSelectOption>
          </NativeSelect>
        </Campo>
        <Opcion className="items-start sm:col-span-2">
          <Checkbox
            className="mt-0.5"
            checked={Boolean(form.track_stock)}
            onCheckedChange={(v) => setForm({ ...form, track_stock: v === true ? 1 : 0 })}
          />
          Controlar stock (desmarcalo si este producto se vende sin contar existencias, por ejemplo el pollo)
        </Opcion>
        {Boolean(form.track_stock) && (
          <Campo label="Stock mínimo">
            <Input type="number" step="any" min="0" value={form.min_stock} onChange={set('min_stock')} />
          </Campo>
        )}
        <Campo label="Costo">
          <Input type="number" step="0.01" min="0" value={form.cost} onChange={set('cost')} />
        </Campo>
        <Campo label={`Precio de venta${form.unit === 'kg' ? ' (por kg)' : ''}`}>
          <Input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} required />
        </Campo>
        {isNew && Boolean(form.track_stock) && (
          <Campo label="Stock inicial">
            <Input type="number" step="any" min="0" value={form.stock} onChange={set('stock')} />
          </Campo>
        )}
        {error && <Aviso tone="error" className="sm:col-span-2">{error}</Aviso>}
        <FormActions className="sm:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button>Guardar</Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function StockMovementForm({ module, product, onClose, onSaved }) {
  const [form, setForm] = useState({ type: 'ingreso', qty: '', note: '' });
  const [error, setError] = useState('');
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const unitLabel = product.unit === 'kg' ? 'kg' : 'unidades';

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      await moduleApi(module, `/products/${product.id}/stock`, { method: 'POST', body: form });
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal title={`Movimiento de stock: ${product.name}`} onClose={onClose}>
      <p className="text-muted-foreground">Stock actual: {qty(product.stock, product.unit)}</p>
      <form className="grid gap-3" onSubmit={submit}>
        <Campo label="Tipo">
          <NativeSelect value={form.type} onChange={set('type')}>
            <NativeSelectOption value="ingreso">Ingreso de mercadería</NativeSelectOption>
            <NativeSelectOption value="egreso">Egreso (merma, vencimiento, rotura)</NativeSelectOption>
            <NativeSelectOption value="ajuste">Ajuste por recuento (fija el stock)</NativeSelectOption>
          </NativeSelect>
        </Campo>
        <Campo label={form.type === 'ajuste' ? `Stock contado (${unitLabel})` : `Cantidad (${unitLabel})`}>
          <Input
            type="number"
            step={product.unit === 'kg' ? '0.001' : '1'}
            min="0"
            value={form.qty}
            onChange={set('qty')}
            required
            autoFocus
          />
        </Campo>
        <Campo label={form.type === 'ingreso' ? 'Nota (proveedor, remito…)' : 'Motivo'}>
          <Input value={form.note} onChange={set('note')} required={form.type !== 'ingreso'} />
        </Campo>
        {error && <Aviso tone="error">{error}</Aviso>}
        <FormActions>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button>Registrar</Button>
        </FormActions>
      </form>
    </Modal>
  );
}

const IMPORT_ACTIONS = {
  create: { label: 'Nuevo', className: 'bg-green-100 text-ok' },
  update: { label: 'Actualiza', className: '' },
  error: { label: 'Error', className: 'bg-red-100 text-destructive' },
};

// Carga masiva: elegir el CSV, ver la vista previa validada por el servidor y confirmar.
function ImportCatalog({ module, onClose, onImported }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState(null); // filas leídas del CSV
  const [preview, setPreview] = useState(null); // respuesta del servidor (dry_run o importación final)
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const done = preview && !preview.dry_run;

  const send = (dryRun, data = rows) =>
    moduleApi(module, '/products/import', { method: 'POST', body: { rows: data, dry_run: dryRun } });

  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setPreview(null);
    setRows(null);
    setFileName(file.name);
    setBusy(true);
    try {
      const parsed = parseCatalog(await readTextFile(file));
      setRows(parsed.rows);
      setPreview(await send(true, parsed.rows));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    setBusy(true);
    setError('');
    try {
      setPreview(await send(false));
      onImported();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const s = preview?.summary;
  const valid = s ? s.create + s.update : 0;

  return (
    <Modal title="Importar productos desde CSV" onClose={onClose} wide>
      {!done && (
        <>
          <p className="text-muted-foreground">
            Columnas: <strong className="text-foreground">nombre</strong> y{' '}
            <strong className="text-foreground">precio</strong> (obligatorias), codigo, categoria, unidad (unidad o kg),
            costo, stock y stock_minimo. Se aceptan precios como 1.234,50. Si el código ya existe, se actualizan sus
            datos pero no el stock (eso se corrige con un movimiento de ajuste).
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="button" variant="ghost" onClick={() => downloadCatalogTemplate(module)}>
              Descargar plantilla
            </Button>
            <Button variant="outline" asChild>
              <label className="cursor-pointer">
                {fileName ? 'Elegir otro archivo' : 'Elegir archivo CSV'}
                <input type="file" accept=".csv,text/csv" onChange={pickFile} hidden />
              </label>
            </Button>
            {fileName && <span className="text-muted-foreground">{fileName}</span>}
          </div>
        </>
      )}

      {busy && <p className="text-muted-foreground">Procesando…</p>}
      {error && <Aviso tone="error">{error}</Aviso>}

      {s && (
        <Aviso tone={done ? 'ok' : s.error ? 'warn' : 'info'}>
          {done ? 'Listo: ' : `${rows.length} filas leídas: `}
          {s.create} {done ? 'creados' : 'nuevos'}, {s.update} {done ? 'actualizados' : 'a actualizar'}
          {s.error > 0 && `, ${s.error} con error${done ? ' (no se importaron)' : ' (se van a omitir)'}`}.
        </Aviso>
      )}

      {preview && (
        <div className="max-h-[50vh] overflow-auto [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fila</TableHead>
                <TableHead />
                <TableHead>Código</TableHead>
                <TableHead>Producto</TableHead>
                <TableHead>Categoría</TableHead>
                <TableHead className="text-right">Costo</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead>Detalle</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.rows.map((r) => (
                <TableRow key={r.line}>
                  <TableCell className="text-muted-foreground">{r.line}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={IMPORT_ACTIONS[r.action].className}>
                      {IMPORT_ACTIONS[r.action].label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.code}</TableCell>
                  <TableCell>
                    {r.name} {r.unit === 'kg' && <Badge variant="secondary">kg</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.category}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.action !== 'error' && money(r.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.action !== 'error' && money(r.price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.action === 'create' && qty(r.stock, r.unit)}</TableCell>
                  <TableCell className={r.action === 'error' ? 'text-destructive' : 'text-muted-foreground'}>
                    {r.error ?? (r.stockIgnored ? 'El stock del archivo no se aplica' : '')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <FormActions>
        <Button type="button" variant="ghost" onClick={onClose}>
          {done ? 'Cerrar' : 'Cancelar'}
        </Button>
        {preview && !done && (
          <Button onClick={confirmImport} disabled={busy || valid === 0}>
            Importar {valid} producto{valid === 1 ? '' : 's'}
          </Button>
        )}
      </FormActions>
    </Modal>
  );
}
