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
      <header className="page-header">
        <h1>Stock</h1>
        {isAdmin && (
          <div className="header-actions">
            <button className="btn outline" onClick={() => setImporting(true)}>
              Importar CSV
            </button>
            <button className="btn primary" onClick={() => setEditing(EMPTY_PRODUCT)}>
              + Nuevo producto
            </button>
          </div>
        )}
      </header>

      <section className="card">
        <div className="toolbar">
          <input
            className="search"
            placeholder="Buscar por nombre, código o categoría…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="check">
            <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Solo stock bajo
          </label>
          {isAdmin && (
            <label className="check">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />{' '}
              Ver inactivos
            </label>
          )}
        </div>

        {products.error && <div className="alert error">{products.error.message}</div>}
        <div className="table-x">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Producto</th>
                <th>Categoría</th>
                {isAdmin && <th className="num">Costo</th>}
                <th className="num">Precio</th>
                <th className="num">Stock</th>
                <th className="num">Mínimo</th>
                {isAdmin && <th className="actions">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {(products.data ?? []).map((p) => (
                <tr key={p.id} className={p.active ? '' : 'struck'}>
                  <td className="muted nowrap">{p.code}</td>
                  <td>
                    {p.name} {p.unit === 'kg' && <span className="badge">kg</span>}
                  </td>
                  <td className="muted">{p.category}</td>
                  {isAdmin && <td className="num">{money(p.cost)}</td>}
                  <td className="num">{money(p.price)}</td>
                  {p.track_stock ? (
                    <>
                      <td className={`num ${p.stock <= p.min_stock ? 'danger strong' : ''}`}>
                        {p.stock < 0 && <span className="badge danger" title="Se vendió más de lo que había cargado">Negativo</span>}{' '}
                        {qty(p.stock, p.unit)}
                      </td>
                      <td className="num muted">{qty(p.min_stock, p.unit)}</td>
                    </>
                  ) : (
                    <td className="num muted" colSpan={2}>
                      No controla stock
                    </td>
                  )}
                  {isAdmin && (
                    <td className="actions">
                      {/* Tres lugares fijos: si el producto no admite movimientos queda el hueco y las filas no se corren. */}
                      <div className="stock-actions">
                        {p.active && p.track_stock ? (
                          <button className="btn outline small" onClick={() => setMoving(p)}>
                            Movimiento
                          </button>
                        ) : (
                          <span className="stock-actions-empty" aria-hidden="true" />
                        )}
                        <button className="btn outline small" onClick={() => setEditing(p)}>
                          Editar
                        </button>
                        <button
                          className={`btn outline small ${p.active ? 'danger-text' : 'ok-text'}`}
                          onClick={() => toggleActive(p)}
                        >
                          {p.active ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {products.data?.length === 0 && <p className="muted">No hay productos.</p>}
      </section>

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
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Movimientos de stock</h2>
          <p className="muted small">
            {data
              ? data.total
                ? `${data.total.toLocaleString('es-AR')} movimiento${data.total === 1 ? '' : 's'}${range.desde || range.hasta ? ' en el rango' : ''}`
                : 'Sin movimientos'
              : 'Cargando…'}
          </p>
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
            <input type="date" value={range.desde} max={range.hasta || undefined} onChange={(e) => changeRange({ desde: e.target.value })} />
          </label>
          <span className="date-range-sep" aria-hidden="true">→</span>
          <label>
            <span>Hasta</span>
            <input type="date" value={range.hasta} min={range.desde || undefined} onChange={(e) => changeRange({ hasta: e.target.value })} />
          </label>
          {(range.desde || range.hasta) && (
            <button className="date-range-reset" onClick={() => changeRange({ desde: '', hasta: '' })} title="Ver todos">
              ✕<span className="sr-only">Quitar filtro de fechas</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert error">{error.message}</div>}
      <div className="table-x" style={loading ? { opacity: 0.6 } : undefined}>
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Producto</th>
              <th>Tipo</th>
              <th className="num">Cantidad</th>
              <th className="num">Stock resultante</th>
              <th>Usuario</th>
              <th>Nota</th>
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={m.id}>
                <td className="nowrap">{dateTime(m.created_at)}</td>
                <td>{m.product_name}</td>
                <td>{STOCK_MOVEMENT_TYPES[m.type]}</td>
                <td className={`num ${m.qty < 0 ? 'danger' : 'ok'}`}>
                  {m.qty > 0 ? '+' : ''}
                  {qty(m.qty, m.unit)}
                </td>
                <td className="num">{qty(m.stock_after, m.unit)}</td>
                <td>{m.user_name}</td>
                <td className="muted">{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && data.total === 0 && (
        <p className="muted">{range.desde || range.hasta ? 'No hay movimientos en ese rango de fechas.' : 'Todavía no hay movimientos.'}</p>
      )}

      {pages > 1 && (
        <nav className="pager" aria-label="Páginas de movimientos">
          <button className="btn outline small" disabled={current === 1} onClick={() => setPage(1)} title="Primera página">
            «
          </button>
          <button className="btn outline small" disabled={current === 1} onClick={() => setPage(current - 1)}>
            ‹ Anterior
          </button>
          <span className="small muted">
            Página {current} de {pages} · {first}–{first + items.length - 1} de {data.total.toLocaleString('es-AR')}
          </span>
          <button className="btn outline small" disabled={current === pages} onClick={() => setPage(current + 1)}>
            Siguiente ›
          </button>
          <button className="btn outline small" disabled={current === pages} onClick={() => setPage(pages)} title="Última página">
            »
          </button>
        </nav>
      )}
    </section>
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
      <form className="form-grid" onSubmit={submit}>
        <label className="span-2">
          Nombre
          <input value={form.name} onChange={set('name')} required autoFocus />
        </label>
        <label>
          Código
          <input value={form.code} onChange={set('code')} />
        </label>
        <label>
          Categoría
          <input value={form.category} onChange={set('category')} />
        </label>
        <label>
          Unidad de venta
          <select value={form.unit} onChange={set('unit')}>
            <option value="unidad">Por unidad</option>
            <option value="kg">Por kilo (kg)</option>
          </select>
        </label>
        <label className="span-2 check">
          <input
            type="checkbox"
            checked={Boolean(form.track_stock)}
            onChange={(e) => setForm({ ...form, track_stock: e.target.checked ? 1 : 0 })}
          />{' '}
          Controlar stock (desmarcalo si este producto se vende sin contar existencias, por ejemplo el pollo)
        </label>
        {Boolean(form.track_stock) && (
          <label>
            Stock mínimo
            <input type="number" step="any" min="0" value={form.min_stock} onChange={set('min_stock')} />
          </label>
        )}
        <label>
          Costo
          <input type="number" step="0.01" min="0" value={form.cost} onChange={set('cost')} />
        </label>
        <label>
          Precio de venta {form.unit === 'kg' && '(por kg)'}
          <input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} required />
        </label>
        {isNew && Boolean(form.track_stock) && (
          <label>
            Stock inicial
            <input type="number" step="any" min="0" value={form.stock} onChange={set('stock')} />
          </label>
        )}
        {error && <div className="alert error span-2">{error}</div>}
        <div className="span-2 form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary">Guardar</button>
        </div>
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
      <p className="muted">Stock actual: {qty(product.stock, product.unit)}</p>
      <form className="form-grid" onSubmit={submit}>
        <label className="span-2">
          Tipo
          <select value={form.type} onChange={set('type')}>
            <option value="ingreso">Ingreso de mercadería</option>
            <option value="egreso">Egreso (merma, vencimiento, rotura)</option>
            <option value="ajuste">Ajuste por recuento (fija el stock)</option>
          </select>
        </label>
        <label className="span-2">
          {form.type === 'ajuste' ? `Stock contado (${unitLabel})` : `Cantidad (${unitLabel})`}
          <input
            type="number"
            step={product.unit === 'kg' ? '0.001' : '1'}
            min="0"
            value={form.qty}
            onChange={set('qty')}
            required
            autoFocus
          />
        </label>
        <label className="span-2">
          {form.type === 'ingreso' ? 'Nota (proveedor, remito…)' : 'Motivo'}
          <input value={form.note} onChange={set('note')} required={form.type !== 'ingreso'} />
        </label>
        {error && <div className="alert error span-2">{error}</div>}
        <div className="span-2 form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary">Registrar</button>
        </div>
      </form>
    </Modal>
  );
}

const IMPORT_ACTIONS = {
  create: { label: 'Nuevo', className: 'badge ok' },
  update: { label: 'Actualiza', className: 'badge' },
  error: { label: 'Error', className: 'badge danger' },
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
          <p className="muted">
            Columnas: <strong>nombre</strong> y <strong>precio</strong> (obligatorias), codigo, categoria, unidad
            (unidad o kg), costo, stock y stock_minimo. Se aceptan precios como 1.234,50. Si el código ya existe, se
            actualizan sus datos pero no el stock (eso se corrige con un movimiento de ajuste).
          </p>
          <div className="toolbar">
            <button type="button" className="btn ghost" onClick={() => downloadCatalogTemplate(module)}>
              Descargar plantilla
            </button>
            <label className="btn outline">
              {fileName ? 'Elegir otro archivo' : 'Elegir archivo CSV'}
              <input type="file" accept=".csv,text/csv" onChange={pickFile} hidden />
            </label>
            {fileName && <span className="muted">{fileName}</span>}
          </div>
        </>
      )}

      {busy && <p className="muted">Procesando…</p>}
      {error && <div className="alert error">{error}</div>}

      {s && (
        <div className={`alert ${done ? 'ok' : s.error ? 'warn' : ''}`}>
          {done ? 'Listo: ' : `${rows.length} filas leídas: `}
          {s.create} {done ? 'creados' : 'nuevos'}, {s.update} {done ? 'actualizados' : 'a actualizar'}
          {s.error > 0 && `, ${s.error} con error${done ? ' (no se importaron)' : ' (se van a omitir)'}`}.
        </div>
      )}

      {preview && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fila</th>
                <th />
                <th>Código</th>
                <th>Producto</th>
                <th>Categoría</th>
                <th className="num">Costo</th>
                <th className="num">Precio</th>
                <th className="num">Stock</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.line}>
                  <td className="muted">{r.line}</td>
                  <td>
                    <span className={IMPORT_ACTIONS[r.action].className}>{IMPORT_ACTIONS[r.action].label}</span>
                  </td>
                  <td className="muted">{r.code}</td>
                  <td>
                    {r.name} {r.unit === 'kg' && <span className="badge">kg</span>}
                  </td>
                  <td className="muted">{r.category}</td>
                  <td className="num">{r.action !== 'error' && money(r.cost)}</td>
                  <td className="num">{r.action !== 'error' && money(r.price)}</td>
                  <td className="num">{r.action === 'create' && qty(r.stock, r.unit)}</td>
                  <td className={r.action === 'error' ? 'danger' : 'muted'}>
                    {r.error ?? (r.stockIgnored ? 'El stock del archivo no se aplica' : '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="form-actions">
        <button type="button" className="btn ghost" onClick={onClose}>
          {done ? 'Cerrar' : 'Cancelar'}
        </button>
        {preview && !done && (
          <button className="btn primary" onClick={confirmImport} disabled={busy || valid === 0}>
            Importar {valid} producto{valid === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </Modal>
  );
}
