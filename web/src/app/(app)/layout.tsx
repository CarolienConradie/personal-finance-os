import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/legacy/layout/app-shell";
import { getCurrentUser } from "@/lib/auth";
import { isDemoDeployment } from "@/lib/deployment-mode";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell demoMode={isDemoDeployment()}>
      <Suspense fallback={null}>
        <RuntimeGuard />
      </Suspense>
      {children}
    </AppShell>
  );
}

async function RuntimeGuard() {
  await getCurrentUser();
  return null;
}
