"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg px-5 py-16">
      <h1 className="kop text-3xl">Er ging iets mis</h1>
      <p className="mt-2 mb-6 text-mist">De pagina kon niet laden. Probeer het opnieuw.</p>
      <button type="button" className="knop" onClick={reset}>
        Opnieuw proberen
      </button>
    </main>
  );
}
