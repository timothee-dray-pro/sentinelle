import { Link } from "react-router";
import { useRules } from "../api/hooks";
import { ErrorMessage, PageHeader, SeverityBadge, Spinner } from "../components/ui";
import { formatDateTime } from "../lib/format";
import { mitreUrl, techniqueName } from "../lib/labels";

const conditionLabel: Record<string, string> = {
  match: "Correspondance",
  threshold: "Seuil",
  distinct: "Valeurs distinctes",
  sequence: "Séquence",
};

export function RulesPage() {
  const rules = useRules();
  return (
    <>
      <PageHeader title="Règles de détection" description="Règles YAML versionnées, rechargées à chaud après modification." />
      {rules.isPending && <Spinner />}
      {rules.isError && <ErrorMessage error={rules.error} />}
      <ul className="grid gap-4 md:grid-cols-2">
        {rules.data?.map((rule) => {
          const def = rule.definition;
          const enabled = def.enabled !== false;
          return (
            <li key={rule.id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold">
                  <Link to={`/rules/${rule.id}`} className="underline-offset-4 hover:underline">
                    {def.title}
                  </Link>
                </h2>
                <SeverityBadge severity={def.severity} />
              </div>
              {def.description && <p className="mt-2 line-clamp-3 text-sm text-muted">{def.description}</p>}
              <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <div>
                  <dt className="inline text-muted">Technique </dt>
                  <dd className="inline">
                    <a href={mitreUrl(def.technique)} target="_blank" rel="noopener noreferrer" className="font-mono text-accent underline underline-offset-2">
                      {def.technique}
                    </a>{" "}
                    {techniqueName[def.technique] ?? ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-muted">Type </dt>
                  <dd className="inline">{conditionLabel[def.condition.type] ?? def.condition.type}</dd>
                </div>
                <div>
                  <dt className="inline text-muted">Version </dt>
                  <dd className="inline">{rule.version}</dd>
                </div>
                <div>
                  <dt className="inline text-muted">État </dt>
                  <dd className={`inline font-semibold ${enabled ? "text-emerald-800 dark:text-emerald-300" : "text-muted"}`}>{enabled ? "Active" : "Désactivée"}</dd>
                </div>
              </dl>
              <p className="mt-auto pt-3 text-xs text-muted">
                Modifiée le {formatDateTime(rule.updatedAt)}
                {rule.updatedBy ? ` par ${rule.updatedBy}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
