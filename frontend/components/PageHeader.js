// Título de la pantalla, con las acciones (botones) a la derecha.
export default function PageHeader({ title, children }) {
  return (
    <header className="mb-[18px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[22px] font-bold">{title}</h1>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}
