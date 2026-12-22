import Link from "next/link";
import { redirect } from "next/navigation";
import { Harbour } from "@/components/harbour";
import { RANKS, START } from "@/config/balance";
import { SITE } from "@/config/site";
import { formatMoney } from "@/game/format";
import { currentSession } from "@/server/web";

export default async function Home() {
  if (await currentSession()) redirect("/hoofdkwartier");
  return (
    <main className="flex min-h-dvh flex-col">
      <div className="mx-auto w-full max-w-5xl px-5 pt-14 md:pt-24">
        <h1 className="text-5xl leading-none font-extrabold tracking-tight text-lamp [font-stretch:125%] sm:text-7xl md:text-8xl">
          {SITE.name}
        </h1>
        <p className="mt-5 max-w-md text-lg text-tekst">
          Je begint als {RANKS[0].name} met {formatMoney(START.cash)} op zak. Pleeg misdaden, zet je geld veilig en werk je op tot{" "}
          {RANKS.at(-1)!.name}.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/registreren" className="knop">
            Account maken
          </Link>
          <Link href="/inloggen" className="knop-stil">
            Inloggen
          </Link>
        </div>
      </div>
      <div className="relative mt-8 min-h-64 flex-1">
        <div className="absolute inset-0">
          <Harbour />
        </div>
      </div>
      <footer className="bg-[#0c181b] px-5 py-5 text-center text-sm text-mist">
        Alleen voor spelers van {SITE.minimumAge} jaar en ouder. Er wordt gespeeld met spelgeld.
      </footer>
    </main>
  );
}
