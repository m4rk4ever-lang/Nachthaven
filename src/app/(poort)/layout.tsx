import Link from "next/link";
import { SITE } from "@/config/site";

export default function GateLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-lg px-5 py-10 md:py-16">
      <Link href="/" className="kop text-lg text-lamp">
        {SITE.name}
      </Link>
      <div className="mt-8">{children}</div>
    </main>
  );
}
