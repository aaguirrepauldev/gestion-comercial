'use client';

import { useState } from 'react';
import { api, setToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/constants';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import { negocioLink } from '@/lib/negocio';
import PasswordInput from '@/components/PasswordInput';
import PageHeader from '@/components/PageHeader';
import Seccion from '@/components/Seccion';
import Aviso from '@/components/Aviso';
import { Campo, FormActions, Grupo, Opcion } from '@/components/Campo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const EMPTY_USER = { username: '', name: '', password: '', role: 'vendedor', modules: [], active: true, puede_cambiar_pago: false };

export default function UsuariosPage() {
  const { user } = useAuth();
  const users = useLoad(() => api('/users'), []);
  const [editing, setEditing] = useState(null);

  if (user.role !== 'admin') return <Aviso tone="error">Requiere rol administrador.</Aviso>;

  return (
    <>
      <PageHeader title="Usuarios">
        <Button onClick={() => setEditing(EMPTY_USER)}>+ Nuevo usuario</Button>
      </PageHeader>

      <LinkNegocio slug={user.negocio.slug} />

      <Seccion>
        {users.error && <Aviso tone="error">{users.error.message}</Aviso>}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Usuario</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Módulos</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(users.data ?? []).map((u) => (
              <TableRow key={u.id} className="cursor-pointer" onClick={() => setEditing(u)}>
                <TableCell>{u.username}</TableCell>
                <TableCell>{u.name}</TableCell>
                <TableCell>{u.role === 'admin' ? 'Administrador' : 'Vendedor'}</TableCell>
                <TableCell>{u.modules.map((m) => `${MODULES[m].icon} ${MODULES[m].name}`).join(' · ')}</TableCell>
                <TableCell>
                  <Badge variant="secondary" className={u.active ? 'bg-green-100 text-ok' : 'bg-red-100 text-destructive'}>
                    {u.active ? 'activo' : 'inactivo'}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Seccion>

      {editing && (
        <UserForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            users.reload();
          }}
        />
      )}
    </>
  );
}

// El link que el admin les pasa a sus empleados: abre el login con el negocio ya elegido.
function LinkNegocio({ slug }) {
  const [copied, setCopied] = useState(false);
  const link = negocioLink(slug);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <Seccion>
      <div className="flex flex-wrap items-center gap-2">
        <span>Link para entrar a tu negocio:</span>
        <code className="rounded bg-muted px-1.5 py-0.5 break-all">{link}</code>
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? 'Copiado ✓' : 'Copiar'}
        </Button>
      </div>
      <p className="-mt-1.5 text-xs text-muted-foreground">
        Pasáselo a tus empleados: entran con su usuario y contraseña, sin tener que escribir el código del negocio.
      </p>
    </Seccion>
  );
}

function UserForm({ initial, onClose, onSaved }) {
  const { user } = useAuth();
  const isNew = !initial.id;
  const [form, setForm] = useState({ ...initial, password: '' });
  const [error, setError] = useState('');

  const toggleModule = (m) =>
    setForm((f) => ({ ...f, modules: f.modules.includes(m) ? f.modules.filter((x) => x !== m) : [...f.modules, m] }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const body = { ...form };
      if (!isNew && !body.password) delete body.password;
      const saved = await api(isNew ? '/users' : `/users/${initial.id}`, { method: isNew ? 'POST' : 'PUT', body });
      // Cambiar la propia contraseña cierra las sesiones anteriores: el servidor manda un token nuevo.
      if (saved.token) setToken(saved.token);
      onSaved();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Modal title={isNew ? 'Nuevo usuario' : `Editar: ${initial.username}`} onClose={onClose}>
      <form className="grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Campo
          label="Usuario"
          hint={isNew && 'No se puede repetir dentro de tu negocio (ej.: venta, juan).'}
        >
          <Input
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            disabled={!isNew}
            required
            autoFocus={isNew}
          />
        </Campo>
        <Campo label="Nombre">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </Campo>
        <Campo label={isNew ? 'Contraseña' : 'Nueva contraseña (opcional)'}>
          <PasswordInput
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required={isNew}
            minLength={8}
          />
        </Campo>
        <Campo label="Rol">
          <NativeSelect value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <NativeSelectOption value="vendedor">Vendedor</NativeSelectOption>
            <NativeSelectOption value="admin">Administrador</NativeSelectOption>
          </NativeSelect>
        </Campo>
        <Grupo legend="Módulos habilitados" className="sm:col-span-2">
          {form.role === 'admin' ? (
            <p className="text-xs text-muted-foreground">Los administradores acceden a todos los módulos.</p>
          ) : (
            user.negocio.modules.map((id) => MODULES[id]).map((m) => (
              <Opcion key={m.id}>
                <Checkbox checked={form.modules.includes(m.id)} onCheckedChange={() => toggleModule(m.id)} />
                {m.icon} {m.name}
              </Opcion>
            ))
          )}
        </Grupo>
        {form.role !== 'admin' && (
          <Grupo legend="Permisos" className="sm:col-span-2">
            <Opcion className="font-medium">
              <Switch
                checked={Boolean(form.puede_cambiar_pago)}
                onCheckedChange={(v) => setForm({ ...form, puede_cambiar_pago: v })}
              />
              Cambiar medio de pago
            </Opcion>
          </Grupo>
        )}
        {!isNew && (
          <Opcion className="sm:col-span-2">
            <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
            Usuario activo
          </Opcion>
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
