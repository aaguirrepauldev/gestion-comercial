'use client';

import { useState } from 'react';
import { api, setToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/constants';
import { useLoad } from '@/lib/useLoad';
import Modal from '@/components/Modal';
import { negocioLink } from '@/lib/negocio';
import PasswordInput from '@/components/PasswordInput';
import { copyText } from '@/lib/clipboard';

const EMPTY_USER = { username: '', name: '', password: '', role: 'vendedor', modules: [], active: true, puede_cambiar_pago: false };

export default function UsuariosPage() {
  const { user } = useAuth();
  const users = useLoad(() => api('/users'), []);
  const [editing, setEditing] = useState(null);

  if (user.role !== 'admin') return <div className="alert error">Requiere rol administrador.</div>;

  return (
    <>
      <header className="page-header">
        <h1>Usuarios</h1>
        <div className="form-actions">
          <button className="btn primary" onClick={() => setEditing(EMPTY_USER)}>
            + Nuevo usuario
          </button>
        </div>
      </header>

      <LinkNegocio slug={user.negocio.slug} />

      <section className="card">
        {users.error && <div className="alert error">{users.error.message}</div>}
        <table className="hover">
          <thead>
            <tr>
              <th>Usuario</th>
              <th>Nombre</th>
              <th>Rol</th>
              <th>Módulos</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {(users.data ?? []).map((u) => (
              <tr key={u.id} onClick={() => setEditing(u)}>
                <td>{u.username}</td>
                <td>{u.name}</td>
                <td>{u.role === 'admin' ? 'Administrador' : 'Vendedor'}</td>
                <td>{u.modules.map((m) => `${MODULES[m].icon} ${MODULES[m].name}`).join(' · ')}</td>
                <td>
                  <span className={`badge ${u.active ? 'ok' : 'danger'}`}>{u.active ? 'activo' : 'inactivo'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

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
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <section className="card">
      <div className="link-box">
        <span>Link para entrar a tu negocio:</span>
        <code>{link}</code>
        <button type="button" className="btn small outline" onClick={copy}>
          {copied ? 'Copiado ✓' : 'Copiar'}
        </button>
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        Pasáselo a tus empleados: entran con su usuario y contraseña, sin tener que escribir el código del negocio.
      </p>
    </section>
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
      <form className="form-grid" onSubmit={submit}>
        <label>
          Usuario
          <input
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            disabled={!isNew}
            required
            autoFocus={isNew}
          />
          {isNew && <span className="small muted">No se puede repetir dentro de tu negocio (ej.: venta, juan).</span>}
        </label>
        <label>
          Nombre
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        </label>
        <label>
          {isNew ? 'Contraseña' : 'Nueva contraseña (opcional)'}
          <PasswordInput
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required={isNew}
            minLength={8}
          />
        </label>
        <label>
          Rol
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="vendedor">Vendedor</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
        <fieldset className="span-2">
          <legend>Módulos habilitados</legend>
          {form.role === 'admin' ? (
            <p className="muted small">Los administradores acceden a todos los módulos.</p>
          ) : (
            user.negocio.modules.map((id) => MODULES[id]).map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={form.modules.includes(m.id)} onChange={() => toggleModule(m.id)} />{' '}
                {m.icon} {m.name}
              </label>
            ))
          )}
        </fieldset>
        {form.role !== 'admin' && (
          <fieldset className="span-2">
            <legend>Permisos</legend>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(form.puede_cambiar_pago)}
                onChange={(e) => setForm({ ...form, puede_cambiar_pago: e.target.checked })}
              />
              <span className="switch-track" aria-hidden="true" />
              Cambiar medio de pago
            </label>
          </fieldset>
        )}
        {!isNew && (
          <label className="check span-2">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{' '}
            Usuario activo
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
