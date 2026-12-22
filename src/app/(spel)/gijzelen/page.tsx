import type { Metadata } from "next";
import { CrimeScreen } from "@/components/crime-screen";

export const metadata: Metadata = { title: "Gijzelen" };

export default function Page() {
  return <CrimeScreen kind="kidnap" />;
}
