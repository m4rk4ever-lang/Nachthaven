import Link from "next/link";
import { SCENES, type Scene } from "@/art";

/** Alleen voor eigen tekeningen uit src/art, nooit voor tekst van spelers. */
export function Art({ svg, className = "" }: { svg: string; className?: string }) {
  return <div className={`[&>svg]:block [&>svg]:h-full [&>svg]:w-full ${className}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function PageTitle({ title, children, scene }: { title: string; children?: React.ReactNode; scene?: Scene }) {
  return (
    <header className="mb-6">
      {scene && <Art svg={SCENES[scene]} className="mb-5 h-32 overflow-hidden rounded-md md:h-44" />}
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

export function PlayerLink({ name }: { name: string }) {
  return (
    <Link href={`/speler/${name}`} className="font-semibold underline decoration-lijn underline-offset-4 hover:text-lamp">
      {name}
    </Link>
  );
}
