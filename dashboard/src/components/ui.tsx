import type { ReactNode } from "react";
import type { IncidentStatus, Severity } from "../api/types";
import { severityLabel, statusLabel } from "../lib/labels";

const severityStyle: Record<Severity, string> = {
  low: "bg-slate-100 text-slate-800 ring-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-600",
  medium: "bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800",
  high: "bg-orange-100 text-orange-900 ring-orange-300 dark:bg-orange-950 dark:text-orange-200 dark:ring-orange-800",
  critical: "bg-red-100 text-red-900 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800",
};

const severityDot: Record<Severity, string> = {
  low: "bg-slate-500",
  medium: "bg-amber-500",
  high: "bg-orange-600",
  critical: "bg-red-600",
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${severityStyle[severity]}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${severityDot[severity]}`} />
      {severityLabel[severity]}
    </span>
  );
}

const statusStyle: Record<IncidentStatus, string> = {
  open: "bg-red-50 text-red-800 ring-red-200 dark:bg-red-950 dark:text-red-200 dark:ring-red-900",
  in_progress: "bg-blue-50 text-blue-800 ring-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:ring-blue-900",
  false_positive: "bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600",
  resolved: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-900",
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${statusStyle[status]}`}>{statusLabel[status]}</span>;
}

export function ScoreMeter({ score }: { score: number }) {
  const color = score >= 80 ? "bg-red-600" : score >= 60 ? "bg-orange-500" : score >= 40 ? "bg-amber-400" : "bg-slate-400";
  return (
    <span className="inline-flex items-center gap-2" title={`Score ${score} sur 100`}>
      <span className="font-mono text-sm font-semibold tabular-nums">{score}</span>
      <span aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-full bg-panel-2">
        <span className={`block h-full ${color}`} style={{ width: `${Math.min(100, score)}%` }} />
      </span>
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Spinner({ label = "Chargement…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 p-6 text-sm text-muted">
      <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      {label}
    </div>
  );
}

export function ErrorMessage({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : "Erreur inattendue";
  return (
    <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
      {message}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="p-6 text-center text-sm text-muted">{children}</p>;
}

export function Pagination({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-sm">
      <span className="text-muted">
        Page {page} sur {pages} · {total} résultat{total > 1 ? "s" : ""}
      </span>
      <span className="flex gap-2">
        <button type="button" className="btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Précédente
        </button>
        <button type="button" className="btn-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Suivante
        </button>
      </span>
    </nav>
  );
}

/** Horizontally scrollable wrapper for wide tables: focusable so keyboard users can scroll it. */
export function ScrollArea({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto focus-visible:outline-offset-[-3px]" tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}
