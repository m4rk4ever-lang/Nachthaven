"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { logoutAction } from "@/app/actions";
import { SITE } from "@/config/site";

type Group = { name: string; links: [string, string][] };
const BASE: Group[] = [
  { name: "Spel", links: [["/hoofdkwartier", "Hoofdkwartier"], ["/misdaad", "Misdaad"], ["/auto-stelen", "Auto stelen"], ["/gijzelen", "Gijzelen"], ["/pimpen", "Pimpen"], ["/gevangenis", "Gevangenis"]] },
  { name: "Geld", links: [["/bank", "Bank"], ["/winkel", "Winkel"], ["/garage", "Garage"], ["/reizen", "Reizen"], ["/smokkelen", "Smokkelen"]] },
  { name: "Strijd", links: [["/powerlijst", "Powerlijst"], ["/moord", "Moord"], ["/premies", "Premielijst"], ["/politie", "Politie"], ["/kogels", "Kogels"], ["/veiligheid", "Veiligheid"]] },
  { name: "Speler", links: [["/profiel", "Mijn profiel"], ["/vrienden", "Vrienden"], ["/uitnodigen", "Uitnodigen"], ["/rangen", "Rangen"]] },
];

export function Menu({ owner }: { owner: boolean }) {
  const groups: Group[] = owner ? [...BASE, { name: "Testen", links: [["/owner", "Owner mode"]] }] : BASE;
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);

  return (
    <div className="border-lijn bg-kade md:w-52 md:shrink-0 md:border-r">
      <div className="flex items-center justify-between border-b border-lijn px-4 py-2 md:py-3.5">
        <Link href="/hoofdkwartier" className="kop text-lg text-lamp">
          {SITE.name}
        </Link>
        <button
          type="button"
          className="min-h-11 px-2 font-medium md:hidden"
          aria-expanded={open}
          aria-controls="menu"
          onClick={() => setOpen(!open)}
        >
          {open ? "Sluiten" : "Menu"}
        </button>
      </div>
      <nav id="menu" aria-label="Hoofdmenu" className={`${open ? "grid" : "hidden"} gap-4 p-3 md:sticky md:top-0 md:grid md:max-h-dvh md:overflow-y-auto`}>
        {groups.map((group) => (
          <div key={group.name}>
            <p className="px-2 pb-1 text-sm text-mist">{group.name}</p>
            {group.links.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={path === href ? "page" : undefined}
                className="flex min-h-11 items-center rounded px-2 hover:bg-staal aria-[current=page]:bg-staal aria-[current=page]:font-semibold aria-[current=page]:text-lamp md:min-h-8"
              >
                {label}
              </Link>
            ))}
          </div>
        ))}
        <form action={logoutAction}>
          <button type="submit" className="flex min-h-11 w-full cursor-pointer items-center rounded px-2 text-mist hover:bg-staal hover:text-tekst md:min-h-8">
            Uitloggen
          </button>
        </form>
      </nav>
    </div>
  );
}
