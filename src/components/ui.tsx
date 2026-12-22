export function PageTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="kop text-2xl md:text-3xl">{title}</h1>
      {children && <p className="mt-1.5 max-w-prose text-mist">{children}</p>}
    </header>
  );
}

export function Panel({ title, children, flush }: { title?: string; children: React.ReactNode; flush?: boolean }) {
  return (
    <section className="paneel overflow-hidden">
      {title && <h2 className="border-b border-lijn px-4 py-3 font-semibold">{title}</h2>}
      <div className={flush ? "overflow-x-auto" : "p-4"}>{children}</div>
    </section>
  );
}
