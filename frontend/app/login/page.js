'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { homePath, useAuth } from '@/lib/auth';
import { getSavedNegocio, saveNegocio } from '@/lib/negocio';
import PasswordInput from '@/components/PasswordInput';
import TarjetaCentrada, { CargandoPantalla } from '@/components/TarjetaCentrada';
import Aviso from '@/components/Aviso';
import { Campo } from '@/components/Campo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

// Los usuarios son únicos dentro de cada negocio, así que para entrar hace falta saber de qué negocio.
// Llega por el link del negocio (tuapp.com/libreria-centro → /login/?negocio=libreria-centro), queda
// recordado en el navegador, o se escribe acá. El superadmin de la plataforma entra sin código.
export default function LoginPage() {
  const { user, login } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ negocio: '', username: '', password: '' });
  // Negocio ya elegido (por el link o recordado): se muestra su nombre en lugar del campo.
  const [negocio, setNegocio] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [signup, setSignup] = useState(null);

  useEffect(() => {
    if (user) router.replace(homePath(user));
  }, [user, router]);

  // Muestra "Crear cuenta" solo si el registro público está habilitado en el servidor.
  useEffect(() => {
    api('/auth/registro').then((r) => setSignup(r?.habilitado ? r : null)).catch(() => {});
  }, []);

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get('negocio');
    const slug = (fromLink ?? getSavedNegocio()).trim().toLowerCase();
    if (!slug) return setReady(true);
    api(`/auth/negocio/${encodeURIComponent(slug)}`)
      .then((n) => {
        setNegocio(n);
        setForm((f) => ({ ...f, negocio: n.slug }));
      })
      .catch(() => {
        // El código recordado ya no existe (por ejemplo, lo cambiaron): se pide de nuevo.
        if (fromLink) setError(`No encontramos el negocio "${slug}". Revisá el link o escribí el código.`);
        else saveNegocio('');
      })
      .finally(() => setReady(true));
  }, []);

  function changeNegocio() {
    setNegocio(null);
    setForm((f) => ({ ...f, negocio: '' }));
    saveNegocio('');
    window.history.replaceState(null, '', '/login/');
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.negocio.trim().toLowerCase(), form.username, form.password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (!ready) return <CargandoPantalla />;

  const codigo = (t) => <code className="rounded bg-muted px-1 py-px">{t}</code>;

  return (
    <TarjetaCentrada
      title={negocio ? negocio.nombre : 'Gestión Comercial'}
      subtitle={
        negocio ? (
          <span className="text-xs">
            Ingresá con tu usuario ·{' '}
            <Button type="button" variant="link" className="h-auto p-0 text-xs underline underline-offset-2" onClick={changeNegocio}>
              Otro negocio
            </Button>
          </span>
        ) : (
          'Stock, ventas y caja para tu negocio'
        )
      }
      onSubmit={submit}
    >
      {!negocio && (
        <Campo label="Código del negocio" hint="Es lo que va después de la barra en el link de tu negocio.">
          <Input
            autoFocus
            value={form.negocio}
            onChange={(e) => setForm({ ...form, negocio: e.target.value.toLowerCase().replace(/\s+/g, '-') })}
            placeholder="por ejemplo libreria-centro"
            autoCapitalize="none"
            autoCorrect="off"
          />
        </Campo>
      )}
      <Campo label="Usuario">
        <Input
          autoFocus={Boolean(negocio)}
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          autoCapitalize="none"
          required
        />
      </Campo>
      <Campo label="Contraseña">
        <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
      </Campo>
      {error && <Aviso tone="error">{error}</Aviso>}
      <Button className="w-full" disabled={busy}>
        {busy ? 'Ingresando…' : 'Ingresar'}
      </Button>
      {signup && (
        <p className="text-center text-xs">
          ¿Todavía no tenés cuenta?{' '}
          <Link href="/registro" className="text-primary hover:underline">
            Probalo gratis {signup.dias_prueba} días
          </Link>
        </p>
      )}
      {process.env.NODE_ENV !== 'production' && (
        <p className="text-center text-[11px] leading-[1.8] text-muted-foreground">
          Demo (código {codigo('demo')}): {codigo('admin / admin123')} · {codigo('libreria / libreria123')} ·{' '}
          {codigo('avicola / avicola123')} · sin código: {codigo('superadmin / superadmin123')}
        </p>
      )}
    </TarjetaCentrada>
  );
}
