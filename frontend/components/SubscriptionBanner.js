'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { day } from '@/lib/format';
import Aviso from '@/components/Aviso';
import { cn } from '@/lib/utils';

// Aviso arriba de todas las pantallas cuando la prueba o la suscripción están por vencer o vencidas.
export default function SubscriptionBanner() {
  const { user } = useAuth();
  const n = user.negocio;
  if (!n || n.dias_restantes === null) return null;

  const link = user.role === 'admin' && (
    <Link href="/suscripcion" className="font-semibold whitespace-nowrap text-current underline underline-offset-4">
      Ver cómo pagar
    </Link>
  );
  const contactAdmin = user.role !== 'admin' && <span className="text-xs">Avisale al administrador del negocio.</span>;

  if (n.estado === 'vencido') {
    return (
      <Banner tone="error">
        <span>
          La suscripción venció el {day(n.vence_el)}. Podés consultar tus datos, pero no cargar ventas ni cambios hasta
          renovarla.
        </span>
        {link || contactAdmin}
      </Banner>
    );
  }
  if (n.estado === 'gracia') {
    return (
      <Banner tone="warn">
        <span>
          La suscripción venció el {day(n.vence_el)}. Después del {day(n.limite_gracia)} el sistema queda en solo lectura.
        </span>
        {link || contactAdmin}
      </Banner>
    );
  }
  if (n.estado === 'prueba' || n.dias_restantes <= 7) {
    const dias = n.dias_restantes === 0 ? 'hoy' : n.dias_restantes === 1 ? 'mañana' : `en ${n.dias_restantes} días`;
    const que = n.estado === 'prueba' ? 'La prueba gratis' : 'La suscripción';
    // Durante la prueba solo se lo mostramos al admin, para no molestar a los vendedores.
    if (n.estado === 'prueba' && user.role !== 'admin' && n.dias_restantes > 3) return null;
    return (
      <Banner tone="yellow">
        <span>
          <strong>{que} vence {dias}</strong> ({day(n.vence_el)}).
        </span>
        {link}
      </Banner>
    );
  }
  return null;
}

// Una fila: el texto a la izquierda y el link (o el aviso para el vendedor) a la derecha.
function Banner({ tone, children }) {
  return (
    <Aviso
      tone={tone === 'yellow' ? 'info' : tone}
      // Prueba gratis o vencimiento cercano: amarillo bien visible.
      className={cn('mb-4 [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:justify-between [&>div]:gap-3', tone === 'yellow' && 'border-amber-200 bg-yellow-100 px-4 text-yellow-800')}
    >
      {children}
    </Aviso>
  );
}
