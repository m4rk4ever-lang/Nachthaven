import { BANK } from "@/config/balance";

/**
 * Leest een bedrag uit een formulier: "1500", "1.500", "$ 1.500".
 * Geeft null bij alles wat geen positief, heel bedrag is.
 */
export function parseAmount(input: string): bigint | null {
  const text = input.trim().replace(/^\$\s*/, "");
  if (!/^(\d{1,16}|\d{1,3}(\.\d{3}){1,5})$/.test(text)) return null;
  const amount = BigInt(text.replaceAll(".", ""));
  return amount > 0n && amount <= BANK.maxAmount ? amount : null;
}
