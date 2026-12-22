"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

export function Notice({ state, toast }: { state: FormState; toast?: boolean }) {
  const [hidden, setHidden] = useState<FormState>(null);
  useEffect(() => {
    if (!toast || !state) return;
    const timer = setTimeout(() => setHidden(state), 7_000);
    return () => clearTimeout(timer);
  }, [state, toast]);
  if (!state?.message || (toast && hidden === state)) return null;
  const tone = { goed: "border-goed text-goed", slecht: "border-slecht text-slecht", neutraal: "border-mist text-tekst" };
  return (
    <p role="status" className={`border-l-2 bg-staal px-4 py-3 ${tone[state.tone]} ${toast ? "pointer-events-none fixed inset-x-4 bottom-4 z-20 rounded-r shadow-xl shadow-black/50 md:right-8 md:left-56" : ""}`}>
      {state.message}
    </p>
  );
}

/** Formulier met melding. Werkt ook zonder JavaScript. */
export function ActionForm({
  action,
  children,
  className = "grid gap-4",
  toast = true,
}: {
  /** Melding onderin beeld. Uit bij losse formulieren zoals inloggen. */
  toast?: boolean;
  action: Action;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, dispatch] = useActionState(action, null);
  return (
    <form action={dispatch} className={className}>
      <Notice state={state} toast={toast} />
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
