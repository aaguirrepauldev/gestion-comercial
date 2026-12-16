'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { homePath, useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/constants';
import { negocioLink, slugify } from '@/lib/negocio';
import { useDebounced } from '@/lib/useDebounced';
import PasswordInput from '@/components/PasswordInput';
import TarjetaCentrada, { CargandoPantalla } from '@/components/TarjetaCentrada';
import Aviso from '@/components/Aviso';
import { Campo, Opcion } from '@/components/Campo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

// Alta de un negocio nuevo con prueba gratis. Crea el negocio y su usuario administrador.
export default function RegistroPage() {
  const { user, register } = useAuth();
  const router = useRouter();
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState({ negocio: '', slug: '', modules: [], contacto: '', name: '', username: '', password: '' });
  // Mientras no la toque, la dirección sigue al nombre del negocio.
  const [slugTouched, setSlugTouched] = useState(false);
  const [direccion, setDireccion] = useState(null);
  const slug = useDebounced(form.slug, 400);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.replace(homePath(user));
  }, [user, router]);

  useEffect(() => {
    api('/auth/registro').then(setInfo).catch(() => setInfo({ habilitado: false }));
  }, []);

  // Avisa si la dirección elegida ya la usa otro negocio y propone una variante (libreria-centro-2).
  useEffect(() => {
    if (!slug) return setDireccion(null);
    let cancel = false;
    api(`/auth/registro/direccion?slug=${encodeURIComponent(slug)}`)
      .then((r) => !cancel && setDireccion(r))
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [slug]);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const setNombre = (e) =>
    setForm({ ...form, negocio: e.target.value, ...(!slugTouched && { slug: slugify(e.target.value) }) });
  const setSlug = (value) => {
    setSlugTouched(true);
    setForm((f) => ({ ...f, slug: value }));
  };
  // En la prueba gratis se elige un solo rubro; con el plan pago se pueden sumar más.
  const pickModule = (m) => setForm((f) => ({ ...f, modules: [m] }));

  async function submit(e) {
    e.preventDefault();
    if (form.modules.length === 0) return setError('Elegí el rubro de tu negocio.');
    setBusy(true);
    setError('');
    try {
      await register(form);
    } catch (err) {
      setError(err.message);
      if (err.sugerencia) setDireccion({ slug: form.slug, disponible: false, error: err.message, sugerencia: err.sugerencia });
      setBusy(false);
    }
  }

  if (!info) return <CargandoPantalla />;

  return (
    <TarjetaCentrada
      wide
      title="Creá tu cuenta"
      subtitle={
        info.habilitado && `${info.dias_prueba} días de prueba gratis, sin tarjeta. Después se abona por transferencia.`
      }
      onSubmit={submit}
    >
      {info.habilitado ? (
        <>
          <Campo label="Nombre del negocio">
            <Input autoFocus value={form.negocio} onChange={setNombre} required maxLength={80} />
          </Campo>
          <Campo
            label="Dirección para entrar"
            hint={
              form.slug && direccion?.slug === form.slug && !direccion.disponible ? (
                <span className="text-destructive">
                  {direccion.error}{' '}
                  {direccion.sugerencia && (
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-xs underline"
                      onClick={() => setSlug(direccion.sugerencia)}
                    >
                      Usar {direccion.sugerencia}
                    </Button>
                  )}
                </span>
              ) : (
                <>
                  Vos y tus empleados entran desde{' '}
                  <strong className="text-foreground">{negocioLink(form.slug || 'tu-negocio')}</strong>
                </>
              )
            }
          >
            <Input
              value={form.slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              required
              minLength={2}
              maxLength={40}
              autoCapitalize="none"
              autoCorrect="off"
            />
          </Campo>
          <fieldset className="rounded-md border px-3 pt-1 pb-3">
            <legend className="px-1 text-[13px] font-medium">¿Qué tipo de negocio tenés?</legend>
            <RadioGroup
              name="rubro"
              aria-label="Rubro"
              className="grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3.5 gap-y-2"
              value={form.modules[0] ?? ''}
              onValueChange={pickModule}
            >
              {Object.values(MODULES).map((m) => (
                <Opcion key={m.id}>
                  <RadioGroupItem value={m.id} />
                  {m.icon} {m.name}
                </Opcion>
              ))}
            </RadioGroup>
            <p className="mt-2 text-xs text-muted-foreground">
              En la prueba gratis usás un rubro. Con el plan pago podés sumar más (por ejemplo, librería y kiosco).
            </p>
          </fieldset>
          <Campo label="Tu nombre">
            <Input value={form.name} onChange={set('name')} required />
          </Campo>
          <Campo label="Teléfono o email de contacto">
            <Input value={form.contacto} onChange={set('contacto')} placeholder="Para avisarte antes del vencimiento" />
          </Campo>
          <Campo label="Usuario para entrar">
            <Input
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s+/g, '') })}
              required
              minLength={3}
              autoCapitalize="none"
            />
          </Campo>
          <Campo label="Contraseña">
            <PasswordInput value={form.password} onChange={set('password')} required minLength={8} />
          </Campo>
          {error && <Aviso tone="error">{error}</Aviso>}
          <Button className="w-full" disabled={busy}>
            {busy ? 'Creando…' : 'Empezar la prueba gratis'}
          </Button>
        </>
      ) : (
        <Aviso>Por ahora las cuentas nuevas se dan de alta a pedido. Escribinos y te la creamos.</Aviso>
      )}
      <p className="text-center text-xs">
        ¿Ya tenés cuenta?{' '}
        <Link href="/login" className="text-primary hover:underline">
          Ingresá
        </Link>
      </p>
    </TarjetaCentrada>
  );
}
