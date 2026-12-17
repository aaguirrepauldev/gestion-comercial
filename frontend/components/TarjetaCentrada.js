import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

// Pantalla con una sola tarjeta al centro (login, registro, cambio de contraseña obligatorio…).
// Con `onSubmit` la tarjeta es un <form>.
export default function TarjetaCentrada({ title, subtitle, wide = false, onSubmit, className, children }) {
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <Card className={cn('w-full p-6', wide ? 'max-w-[520px]' : 'max-w-[360px]', className)}>
        <Cuerpo onSubmit={onSubmit} className="flex flex-col gap-3.5">
          <div className="mb-1 flex flex-col gap-1.5 text-center">
            {title && <h1 className="text-[22px] font-bold">{title}</h1>}
            {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
          </div>
          {children}
        </Cuerpo>
      </Card>
    </div>
  );
}

function Cuerpo({ onSubmit, ...props }) {
  return onSubmit ? <form onSubmit={onSubmit} {...props} /> : <div {...props} />;
}

// "Cargando…" al centro de la pantalla.
export function CargandoPantalla() {
  return <div className="grid min-h-screen place-items-center text-muted-foreground">Cargando…</div>;
}
