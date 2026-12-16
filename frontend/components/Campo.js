import { cn } from '@/lib/utils';

// Etiqueta con su control debajo (Input, NativeSelect, Textarea…). El control va adentro del <label>.
export function Campo({ label, hint, className, children }) {
  return (
    <label className={cn('flex flex-col gap-1.5 text-[13px] font-medium', className)}>
      <span>{label}</span>
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

// Checkbox o Switch con su texto al lado.
export function Opcion({ className, children }) {
  return <label className={cn('flex cursor-pointer items-center gap-2 text-sm select-none', className)}>{children}</label>;
}

// Título chico en mayúsculas para separar partes de una tarjeta (el h3 de antes).
export function Subtitulo({ className, children }) {
  return (
    <h3 className={cn('mt-4 mb-2 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase', className)}>
      {children}
    </h3>
  );
}

// Botones de un formulario (Cancelar / Guardar), a la derecha.
export function FormActions({ className, children }) {
  return <div className={cn('flex flex-wrap justify-end gap-2', className)}>{children}</div>;
}

// Grupo de opciones con borde y título (fieldset). `grid` las acomoda en columnas.
export function Grupo({ legend, grid = false, className, children }) {
  return (
    <fieldset
      className={cn(
        'rounded-md border px-3 pt-1 pb-3',
        grid ? 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3.5 gap-y-2' : 'flex flex-wrap gap-x-[18px] gap-y-2',
        className
      )}
    >
      <legend className="px-1 text-[13px] font-medium">{legend}</legend>
      {children}
    </fieldset>
  );
}
