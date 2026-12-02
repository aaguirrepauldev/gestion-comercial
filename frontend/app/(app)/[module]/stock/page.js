'use client';

import { useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { moduleApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { STOCK_MOVEMENT_TYPES } from '@/lib/constants';
import { downloadCatalogTemplate, parseCatalog, readTextFile } from '@/lib/csv';
import { dateTime, money, qty } from '@/lib/format';
import { beep, findByCode, useScanFocus } from '@/lib/barcode';
import CameraScanner from '@/components/CameraScanner';
import { useDebounced } from '@/lib/useDebounced';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import { useDialog } from '@/components/ConfirmDialog';

const EMPTY_PRODUCT = { code: '', barcode: '', name: '', category: '', unit: 'unidad', cost: '', price: '', stock: '', min_stock: '', track_stock: 1 };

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
  const [camera, setCamera] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const searchRef = useRef(null);
  useScanFocus(searchRef, !editing && !moving && !importing && !camera);

  const debouncedSearch = useDebounced(search.trim());

  const query = new URLSearchParams({
    ...(debouncedSearch && { q: debouncedSearch }),
    ...(onlyLow && { low: '1' }),
    ...(showInactive && { all: '1' }),
  }).toString();
  const products = useLoad(() => moduleApi(module, `/products?${query}`), [module, query]);
  const movements = useLoad(() => moduleApi(module, '/products/movements?limit=30'), [module]);

  const refresh = () => {
    products.reload();
    movements.reload();
  };

  // Escanear en Stock: si el producto existe se abre su movimiento (p. ej. para cargar un ingreso de
  // mercadería) o su ficha; si no existe, un administrador puede darlo de alta con ese código.
  async function openByCode(text) {
    const code = text.trim();
    if (!code) return false;
    setScanMsg(null);
    let found;
    try {
      found = findByCode(await moduleApi(module, `/products?all=1&q=${encodeURIComponent(code)}`), code);
    } catch (err) {
      setScanMsg({ ok: false, text: err.message });
      return false;
    }
    beep(Boolean(found));
    if (found) {
      setSearch('');
      if (found.active && found.track_stock) setMoving(found);
      else if (isAdmin) setEditing(found);
      else setScanMsg({ ok: true, text: `${found.name}: no controla stock.` });
      return true;
    }
    if (
      isAdmin &&
      (await dialog.confirm({
        title: 'Producto no encontrado',
        message: `No hay ningún producto con el código ${code}. ¿Querés crearlo?`,
        confirmLabel: 'Crear producto',
      }))
    ) {
      setSearch('');
      setEditing({ ...EMPTY_PRODUCT, barcode: code });
      return true;
    }
    setScanMsg({ ok: false, text: `No hay ningún producto con el código ${code}.` });
    return false;
  }

  async function onSearchKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const input = e.currentTarget;
    if (!(await openByCode(search))) input.select();
  }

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
          <div className="scan-row">
            <input
              ref={searchRef}
              className="search"
              placeholder="Escaneá o buscá un producto…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setScanMsg(null);
              }}
              onKeyDown={onSearchKeyDown}
            />
            <button className="btn outline" onClick={() => setCamera(true)} title="Leer el código con la cámara">
              📷 Cámara
            </button>
          </div>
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

        {scanMsg && <div className={`alert ${scanMsg.ok ? 'ok' : 'error'} small`}>{scanMsg.text}</div>}
        {products.error && <div className="alert error">{products.error.message}</div>}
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
              <th />
            </tr>
          </thead>
          <tbody>
            {(products.data ?? []).map((p) => (
              <tr key={p.id} className={p.active ? '' : 'struck'}>
                <td className="muted">
                  {p.code}
                  {p.barcode && <div className="small">{p.barcode}</div>}
                </td>
                <td>
                  {p.name} {p.unit === 'kg' && <span className="badge">kg</span>}
                </td>
                <td className="muted">{p.category}</td>
                {isAdmin && <td className="num">{money(p.cost)}</td>}
                <td className="num">{money(p.price)}</td>
                {p.track_stock ? (
                  <>
                    <td className={`num ${p.stock <= p.min_stock ? 'danger strong' : ''}`}>{qty(p.stock, p.unit)}</td>
                    <td className="num muted">{qty(p.min_stock, p.unit)}</td>
                  </>
                ) : (
                  <td className="num muted" colSpan={2}>
                    No controla stock
                  </td>
                )}
                <td className="actions">
                  {p.active && p.track_stock ? (
                    <button className="btn outline small" onClick={() => setMoving(p)}>
                      Movimiento
                    </button>
                  ) : null}
                  {isAdmin && (
                    <>
                      <button className="btn ghost small" onClick={() => setEditing(p)}>
                        Editar
                      </button>
                      <button className="btn ghost small" onClick={() => toggleActive(p)}>
                        {p.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {products.data?.length === 0 && <p className="muted">No hay productos.</p>}
      </section>

      <section className="card">
        <h2>Últimos movimientos</h2>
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
            {(movements.data ?? []).map((m) => (
              <tr key={m.id}>
                <td>{dateTime(m.created_at)}</td>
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
      </section>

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
      {camera && (
        <CameraScanner
          title="Buscar producto por código"
          onDetected={(code) => {
            setCamera(false);
            openByCode(code);
          }}
          onClose={() => setCamera(false)}
        />
      )}
      {importing && <ImportCatalog module={module} onClose={() => setImporting(false)} onImported={refresh} />}
      {moving && (
        <StockMovementForm
          module={module}
          product={moving}
          isAdmin={isAdmin}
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

function ProductForm({ module, product, onClose, onSaved }) {
  const isNew = !product.id;
  const [form, setForm] = useState({
    ...product,
    code: product.code ?? '',
    barcode: product.barcode ?? '',
    category: product.category ?? '',
  });
  const [camera, setCamera] = useState(false);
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
          Código de barras
          <span className="barcode-input">
            <input
              value={form.barcode}
              onChange={set('barcode')}
              placeholder="Escaneá el producto"
              inputMode="numeric"
              // El lector termina con Enter: no tiene que guardar el formulario a medio completar.
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
            <button type="button" className="btn outline" onClick={() => setCamera(true)} title="Leer con la cámara">
              📷
            </button>
          </span>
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
      {camera && (
        <CameraScanner
          title="Leer código de barras"
          onDetected={(code) => {
            setForm((f) => ({ ...f, barcode: code }));
            setCamera(false);
          }}
          onClose={() => setCamera(false)}
        />
      )}
    </Modal>
  );
}

function StockMovementForm({ module, product, isAdmin, onClose, onSaved }) {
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
            {isAdmin && <option value="ajuste">Ajuste por recuento (fija el stock)</option>}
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
            Columnas: <strong>nombre</strong> y <strong>precio</strong> (obligatorias), codigo, codigo_barras, categoria, unidad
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
                  <td className="muted">
                    {r.code}
                    {r.barcode && <div className="small">{r.barcode}</div>}
                  </td>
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
