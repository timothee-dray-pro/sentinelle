import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { parseDocument } from "yaml";
import { ApiError } from "../api/client";
import { useRule, useSaveRule, validateRule } from "../api/hooks";
import type { RuleValidation } from "../api/types";
import { useAuth } from "../auth/auth";
import { ErrorMessage, PageHeader, Spinner } from "../components/ui";
import { hasRole } from "../lib/labels";

type Check = { source: string } & ({ state: "done"; result: RuleValidation } | { state: "failed"; message: string });

/** Instant YAML syntax check in the browser; the schema itself is validated by the server (same zod schema as the engine). */
export function localSyntaxErrors(source: string): RuleValidation["errors"] {
  const doc = parseDocument(source, { prettyErrors: true });
  return doc.errors.map((error) => ({ path: "(syntaxe)", message: error.message.split("\n")[0] ?? error.message, line: error.linePos?.[0].line }));
}

export function RuleEditor({ initial, ruleId, canSave }: { initial: string; ruleId: string; canSave: boolean }) {
  const [source, setSource] = useState(initial);
  const [lastCheck, setLastCheck] = useState<Check | null>(null);
  const save = useSaveRule(ruleId);
  const gutter = useRef<HTMLDivElement>(null);
  const syntax = localSyntaxErrors(source);
  const dirty = source !== initial;

  const syntaxCount = syntax.length;
  useEffect(() => {
    if (syntaxCount > 0) return;
    const timer = setTimeout(() => {
      validateRule(source)
        .then((result) => setLastCheck({ source, state: "done", result }))
        .catch((error: unknown) => setLastCheck({ source, state: "failed", message: error instanceof Error ? error.message : "validation impossible" }));
    }, 350);
    return () => clearTimeout(timer);
  }, [source, syntaxCount]);
  // A result only counts for the text it was computed on: anything else is still being checked.
  const check: Check | { state: "checking" } = lastCheck?.source === source ? lastCheck : { state: "checking" };

  const errors = syntax.length > 0 ? syntax : check.state === "done" ? check.result.errors : [];
  const valid = syntax.length === 0 && check.state === "done" && check.result.valid;
  const lines = source.split("\n").length;
  const saveError = save.error instanceof ApiError && save.error.details.length > 0 ? save.error.details.map((d) => `${d.path} : ${d.message}`).join(" ; ") : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="card overflow-hidden">
        <label htmlFor="rule-yaml" className="block border-b border-line px-4 py-2 text-sm font-medium">
          Source YAML {canSave ? "" : "(lecture seule : modification réservée aux administrateurs)"}
        </label>
        <div className="flex max-h-[65vh] min-h-80 overflow-auto bg-panel-2/50 font-mono text-[13px] leading-6">
          <div ref={gutter} aria-hidden="true" className="sticky left-0 shrink-0 bg-panel-2 px-2 py-3 text-right text-muted select-none">
            {Array.from({ length: lines }, (_, i) => {
              const hasError = errors.some((e) => e.line === i + 1);
              return (
                <div key={i} className={hasError ? "font-bold text-red-700 dark:text-red-300" : undefined}>
                  {i + 1}
                </div>
              );
            })}
          </div>
          <textarea
            id="rule-yaml"
            className="min-h-full flex-1 resize-none bg-transparent px-3 py-3 whitespace-pre text-ink outline-none focus-visible:outline-none"
            style={{ height: `${lines * 24 + 24}px` }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            wrap="off"
            readOnly={!canSave}
            aria-describedby="rule-validation"
            aria-invalid={errors.length > 0}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </div>
      </div>
      <aside className="space-y-4">
        <section id="rule-validation" className="card p-4" aria-live="polite" aria-labelledby="validation-title">
          <h2 id="validation-title" className="mb-2 font-semibold">
            Validation en temps réel
          </h2>
          {check.state === "checking" && syntax.length === 0 && <p className="text-sm text-muted">Vérification du schéma…</p>}
          {check.state === "failed" && <ErrorMessage error={new Error(check.message)} />}
          {valid && (
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300" data-testid="rule-valid">
              ✓ Règle valide : schéma, expressions régulières et plages CIDR vérifiés.
            </p>
          )}
          {errors.length > 0 && (
            <ul className="space-y-2 text-sm" data-testid="rule-errors">
              {errors.map((error, index) => (
                <li key={`${error.path}-${index}`} className="rounded-md bg-red-50 p-2 text-red-900 dark:bg-red-950 dark:text-red-200">
                  {error.line !== undefined && <span className="font-mono font-semibold">ligne {error.line} · </span>}
                  <span className="font-mono">{error.path}</span> : {error.message}
                </li>
              ))}
            </ul>
          )}
        </section>
        {canSave && (
          <div className="card space-y-3 p-4">
            <button type="button" className="btn-primary w-full" disabled={!dirty || !valid || save.isPending} onClick={() => save.mutate(source)}>
              {save.isPending ? "Enregistrement…" : "Enregistrer et recharger"}
            </button>
            <button type="button" className="btn-secondary w-full" disabled={!dirty} onClick={() => setSource(initial)}>
              Annuler les modifications
            </button>
            {save.isSuccess && !dirty && <p role="status" className="text-sm text-emerald-800 dark:text-emerald-300">Règle enregistrée (version {save.data.version}).</p>}
            {save.isError && <ErrorMessage error={saveError ? new Error(saveError) : save.error} />}
            <p className="text-xs text-muted">Chaque modification est versionnée et inscrite au journal d'audit.</p>
          </div>
        )}
      </aside>
    </div>
  );
}

export function RuleEditorPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const rule = useRule(id);
  if (rule.isPending) return <Spinner />;
  if (rule.isError) return <ErrorMessage error={rule.error} />;
  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-2 text-sm text-muted">
        <Link to="/rules" className="underline underline-offset-4">
          Règles
        </Link>{" "}
        / <span className="text-ink">{id}</span>
      </nav>
      <PageHeader title={rule.data.definition.title} description={`Version ${rule.data.version} · identifiant ${rule.data.id}`} />
      <RuleEditor key={rule.data.id} initial={rule.data.sourceYaml} ruleId={rule.data.id} canSave={hasRole(user?.role, "admin")} />
    </>
  );
}
