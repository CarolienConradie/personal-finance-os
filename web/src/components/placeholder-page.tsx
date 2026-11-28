import Link from "next/link";

export function PlaceholderPage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald">Coming next</p>
        <h1 className="mt-2 text-3xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-muted">{description}</p>
      </header>
      <section className="rounded-panel border border-line bg-surface p-8 shadow-panel">
        <p className="text-sm text-ink-muted">
          This screen is part of the rewrite roadmap. The dashboard, settings, authentication,
          and live SQLite data layer are already in place.
        </p>
        <Link href="/" className="mt-5 inline-block text-sm font-medium text-emerald hover:underline">
          Back to dashboard
        </Link>
      </section>
    </div>
  );
}
