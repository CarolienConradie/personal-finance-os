import { isDemoDeployment } from "@/lib/deployment-mode";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-panel border border-line bg-surface p-8 shadow-panel">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald">
          Personal Finance OS
        </p>
        <h1 className="mt-3 text-3xl">Welcome back</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Sign in to see your money clearly.
        </p>
        <div className="mt-8">
          <LoginForm demoMode={isDemoDeployment()} />
        </div>
      </div>
    </main>
  );
}
