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
import s from './registro.module.css';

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

  if (!info) return <div className={s.loading}>Cargando…</div>;

  const dias = info.dias_prueba;
  const slugTomado = form.slug && direccion?.slug === form.slug && !direccion.disponible;

  return (
    <div className={s.page}>
      {/* Tipografías de la landing */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Figtree:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
        precedence="default"
      />

      <header className={s.top}>
        <div className={s.wrap}>
          <Link href="/" className={s.logo}>
            <span className={s.logoChip}>
              <span />
            </span>
            Mostrador
          </Link>
          <Link href="/login" className={s.topLink}>
            Ya tengo cuenta
          </Link>
        </div>
      </header>

      <main className={s.main}>
        <div className={s.wrap}>
          <div className={s.intro}>
            <span className={s.eyebrow}>Sistema de ventas para comercios de barrio</span>
            <h1>
              Probalo {dias ? `${dias} días` : ''} <span className={s.mark}>gratis</span> en tu local.
            </h1>
            <p className={s.lead}>Creás tu cuenta en un minuto y empezás a vender hoy mismo.</p>
            <ul className={s.checks}>
              <li>
                <span>Sin tarjeta: después de la prueba se abona por transferencia.</span>
              </li>
              <li>
                <span>Ventas por unidad o por kilo, stock y cierre de caja.</span>
              </li>
              <li>
                <span>Tus empleados entran con su propio usuario desde el link de tu negocio.</span>
              </li>
            </ul>
            <div className={s.ticketStage} aria-hidden="true">
              <div className={s.ticket}>
                <div className={`${s.c} ${s.biz}`}>{(form.negocio.trim() || 'Tu negocio').toUpperCase()}</div>
                <hr />
                <div className={`${s.row} ${s.sub}`}>
                  <span>Venta N° 000001</span>
                </div>
                <hr />
                <div className={s.row}>
                  <span>Primera venta</span>
                  <span>$ 0</span>
                </div>
                <hr />
                <div className={`${s.row} ${s.total}`}>
                  <span>TOTAL</span>
                  <span>¡Empezá!</span>
                </div>
                <div className={s.legal}>
                  NO VÁLIDO COMO FACTURA
                  <br />
                  ¡Gracias por su compra!
                </div>
              </div>
            </div>
          </div>

          <form className={s.card} onSubmit={submit}>
            <h2>Creá tu cuenta</h2>
            {info.habilitado ? (
              <>
                <p className={s.sub}>{dias} días de prueba gratis, sin tarjeta.</p>

                <div className={s.step}>
                  <b>1</b> Tu negocio
                </div>
                <div className={s.fields}>
                  <label className={s.field}>
                    Nombre del negocio
                    <input autoFocus value={form.negocio} onChange={setNombre} required maxLength={80} />
                  </label>
                  <label className={s.field}>
                    Dirección para entrar
                    <input
                      value={form.slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      required
                      minLength={2}
                      maxLength={40}
                      autoCapitalize="none"
                      autoCorrect="off"
                    />
                    {slugTomado ? (
                      <span className={s.bad}>
                        {direccion.error}{' '}
                        {direccion.sugerencia && (
                          <button type="button" className={s.link} onClick={() => setSlug(direccion.sugerencia)}>
                            Usar {direccion.sugerencia}
                          </button>
                        )}
                      </span>
                    ) : (
                      <span className={s.hint}>
                        Vos y tus empleados entran desde <strong>{negocioLink(form.slug || 'tu-negocio')}</strong>
                      </span>
                    )}
                  </label>
                  <fieldset className={s.rubros}>
                    <legend>¿Qué tipo de negocio tenés?</legend>
                    <div className={s.chips}>
                      {Object.values(MODULES).map((m) => (
                        <label key={m.id} className={s.chip}>
                          <input
                            type="radio"
                            name="rubro"
                            checked={form.modules.includes(m.id)}
                            onChange={() => pickModule(m.id)}
                          />
                          <span>
                            {m.icon} {m.name}
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className={s.note}>
                      En la prueba gratis usás un rubro. Con el plan pago podés sumar más (por ejemplo, librería y kiosco).
                    </p>
                  </fieldset>
                </div>

                <div className={s.step}>
                  <b>2</b> Tu usuario
                </div>
                <div className={s.fields}>
                  <div className={s.two}>
                    <label className={s.field}>
                      Tu nombre
                      <input value={form.name} onChange={set('name')} required />
                    </label>
                    <label className={s.field}>
                      Teléfono o email
                      <input value={form.contacto} onChange={set('contacto')} placeholder="Para avisarte antes del vencimiento" />
                    </label>
                  </div>
                  <div className={s.two}>
                    <label className={s.field}>
                      Usuario para entrar
                      <input
                        value={form.username}
                        onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s+/g, '') })}
                        required
                        minLength={3}
                        autoCapitalize="none"
                      />
                    </label>
                    <label className={s.field}>
                      Contraseña
                      <PasswordInput value={form.password} onChange={set('password')} required minLength={8} />
                    </label>
                  </div>
                </div>

                {error && <div className={s.error}>{error}</div>}
                <button className={s.submit} disabled={busy}>
                  {busy ? 'Creando…' : 'Empezar la prueba gratis'}
                </button>
              </>
            ) : (
              <div className={s.closed}>Por ahora las cuentas nuevas se dan de alta a pedido. Escribinos y te la creamos.</div>
            )}
            <p className={s.foot}>
              ¿Ya tenés cuenta? <Link href="/login">Ingresá</Link>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
