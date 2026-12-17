'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import Sidebar from '@/components/Sidebar';
import SubscriptionBanner from '@/components/SubscriptionBanner';
import CambiarClaveObligatoria from '@/components/CambiarClaveObligatoria';
import { CargandoPantalla } from '@/components/TarjetaCentrada';

export default function AppLayout({ children }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // El superadmin no tiene negocio propio: solo usa el panel de plataforma.
  const wrongPlace = user?.superadmin && !pathname.startsWith('/plataforma');

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
    else if (wrongPlace) router.replace('/plataforma');
  }, [user, loading, wrongPlace, router]);

  if (!user || wrongPlace) return <CargandoPantalla />;
  // Entró con una contraseña temporal: hasta elegir una nueva no ve nada más.
  if (user.debe_cambiar_clave) return <CambiarClaveObligatoria />;

  return (
    // minmax(0, …): una tabla ancha hace scroll dentro de su tarjeta en vez de ensanchar toda la página.
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] md:grid-cols-[230px_minmax(0,1fr)]">
      <Sidebar />
      <main className="w-full max-w-[1400px] p-4 md:px-7 md:py-6">
        <SubscriptionBanner />
        {children}
      </main>
    </div>
  );
}
