'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { MODULES } from '@/lib/constants';
import Aviso from '@/components/Aviso';

export default function ModuleGate({ children }) {
  const { module } = useParams();
  const { user } = useAuth();
  const accent = MODULES[module]?.accent;

  // El color del rubro va también en el <body>: los diálogos y menús de shadcn se abren ahí (en un portal),
  // fuera de esta pantalla.
  useEffect(() => {
    if (!accent) return;
    document.body.style.setProperty('--accent', accent);
    return () => document.body.style.removeProperty('--accent');
  }, [accent]);

  if (!MODULES[module]) return <Aviso tone="error">Módulo inexistente.</Aviso>;
  if (!user.modules.includes(module)) return <Aviso tone="error">No tenés acceso a este módulo.</Aviso>;

  // key={module} reinicia el estado de las páginas al cambiar de negocio
  return (
    <div key={module} style={{ '--accent': accent }}>
      {children}
    </div>
  );
}
