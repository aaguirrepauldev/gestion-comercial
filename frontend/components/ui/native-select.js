import { ChevronDownIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
// Select nativo del navegador con el estilo de Input. Se usa en los formularios: anda con required, con
// value="" y con el teclado del celular, sin portales.
function NativeSelect({ className, size = 'default', ...props }) {
  return (
    <div data-slot="native-select-wrapper" className="group/native-select relative w-full has-[select:disabled]:opacity-50">
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(
          'h-9 w-full min-w-0 appearance-none rounded-md border border-input bg-transparent py-1 pr-8 pl-3 text-base shadow-xs transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:cursor-not-allowed data-[size=sm]:h-8 md:text-sm dark:bg-input/30',
          'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
          'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
          className,
        )}
        {...props}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground opacity-50 select-none"
        aria-hidden="true"
      />
    </div>
  );
}
function NativeSelectOption(props) {
  return <option data-slot="native-select-option" {...props} />;
}
export { NativeSelect, NativeSelectOption };
