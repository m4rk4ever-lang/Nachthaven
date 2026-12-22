import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg px-5 py-16">
      <h1 className="kop text-3xl">Niet gevonden</h1>
      <p className="mt-2 mb-6 text-mist">Deze pagina of speler bestaat niet.</p>
      <Link href="/hoofdkwartier" className="knop">
        Naar het hoofdkwartier
      </Link>
    </main>
  );
}
