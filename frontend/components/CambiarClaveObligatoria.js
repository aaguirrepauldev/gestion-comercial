'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import PasswordInput from '@/components/PasswordInput';
import TarjetaCentrada from '@/components/TarjetaCentrada';
import Aviso from '@/components/Aviso';
import { Campo } from '@/components/Campo';
import { Button } from '@/components/ui/button';

// Pantalla que aparece al entrar con una contraseña blanqueada por el administrador de la plataforma.
export default function CambiarClaveObligatoria() {
  const { user, changePassword, logout } = useAuth();
  const [form, setForm] = useState({ actual: '', nueva: '', repetir: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (form.nueva !== form.repetir) return setError('Las contraseñas nuevas no coinciden');
    setBusy(true);
    setError('');
    try {
      await changePassword(form.actual, form.nueva);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <TarjetaCentrada
      title="Elegí una contraseña nueva"
      subtitle={`Hola ${user.name}, entraste con una contraseña temporal. Para seguir, elegí una nueva que solo sepas vos.`}
      onSubmit={submit}
    >
      <Campo label="Contraseña temporal">
        <PasswordInput value={form.actual} onChange={set('actual')} required autoFocus />
      </Campo>
      <Campo label="Contraseña nueva">
        <PasswordInput value={form.nueva} onChange={set('nueva')} required minLength={8} />
      </Campo>
      <Campo label="Repetir contraseña nueva">
        <PasswordInput value={form.repetir} onChange={set('repetir')} required minLength={8} />
      </Campo>
      {error && <Aviso tone="error">{error}</Aviso>}
      <Button className="w-full" disabled={busy}>
        {busy ? 'Guardando…' : 'Guardar y entrar'}
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={logout}>
        Salir
      </Button>
    </TarjetaCentrada>
  );
}
