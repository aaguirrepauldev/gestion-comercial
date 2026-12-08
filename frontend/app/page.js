'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { homePath, useAuth } from '@/lib/auth';

export default function Home() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  // Un usuario sin ningún rubro habilitado (por ejemplo, porque al negocio le cambiaron los rubros) no
  // tiene a dónde ir: homePath lo manda acá mismo y quedaría en "Cargando…" para siempre.
  const sinRubros = user && !user.superadmin && user.modules.length === 0;

  useEffect(() => {
    if (loading || sinRubros) return;
    router.replace(user ? homePath(user) : '/login');
  }, [user, loading, sinRubros, router]);

  if (sinRubros) {
    return (
      <div className="center-screen">
        <div className="card login-card">
          <h1>Sin rubros habilitados</h1>
          <p className="muted">
            Tu usuario no tiene ningún rubro habilitado en {user.negocio?.nombre ?? 'este negocio'}. Pedile al
            administrador que te habilite uno desde Usuarios, o escribinos si sos el administrador.
          </p>
          <button
            type="button"
            className="btn primary block"
            onClick={() => {
              logout();
              router.replace('/login');
            }}
          >
            Salir
          </button>
        </div>
      </div>
    );
  }

  return <div className="center-screen muted">Cargando…</div>;
}
