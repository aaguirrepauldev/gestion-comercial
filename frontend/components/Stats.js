import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

// Fila de indicadores (4 en la compu, 2 en el celular).
export function Stats({ className, children }) {
  return (
    <section className={cn('mb-[18px] grid grid-cols-2 gap-3 md:gap-[18px] min-[1101px]:grid-cols-4', className)}>
      {children}
    </section>
  );
}

// Un indicador: el nombre arriba y el número grande. `children` va debajo (aclaración o badge).
export function Stat({ label, value, className, children }) {
  return (
    <Card className={cn('gap-1 p-[18px]', className)}>
      <span className="text-muted-foreground">{label}</span>
      <strong className="text-[19px] [overflow-wrap:anywhere] md:text-2xl">{value}</strong>
      {children}
    </Card>
  );
}
