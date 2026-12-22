"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

export function Notice({ state }: { state: FormState }) {
  if (!state?.message) return null;
  const tone = { goed: "border-goed text-goed", slecht: "border-slecht text-slecht", neutraal: "border-mist text-tekst" };
  return (
    <p role="status" className={`sticky top-40 z-[5] border-l-2 bg-staal shadow-lg shadow-black/40 md:top-[72px] px-3 py-2 ${tone[state.tone]}`}>
      {state.message}
    </p>
  );
}

/** Formulier met melding. Werkt ook zonder JavaScript. */
export function ActionForm({
  action,
  children,
  className = "grid gap-4",
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, dispatch] = useActionState(action, null);
  return (
    <form action={dispatch} className={className}>
      <Notice state={state} />
      {children}
    </form>
  );
}

export function Submit({
  children,
  quiet,
  disabled,
  ...rest
}: { quiet?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={pending || disabled} className={quiet ? "knop-stil" : "knop"}>
      {children}
    </button>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="grid gap-1.5">
      <span className="font-medium">{label}</span>
      <input {...input} className="veld" />
      {hint && <span className="text-sm text-mist">{hint}</span>}
    </label>
  );
}
