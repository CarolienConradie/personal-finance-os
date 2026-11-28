"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { demoLoginAction, loginAction, type LoginState } from "@/app/actions/auth";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-xl bg-forest px-4 py-3 text-sm font-semibold text-white transition hover:bg-forest-soft disabled:opacity-60"
    >
      {pending ? "Signing in…" : "Sign in"}
    </button>
  );
}

function DemoButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-xl border border-emerald/40 bg-emerald/10 px-4 py-3 text-sm font-semibold text-emerald transition hover:bg-emerald/15 disabled:opacity-60"
    >
      {pending ? "Opening demo…" : "Enter hosted demo"}
    </button>
  );
}

export function LoginForm({ demoMode }: { demoMode: boolean }) {
  const [state, formAction] = useActionState<LoginState, FormData>(loginAction, {});

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4">
        <label className="block space-y-2">
          <span className="text-sm font-medium">Email</span>
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm outline-none focus:border-emerald"
          />
        </label>
        <label className="block space-y-2">
          <span className="text-sm font-medium">Password</span>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm outline-none focus:border-emerald"
          />
        </label>
        {state.error ? (
          <p className="rounded-xl bg-terracotta/10 px-4 py-3 text-sm text-terracotta">
            {state.error}
          </p>
        ) : null}
        <SubmitButton />
      </form>
      {demoMode ? (
        <div className="space-y-3">
          <p className="text-center text-xs text-ink-muted">
            The hosted demo is read-only. No account is created.
          </p>
          <form action={demoLoginAction}>
            <DemoButton />
          </form>
        </div>
      ) : null}
    </div>
  );
}
