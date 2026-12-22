import type { Metadata } from "next";
import { CrimeScreen } from "@/components/crime-screen";

export const metadata: Metadata = { title: "Misdaad" };

export default function Page() {
  return <CrimeScreen kind="crime" />;
}
