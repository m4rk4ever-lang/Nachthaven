import { SITE } from "@/config/site";

const number = new Intl.NumberFormat("nl-NL");
const dateTime = new Intl.DateTimeFormat("nl-NL", {
  timeZone: SITE.timeZone,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const date = new Intl.DateTimeFormat("nl-NL", {
  timeZone: SITE.timeZone,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export const formatNumber = (value: number | bigint) => number.format(value);
export const formatMoney = (value: bigint) =>
  value < 0n ? `-$${number.format(-value)}` : `$${number.format(value)}`;
export const formatDateTime = (value: Date) => dateTime.format(value).replace(",", "");
export const formatDate = (value: Date) => date.format(value);
export const formatChance = (basisPoints: number) =>
  `${(basisPoints / 100).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%`;

/** 5400 wordt "1:30:00", 90 wordt "1:30". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = String(s % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}
