"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/app/actions";
import { MENU, type MenuSection } from "@/config/menu";
import { SITE } from "@/config/site";

const OWNER: MenuSection = { name: "Owner mode", pages: [{ path: "owner", name: "Owner mode" }] };
const current = (path: string, owner: boolean) =>
  (owner ? [...MENU, OWNER] : MENU).find((s) => s.pages.some((p) => path === `/${p.path}` || path.startsWith(`/${p.path}/`)));

export function Menu({ owner }: { owner: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const active = current(path, owner);
  const item = "flex min-h-11 w-full items-center rounded px-3 text-left hover:bg-staal";

  return (
    <div className="border-lijn bg-kade md:w-48 md:shrink-0 md:border-r">
      <div className="flex items-center justify-between border-b border-lijn px-4 py-2 md:py-3.5">
        <Link href="/hoofdkwartier" className="kop text-lg text-lamp">
          {SITE.name}
        </Link>
        <button type="button" className="min-h-11 px-2 font-medium md:hidden" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
          {open ? "Sluiten" : "Menu"}
        </button>
      </div>
      <nav id="menu" aria-label="Hoofdmenu" className={`${open ? "grid" : "hidden"} gap-0.5 p-2 md:sticky md:top-0 md:grid`}>
        {(owner ? [...MENU, OWNER] : MENU).map((section) => (
          <Link
            key={section.name}
            href={`/${section.pages[0]!.path}`}
            aria-current={section === active || section.name === active?.name ? "true" : undefined}
            className={`${item} aria-[current]:bg-staal aria-[current]:font-semibold aria-[current]:text-lamp`}
          >
            {section.name}
          </Link>
        ))}
        <form action={logoutAction}>
          <button type="submit" className={`${item} cursor-pointer text-mist hover:text-tekst`}>
            Uitloggen
          </button>
        </form>
      </nav>
    </div>
  );
}

/** Tabbladen binnen het gekozen onderdeel. */
export function SectionTabs() {
  const path = usePathname();
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [path]);
  const section = current(path, false);
  if (!section || section.pages.length < 2) return null;
  return (
    <nav aria-label={section.name} className="flex gap-1 overflow-x-auto border-b border-lijn px-4 md:px-8">
      {section.pages.map((page) => {
        const here = path === `/${page.path}` || path.startsWith(`/${page.path}/`);
        return (
          <Link
            key={page.path}
            href={`/${page.path}`}
            ref={here ? active : undefined}
            aria-current={here ? "page" : undefined}
            className="-mb-px flex min-h-11 shrink-0 items-center border-b-2 border-transparent px-3 text-mist hover:text-tekst aria-[current=page]:border-lamp aria-[current=page]:font-semibold aria-[current=page]:text-tekst"
          >
            {page.name}
          </Link>
        );
      })}
    </nav>
  );
}
