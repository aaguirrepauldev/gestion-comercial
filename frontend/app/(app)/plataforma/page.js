'use client';

import { useMemo, useState } from 'react';
import { api, download, setToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ESTADOS_NEGOCIO, MODULES, TRIAL_MAX_MODULES } from '@/lib/constants';
import { dateTime, day, money } from '@/lib/format';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import { negocioLink } from '@/lib/negocio';
import { useDialog } from '@/components/ConfirmDialog';
import PasswordInput from '@/components/PasswordInput';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import Etiqueta from '@/components/Etiqueta';
import { Stat, Stats } from '@/components/Stats';
import { Campo, FormActions, Grupo, Opcion } from '@/components/Campo';
import { SEG_ON } from '@/components/CambiarMedioPago';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

const FILTERS = {
  todos: { label: 'Todos', test: () => true },
  prueba: { label: 'En prueba', test: (n) => n.estado === 'prueba' },
  activo: { label: 'Activos', test: (n) => n.estado === 'activo' },
  por_vencer: {
    label: 'Vencen en 7 días',
    test: (n) => ['prueba', 'activo'].includes(n.estado) && n.dias_restantes !== null && n.dias_restantes <= 7,
  },
  vencidos: { label: 'Vencidos', test: (n) => ['gracia', 'vencido'].includes(n.estado) },
  suspendido: { label: 'Suspendidos', test: (n) => n.estado === 'suspendido' },
};

// En prueba, elegir un rubro reemplaza al anterior (se permite uno solo); si no, se suman o se quitan.
function toggleRubro(modules, m, enPrueba) {
  if (modules.includes(m)) return modules.filter((x) => x !== m);
  return enPrueba ? [...modules, m].slice(-TRIAL_MAX_MODULES) : [...modules, m];
}

const EMPTY_NEGOCIO = { nombre: '', modules: [], contacto: '', admin: { name: '', username: '', password: '' } };

