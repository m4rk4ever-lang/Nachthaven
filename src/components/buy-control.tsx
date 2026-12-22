"use client";

import { useState } from "react";
import { formatMoney } from "@/game/format";
import { Submit } from "./forms";

/** Aantal kiezen en kopen. Het aantal blijft staan na een aankoop. De server rekent zelf opnieuw. */
export function BuyControl({ id, name, price, cash, max, locked, action = "buyItem" }: { id: string; name: string; price: bigint; cash: bigint; max: number; locked: boolean; action?: string }) {
  const [text, setText] = useState("1");
  const amount = /^\d{1,5}$/.test(text) ? Number(text) : 0;
  const affordable = Number(cash / price > BigInt(max) ? BigInt(max) : cash / price);
  const total = price * BigInt(amount);
  const quick = "min-h-9 flex-1 cursor-pointer rounded border border-lijn text-sm hover:border-mist disabled:cursor-not-allowed disabled:text-mist";
  return (
    <div className="grid gap-2">
      <input
        name={`amount-${id}`}
        aria-label={`Aantal ${name}`}
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="veld"
      />
      <div className="flex gap-1.5">
        {[10, 100].map((n) => (
          <button key={n} type="button" className={quick} onClick={() => setText(String(n))}>
            {n}
          </button>
        ))}
        <button type="button" className={quick} disabled={affordable < 1} onClick={() => setText(String(affordable))}>
          Max
        </button>
      </div>
      <Submit name="do" value={`${action}:${id}`} disabled={locked || amount < 1 || amount > max || total > cash} aria-label={`Kopen: ${name}`}>
        {formatMoney(total)}
      </Submit>
    </div>
  );
}
