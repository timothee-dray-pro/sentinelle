import { useState } from "react";
import { useBenignTraffic, useRunScenario, useRuns, useScenarios } from "../api/hooks";
import type { Scenario } from "../api/types";
import { EmptyState, ErrorMessage, PageHeader, Spinner } from "../components/ui";
import { formatTime } from "../lib/format";
import { mitreUrl } from "../lib/labels";

function ScenarioCard({ scenario }: { scenario: Scenario }) {
  const [variant, setVariant] = useState(scenario.variants[0] ?? "default");
  const run = useRunScenario();
  const selectId = `variant-${scenario.id}`;
  return (
    <li className="card flex flex-col p-4" data-testid={`scenario-${scenario.id}`}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold">{scenario.title}</h2>
        <a href={mitreUrl(scenario.technique)} target="_blank" rel="noopener noreferrer" className="font-mono text-xs text-accent underline underline-offset-2">
          {scenario.technique}
        </a>
      </div>
      <p className="mt-1 text-xs tracking-wide text-muted uppercase">{scenario.tactic}</p>
      <p className="mt-2 text-sm text-muted">{scenario.description}</p>
      <div className="mt-auto flex flex-wrap items-end gap-2 pt-4">
        {scenario.variants.length > 1 && (
          <div className="min-w-32 flex-1">
            <label htmlFor={selectId} className="label">
              Variante
            </label>
            <select id={selectId} className="field" value={variant} onChange={(e) => setVariant(e.target.value)}>
              {scenario.variants.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        )}
        <button type="button" className="btn-primary" disabled={run.isPending} onClick={() => run.mutate({ id: scenario.id, variant })} aria-label={`Lancer le scénario ${scenario.title}`}>
          {run.isPending ? "Écriture…" : "Lancer"}
        </button>
      </div>
      {run.isSuccess && (
        <p role="status" className="mt-2 text-sm text-emerald-800 dark:text-emerald-300">
          {run.data.lines} lignes écrites depuis {run.data.attacker_ip}.
        </p>
      )}
      {run.isError && <ErrorMessage error={run.error} />}
    </li>
  );
}

export function SimulatorPage() {
  const scenarios = useScenarios();
  const runs = useRuns();
  const benign = useBenignTraffic();
  return (
    <>
      <PageHeader
        title="Simulateur d'attaques"
        description="Chaque scénario écrit des lignes de journal synthétiques dans les fichiers lus par l'agent. Aucune requête n'est envoyée sur le réseau ; les adresses viennent des plages de documentation RFC 5737."
        actions={
          <button type="button" className="btn-secondary" disabled={benign.isPending} onClick={() => benign.mutate(30)}>
            {benign.isPending ? "Génération…" : "Générer 30 min de trafic légitime"}
          </button>
        }
      />
      {benign.isSuccess && (
        <p role="status" className="mb-4 text-sm text-emerald-800 dark:text-emerald-300">
          {benign.data.lines} lignes de trafic légitime écrites.
        </p>
      )}
      {scenarios.isPending && <Spinner />}
      {scenarios.isError && <ErrorMessage error={scenarios.error} />}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {scenarios.data?.map((scenario) => (
          <ScenarioCard key={scenario.id} scenario={scenario} />
        ))}
      </ul>
      <section className="card mt-6 overflow-hidden" aria-labelledby="runs-title">
        <h2 id="runs-title" className="border-b border-line px-4 py-3 font-semibold">
          Exécutions récentes
        </h2>
        {runs.data && runs.data.length === 0 && <EmptyState>Aucun scénario lancé depuis le démarrage du simulateur.</EmptyState>}
        <ul className="divide-y divide-line text-sm">
          {runs.data?.map((run) => (
            <li key={run.run_id} className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2">
              <time dateTime={run.started_at} className="font-mono text-xs text-muted">
                {formatTime(run.started_at)}
              </time>
              <span className="font-medium">{run.scenario}</span>
              <span className="text-muted">{run.variant}</span>
              <span className="font-mono text-xs">{run.attacker_ip}</span>
              <span className="text-muted">{run.lines} lignes</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
