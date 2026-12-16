'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { LAST_MODULE_KEY } from '@/lib/constants';

// Los clientes ahora son de cada rubro: la dirección vieja lleva a los del último rubro usado.
export default function ClientesRedirect() {
  const { user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    const last = localStorage.getItem(LAST_MODULE_KEY);
    const module = user.modules.includes(last) ? last : user.modules[0];
    router.replace(module ? `/${module}/clientes` : '/');
  }, [user, router]);
  return <p className="text-muted-foreground">Cargando…</p>;
}
