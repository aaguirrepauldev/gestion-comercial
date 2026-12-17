'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { LAST_MODULE_KEY, MODULES } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NAV = [
  { path: '', label: 'Inicio', icon: '🏠' },
  { path: '/ventas', label: 'Ventas', icon: '🛒' },
  // Solo si el negocio tiene habilitados los presupuestos (lo decide el superadmin).
  { path: '/presupuestos', label: 'Presupuestos', icon: '📄', presupuestos: true },
  { path: '/stock', label: 'Stock', icon: '📦' },
  { path: '/caja', label: 'Caja', icon: '💵' },
  { path: '/clientes', label: 'Clientes', icon: '🧑' },
];

export default function Sidebar() {
  const { user, logout } = useAuth();
  const params = useParams();
  const pathname = usePathname();
  // En las pantallas del negocio (Usuarios, Cuentas, Mi suscripción) no hay rubro en la URL:
  // seguimos marcando el último rubro en el que se estuvo, que es adonde llevan Inicio, Ventas, Stock, Caja y Clientes.
  const [lastModule, setLastModule] = useState(null);
  useEffect(() => {
    if (params.module) localStorage.setItem(LAST_MODULE_KEY, params.module);
    else setLastModule(localStorage.getItem(LAST_MODULE_KEY));
  }, [params.module]);
  const current =
    params.module ?? (user.modules.includes(lastModule) ? lastModule : user.modules[0]);
  const section = params.module ? pathname.slice(`/${current}`.length) : '';
  const link = (href, icon, label) => {
    const active = pathname === href || pathname === `${href}/`;
    return (
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex gap-2.5 rounded-lg px-2.5 py-2 text-[#b8bcc5] hover:bg-[#22252c] hover:text-white',
          active && 'bg-[#2a2e37] text-white'
        )}
      >
        <span aria-hidden="true">{icon}</span> {label}
      </Link>
    );
  };

  return (
    // En el celular la barra va arriba, sin quedar fija.
    <aside className="flex flex-col bg-[#16181d] px-3 py-[18px] text-[#d7dae0] md:sticky md:top-0 md:h-screen">
      <div className="px-2 pb-4 text-base font-bold text-white">
        Gestión Comercial
        <span className="mt-0.5 block text-xs font-medium text-[#9aa0aa]">
          {user.superadmin ? 'Plataforma' : user.negocio?.nombre}
        </span>
      </div>

      {user.superadmin ? (
        <nav className="grid gap-0.5">{link('/plataforma', '🏢', 'Negocios')}</nav>
      ) : (
        <>
          {user.modules.length > 1 && (
            <div className="mb-[18px] grid gap-1.5">
              {user.modules.map((m) => (
                <Link
                  key={m}
                  href={`/${m}${section}`}
                  className={cn(
                    'rounded-lg border border-[#2c3038] px-2.5 py-2 font-semibold text-[#d7dae0]',
                    m === current && 'border-(--accent) bg-(--accent) text-white'
                  )}
                  style={{ '--accent': MODULES[m].accent }}
                >
                  {MODULES[m].icon} {MODULES[m].name}
                </Link>
              ))}
            </div>
          )}

          <nav className="grid gap-0.5">
            {NAV.filter((item) => !item.presupuestos || user.negocio?.presupuestos).map((item) => (
              <Fragment key={item.path}>{link(`/${current}${item.path}`, item.icon, item.label)}</Fragment>
            ))}
            {user.role === 'admin' && link('/usuarios', '👥', 'Usuarios')}
            {user.role === 'admin' && link('/cuentas', '🏦', 'Cuentas')}
            {user.role === 'admin' && link('/suscripcion', '💳', 'Mi suscripción')}
          </nav>
        </>
      )}

      <div className="mt-auto flex items-center justify-between border-t border-[#2c3038] px-2 pt-3.5 max-md:mt-4">
        <div>
          <strong>{user.name}</strong>
          <div className="text-xs text-[#9aa0aa]">
            {user.superadmin ? 'Superadmin' : user.role === 'admin' ? 'Administrador' : 'Vendedor'}
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="text-[#d7dae0] hover:bg-[#22252c] hover:text-white"
          onClick={logout}
        >
          Salir
        </Button>
      </div>
    </aside>
  );
}