// Panel del dueño de la plataforma: todos los negocios, su suscripción y los pagos por transferencia.
export default function PlataformaPage() {
  const { user } = useAuth();
  const negocios = useLoad(() => api('/plataforma/negocios'), []);
  const [filter, setFilter] = useState('todos');
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [backup, setBackup] = useState({ busy: false, error: '' });

  const list = useMemo(() => (negocios.data ?? []).filter(FILTERS[filter].test), [negocios.data, filter]);
  const count = (key) => (negocios.data ?? []).filter(FILTERS[key].test).length;

  async function downloadBackup() {
    setBackup({ busy: true, error: '' });
    try {
      await download('/backup');
      setBackup({ busy: false, error: '' });
    } catch (err) {
      setBackup({ busy: false, error: err.message });
    }
  }

  if (!user.superadmin) return <Aviso tone="error">Solo para el administrador de la plataforma.</Aviso>;

  return (
    <>
      <PageHeader title="Negocios">
        <Button variant="ghost" onClick={() => setChangingPassword(true)}>
          Cambiar mi contraseña
        </Button>
        <Button variant="outline" onClick={downloadBackup} disabled={backup.busy}>
          {backup.busy ? 'Preparando copia…' : 'Descargar copia de la base'}
        </Button>
        <Button onClick={() => setCreating(true)}>+ Nuevo negocio</Button>
      </PageHeader>
      {backup.error && <Aviso tone="error" className="mb-4">{backup.error}</Aviso>}

      <Stats>
        <Stat label="Negocios" value={negocios.data?.length ?? '—'} />
        <Stat label="Activos (pagos)" value={<span className="text-ok">{count('activo')}</span>} />
        <Stat label="En prueba" value={count('prueba')} />
        <Stat label="Vencidos" value={<span className="text-destructive">{count('vencidos')}</span>}>
          <span className="text-xs text-muted-foreground">{count('por_vencer')} vencen en 7 días</span>
        </Stat>
      </Stats>

      <Seccion>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={1.5}
          aria-label="Filtrar negocios"
          className="flex-wrap"
          value={filter}
          onValueChange={(v) => v && setFilter(v)}
        >
          {Object.entries(FILTERS).map(([key, f]) => (
            <ToggleGroupItem key={key} value={key} className={cn('px-3', SEG_ON)}>
              {f.label} ({count(key)})
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {negocios.error && <Aviso tone="error">{negocios.error.message}</Aviso>}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Negocio</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Vence</TableHead>
              <TableHead>Último pago</TableHead>
              <TableHead>Última venta</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((n) => (
              <TableRow key={n.id} className="cursor-pointer" onClick={() => setSelected(n.id)}>
                <TableCell>
                  <strong>{n.nombre}</strong>{' '}
                  <span className="text-muted-foreground">{n.modules.map((m) => MODULES[m]?.icon).join(' ')}</span>
                  <div className="text-xs text-muted-foreground">/{n.slug}</div>
                </TableCell>
                <TableCell>{n.admin_username ?? '—'}</TableCell>
                <TableCell>{n.contacto ?? '—'}</TableCell>
                <TableCell>
                  <EstadoBadge estado={n.estado} />
                </TableCell>
                <TableCell>
                  {n.vence_el ? day(n.vence_el) : 'Sin vencimiento'}
                  {n.dias_restantes !== null && (
                    <div
                      className={cn(
                        'text-xs',
                        n.dias_restantes < 0 ? 'text-destructive' : n.dias_restantes <= 7 ? 'text-warn' : 'text-muted-foreground'
                      )}
                    >
                      {n.dias_restantes < 0 ? `hace ${-n.dias_restantes} días` : `en ${n.dias_restantes} días`}
                    </div>
                  )}
                </TableCell>
                <TableCell>{n.ultimo_pago ? `${day(n.ultimo_pago.fecha)} · ${money(n.ultimo_pago.monto)}` : '—'}</TableCell>
                <TableCell>{n.ultima_venta ? dateTime(n.ultima_venta) : '—'}</TableCell>
              </TableRow>
            ))}
            {list.length === 0 && !negocios.loading && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="text-muted-foreground">
                  No hay negocios en este filtro.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Seccion>

      {selected && (
        <NegocioDetail
          id={selected}
          onClose={() => setSelected(null)}
          onChanged={() => negocios.reload()}
        />
      )}
      {creating && (
        <NuevoNegocio
          onClose={() => setCreating(false)}
          onSaved={(n) => {
            setCreating(false);
            negocios.reload();
            setSelected(n.id);
          }}
        />
      )}
      {changingPassword && <CambiarPassword onClose={() => setChangingPassword(false)} />}
    </>
  );
}

function EstadoBadge({ estado }) {
  const e = ESTADOS_NEGOCIO[estado] ?? { label: estado, badge: '' };
  return <Etiqueta tono={e.badge}>{e.label}</Etiqueta>;
}

function NegocioDetail({ id, onClose, onChanged }) {
  const detail = useLoad(() => api(`/plataforma/negocios/${id}`), [id]);
  const [tab, setTab] = useState('pago');
  const [suspendError, setSuspendError] = useState('');
  const dialog = useDialog();
  const n = detail.data;

  const changed = () => {
    detail.reload();
    onChanged();
  };

  // Suspender: nadie del negocio puede entrar (los datos quedan). Reactivar lo vuelve a activo,
  // o a prueba si todavía no pagó nunca.
  async function toggleSuspend() {
    const suspended = n.estado === 'suspendido';
    if (
      !suspended &&
      !(await dialog.confirm({
        title: `¿Suspender "${n.nombre}"?`,
        message: 'Nadie del negocio va a poder entrar hasta que lo reactives. Los datos se conservan.',
        confirmLabel: 'Suspender',
        danger: true,
      }))
    )
      return;
    setSuspendError('');
    try {
      const estado = suspended ? (n.pagos.length > 0 ? 'activo' : 'prueba') : 'suspendido';
      await api(`/plataforma/negocios/${n.id}`, { method: 'PUT', body: { estado } });
      changed();
    } catch (err) {
      setSuspendError(err.message);
    }
  }

  return (
    <Modal title={n ? n.nombre : 'Negocio'} onClose={onClose} wide>
      {detail.error && <Aviso tone="error">{detail.error.message}</Aviso>}
      {!n ? (
        <p className="text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <DatoNegocio label="Estado">
              <EstadoBadge estado={n.estado} />
            </DatoNegocio>
            <DatoNegocio label="Vence">{n.vence_el ? day(n.vence_el) : 'Sin vencimiento'}</DatoNegocio>
            <DatoNegocio label="Usuarios / productos">
              {n.usuarios} / {n.productos}
            </DatoNegocio>
            <DatoNegocio label="Alta">{day(n.created_at)}</DatoNegocio>
          </dl>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/50 px-3 py-2">
            <span className="text-xs text-muted-foreground">
              {n.estado === 'suspendido'
                ? 'Cuenta suspendida: nadie del negocio puede entrar.'
                : 'Suspender corta el acceso a todo el negocio sin borrar sus datos.'}
            </span>
            <Button size="sm" variant={n.estado === 'suspendido' ? 'default' : 'destructive'} onClick={toggleSuspend}>
              {n.estado === 'suspendido' ? 'Reactivar cuenta' : 'Suspender cuenta'}
            </Button>
          </div>
          {suspendError && <Aviso tone="error">{suspendError}</Aviso>}

          <Tabs value={tab} onValueChange={setTab} className="mt-2 gap-4">
            <TabsList className="h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="pago">Registrar pago</TabsTrigger>
              <TabsTrigger value="editar">Editar</TabsTrigger>
              <TabsTrigger value="usuarios">Usuarios</TabsTrigger>
              <TabsTrigger value="pagos">Pagos ({n.pagos.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="pago">
              <RegistrarPago negocio={n} onSaved={changed} />
            </TabsContent>
            <TabsContent value="editar">
              <EditarNegocio negocio={n} onSaved={changed} />
            </TabsContent>
            <TabsContent value="usuarios">
              <UsuariosNegocio negocio={n} />
            </TabsContent>
            <TabsContent value="pagos">
              <PagosTable pagos={n.pagos} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </Modal>
  );
}

function DatoNegocio({ label, children }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold">{children}</dd>
    </div>
  );
}

function RegistrarPago({ negocio, onSaved }) {
  const [form, setForm] = useState({ monto: '', meses: '1', hasta: '', fecha: '', referencia: '' });
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg({ error: '', ok: '' });
    try {
      const body = { monto: form.monto, referencia: form.referencia };
      if (form.hasta) body.hasta = form.hasta;
      else body.meses = Number(form.meses);
      if (form.fecha) body.fecha = form.fecha;
      const saved = await api(`/plataforma/negocios/${negocio.id}/pagos`, { method: 'POST', body });
      setForm({ monto: '', meses: '1', hasta: '', fecha: '', referencia: '' });
      setMsg({ error: '', ok: `Pago registrado. Ahora vence el ${day(saved.vence_el)}.` });
      onSaved();
    } catch (err) {
      setMsg({ error: err.message, ok: '' });
    }
    setBusy(false);
  }

  return (
    <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
      <Campo label="Monto recibido">
        <Input type="number" min="0" step="0.01" value={form.monto} onChange={set('monto')} required autoFocus />
      </Campo>
      <Campo label="Fecha del pago" hint="Vacío = hoy">
        <Input type="date" value={form.fecha} onChange={set('fecha')} />
      </Campo>
      <Campo
        label="Extender"
        hint={`Desde el ${negocio.vence_el && negocio.dias_restantes >= 0 ? day(negocio.vence_el) : 'día de hoy'}`}
      >
        <NativeSelect value={form.meses} onChange={set('meses')} disabled={Boolean(form.hasta)}>
          {[1, 2, 3, 6, 12].map((m) => (
            <NativeSelectOption key={m} value={m}>
              {m} {m === 1 ? 'mes' : 'meses'}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Campo>
      <Campo label="…o hasta una fecha exacta">
        <Input type="date" value={form.hasta} onChange={set('hasta')} />
      </Campo>
      <Campo label="Referencia" className="sm:col-span-2">
        <Input value={form.referencia} onChange={set('referencia')} placeholder="Banco, n° de operación, quién transfirió…" />
      </Campo>
      {msg.error && <Aviso tone="error" className="sm:col-span-2">{msg.error}</Aviso>}
      {msg.ok && <Aviso tone="ok" className="sm:col-span-2">{msg.ok}</Aviso>}
      <FormActions className="sm:col-span-2">
        <Button disabled={busy}>{busy ? 'Guardando…' : 'Registrar pago'}</Button>
      </FormActions>
    </form>
  );
}

function EditarNegocio({ negocio, onSaved }) {
  const [form, setForm] = useState({
    nombre: negocio.nombre,
    slug: negocio.slug,
    estado: negocio.estado_guardado,
    vence_el: negocio.vence_el ?? '',
    modules: negocio.modules,
    contacto: negocio.contacto ?? '',
    notas: negocio.notas ?? '',
    presupuestos: negocio.presupuestos,
  });
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const enPrueba = form.estado === 'prueba';
  const toggleModule = (m) => setForm((f) => ({ ...f, modules: toggleRubro(f.modules, m, f.estado === 'prueba') }));

  async function submit(e) {
    e.preventDefault();
    setMsg({ error: '', ok: '' });
    try {
      await api(`/plataforma/negocios/${negocio.id}`, { method: 'PUT', body: { ...form, vence_el: form.vence_el || null } });
      setMsg({ error: '', ok: 'Cambios guardados.' });
      onSaved();
    } catch (err) {
      setMsg({ error: err.message, ok: '' });
    }
  }

  return (
    <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
      <Campo label="Nombre">
        <Input value={form.nombre} onChange={set('nombre')} required />
      </Campo>
      <Campo label="Contacto">
        <Input value={form.contacto} onChange={set('contacto')} />
      </Campo>
      <Campo
        label="Código (dirección para entrar)"
        className="sm:col-span-2"
        hint={
          form.slug === negocio.slug
            ? `Entran desde ${negocioLink(negocio.slug)}`
            : `Al guardar, el link pasa a ser ${negocioLink(form.slug)} y el anterior deja de funcionar: avisale al negocio.`
        }
      >
        <Input
          value={form.slug}
          onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
          required
          autoCapitalize="none"
        />
      </Campo>
      <Campo label="Estado">
        <NativeSelect value={form.estado} onChange={set('estado')}>
          <NativeSelectOption value="prueba">Prueba</NativeSelectOption>
          <NativeSelectOption value="activo">Activo</NativeSelectOption>
          <NativeSelectOption value="suspendido">Suspendido (no puede entrar)</NativeSelectOption>
        </NativeSelect>
      </Campo>
      <Campo label="Vence el" hint="Vacío = sin vencimiento">
        <Input type="date" value={form.vence_el} onChange={set('vence_el')} />
      </Campo>
      <Rubros
        modules={form.modules}
        onToggle={toggleModule}
        nota={enPrueba && 'En prueba se permite un solo rubro. Pasalo a Activo para habilitar varios.'}
      />
      <Grupo legend="Funciones" className="flex-col sm:col-span-2">
        <Opcion className="font-medium">
          <Switch checked={Boolean(form.presupuestos)} onCheckedChange={(v) => setForm({ ...form, presupuestos: v })} />
          Presupuestos
        </Opcion>
        <p className="text-xs text-muted-foreground">Suma la sección Presupuestos en todos los rubros del negocio.</p>
      </Grupo>
      <Campo label="Notas internas" className="sm:col-span-2">
        <Textarea rows={3} value={form.notas} onChange={set('notas')} />
      </Campo>
      {msg.error && <Aviso tone="error" className="sm:col-span-2">{msg.error}</Aviso>}
      {msg.ok && <Aviso tone="ok" className="sm:col-span-2">{msg.ok}</Aviso>}
      <FormActions className="sm:col-span-2">
        <Button>Guardar</Button>
      </FormActions>
    </form>
  );
}

// Checkboxes de rubros del negocio, con una aclaración opcional debajo.
function Rubros({ modules, onToggle, nota }) {
  return (
    <Grupo legend="Rubros" grid className="sm:col-span-2">
      {Object.values(MODULES).map((m) => (
        <Opcion key={m.id}>
          <Checkbox checked={modules.includes(m.id)} onCheckedChange={() => onToggle(m.id)} />
          {m.icon} {m.name}
        </Opcion>
      ))}
      {nota && <p className="col-span-full mt-1 text-xs text-muted-foreground">{nota}</p>}
    </Grupo>
  );
}

function PagosTable({ pagos }) {
  if (pagos.length === 0) return <p className="text-muted-foreground">Todavía no hay pagos registrados.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Fecha</TableHead>
          <TableHead>Medio</TableHead>
          <TableHead>Referencia</TableHead>
          <TableHead>Período</TableHead>
          <TableHead>Registró</TableHead>
          <TableHead className="text-right">Monto</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pagos.map((p) => (
          <TableRow key={p.id}>
            <TableCell>{day(p.fecha)}</TableCell>
            <TableCell className="capitalize">{p.metodo}</TableCell>
            <TableCell>{p.referencia ?? '—'}</TableCell>
            <TableCell>
              {p.desde ? day(p.desde) : '—'} → {day(p.hasta)}
            </TableCell>
            <TableCell>{p.registrado_por_name ?? '—'}</TableCell>
            <TableCell className="text-right tabular-nums">{money(p.monto)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// Usuarios del negocio y blanqueo de contraseña para quien se la olvidó.
function UsuariosNegocio({ negocio }) {
  const usuarios = useLoad(() => api(`/plataforma/negocios/${negocio.id}/usuarios`), [negocio.id]);
  const [temporal, setTemporal] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const dialog = useDialog();

  async function blanquear(u) {
    const ok = await dialog.confirm({
      title: `¿Blanquear la contraseña de "${u.username}"?`,
      message: 'Se genera una contraseña temporal y se cierran sus sesiones abiertas. Al entrar va a tener que elegir una nueva.',
      confirmLabel: 'Blanquear clave',
      danger: true,
    });
    if (!ok) return;
    setError('');
    setCopied(false);
    try {
      setTemporal(await api(`/plataforma/negocios/${negocio.id}/usuarios/${u.id}/blanquear`, { method: 'POST' }));
      usuarios.reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(temporal.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {temporal && (
        <Aviso tone="ok">
          Contraseña temporal de <strong>{temporal.username}</strong>:{' '}
          <code className="rounded bg-white/70 px-1.5 py-0.5 text-base">{temporal.password}</code>{' '}
          <Button size="sm" variant="outline" onClick={copy}>
            {copied ? 'Copiada' : 'Copiar'}
          </Button>
          <div className="mt-1 text-xs">
            Pasásela al usuario: es la única vez que se muestra. Al entrar con ella va a tener que elegir una nueva.
          </div>
        </Aviso>
      )}
      {(error || usuarios.error) && <Aviso tone="error">{error || usuarios.error.message}</Aviso>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Usuario</TableHead>
            <TableHead>Nombre</TableHead>
            <TableHead>Rol</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Alta</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {(usuarios.data ?? []).map((u) => (
            <TableRow key={u.id}>
              <TableCell>
                <code className="rounded bg-muted px-1.5 py-0.5">{u.username}</code>
              </TableCell>
              <TableCell>{u.name}</TableCell>
              <TableCell className="capitalize">{u.role}</TableCell>
              <TableCell>
                <span className="flex flex-wrap gap-1">
                  <Etiqueta tono={u.active ? 'ok' : 'danger'}>{u.active ? 'Activo' : 'Desactivado'}</Etiqueta>
                  {u.debe_cambiar_clave && <Etiqueta tono="warn">Clave temporal</Etiqueta>}
                </span>
              </TableCell>
              <TableCell>{day(u.created_at)}</TableCell>
              <TableCell className="text-right">
                <Button size="sm" variant="outline" onClick={() => blanquear(u)}>
                  Blanquear clave
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {usuarios.data?.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={6} className="text-muted-foreground">
                Este negocio no tiene usuarios.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

function NuevoNegocio({ onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY_NEGOCIO);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const setAdmin = (key) => (e) => setForm({ ...form, admin: { ...form.admin, [key]: e.target.value } });
  const toggleModule = (m) => setForm((f) => ({ ...f, modules: toggleRubro(f.modules, m, true) }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      onSaved(await api('/plataforma/negocios', { method: 'POST', body: form }));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal title="Nuevo negocio" onClose={onClose}>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Campo label="Nombre del negocio" className="sm:col-span-2">
          <Input value={form.nombre} onChange={set('nombre')} required autoFocus />
        </Campo>
        <Rubros
          modules={form.modules}
          onToggle={toggleModule}
          nota="Arranca en prueba con un solo rubro. Al pasarlo a Activo se pueden sumar más."
        />
        <Campo label="Contacto" className="sm:col-span-2">
          <Input value={form.contacto} onChange={set('contacto')} placeholder="Teléfono o email" />
        </Campo>
        <Campo label="Nombre del administrador">
          <Input value={form.admin.name} onChange={setAdmin('name')} required />
        </Campo>
        <Campo label="Usuario">
          <Input value={form.admin.username} onChange={setAdmin('username')} required />
        </Campo>
        <Campo label="Contraseña inicial" className="sm:col-span-2">
          <PasswordInput value={form.admin.password} onChange={setAdmin('password')} required minLength={8} />
        </Campo>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Arranca en prueba gratis. Después registrás el pago desde el detalle.
        </p>
        {error && <Aviso tone="error" className="sm:col-span-2">{error}</Aviso>}
        <FormActions className="sm:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button>Crear</Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function CambiarPassword({ onClose }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    try {
      const { token } = await api('/plataforma/password', { method: 'PUT', body: { password } });
      setToken(token);
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal title="Cambiar mi contraseña" onClose={onClose}>
      <form className="grid gap-3" onSubmit={submit}>
        <Campo label="Nueva contraseña">
          <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoFocus />
        </Campo>
        {error && <Aviso tone="error">{error}</Aviso>}
        <FormActions>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button>Guardar</Button>
        </FormActions>
      </form>
    </Modal>
  );
}
