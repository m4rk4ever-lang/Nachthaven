"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDuration } from "@/game/format";

/** Alleen weergave. De server controleert de wachttijd zelf. `now` is de servertijd. */
export function Countdown({ until, now, done = "Klaar" }: { until: number; now: number; done?: string }) {
  const router = useRouter();
  const [left, setLeft] = useState((until - now) / 1_000);

  useEffect(() => {
    const offset = now - Date.now();
    const tick = () => {
      const seconds = (until - (Date.now() + offset)) / 1_000;
      setLeft(seconds);
      if (seconds > 0) return;
      clearInterval(timer);
      router.refresh();
    };
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [until, now, router]);

  return <span className="tabular-nums">{left > 0 ? formatDuration(left) : done}</span>;
}
