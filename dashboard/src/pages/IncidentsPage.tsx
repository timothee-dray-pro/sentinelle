import { useState, type SubmitEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useIncidents } from "../api/hooks";
import { incidentStatuses, severities } from "../api/types";
import { EmptyState, ErrorMessage, PageHeader, Pagination, ScoreMeter, ScrollArea, SeverityBadge, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, formatRelative } from "../lib/format";
import { severityLabel, statusLabel } from "../lib/labels";

const IPV4_OR_6 = /^[0-9a-fA-F:.]{2,45}$/;

export function IncidentsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const severity = params.get("severity") ?? "";
  const ip = params.get("ip") ?? "";
  const page = Number(params.get("page") ?? "1") || 1;
  const [ipDraft, setIpDraft] = useState(ip);
  const incidents = useIncidents({ status, severity, ip, page, limit: 20 });

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const submitIp = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    update({ ip: IPV4_OR_6.test(ipDraft.trim()) ? ipDraft.trim() : "" });
  };

  return (
    <>
      <PageHeader title="Incidents" description="Les alertes d'une même adresse IP sur une fenêtre de 15 minutes sont regroupées en un seul incident." />
      <form role="search" aria-label="Filtrer les incidents" className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto]" onSubmit={submitIp}>
        <div>
          <label htmlFor="filter-status" className="label">
            Statut
          </label>
          <select id="filter-status" className="field" value={status} onChange={(e) => update({ status: e.target.value })}>
            <option value="">Tous les statuts</option>
            <option value="open,in_progress">À traiter (ouverts et en cours)</option>
            {incidentStatuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-severity" className="label">
            Sévérité
          </label>
          <select id="filter-severity" className="field" value={severity} onChange={(e) => update({ severity: e.target.value })}>
            <option value="">Toutes les sévérités</option>
            {severities.map((s) => (
              <option key={s} value={s}>
                {severityLabel[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="filter-ip" className="label">
            Adresse IP
          </label>
          <input id="filter-ip" className="field font-mono" inputMode="text" placeholder="203.0.113.7" value={ipDraft} onChange={(e) => setIpDraft(e.target.value)} />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className="btn-primary">
            Filtrer
          </button>
          {(status || severity || ip) && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setIpDraft("");
                setParams(new URLSearchParams());
              }}
            >
              Réinitialiser
            </button>
          )}
        </div>
      </form>

      <section className="card overflow-hidden" aria-label="Liste des incidents">
        {incidents.isPending && <Spinner />}
        {incidents.isError && <ErrorMessage error={incidents.error} />}
        {incidents.data && incidents.data.items.length === 0 && <EmptyState>Aucun incident ne correspond aux filtres.</EmptyState>}
        {incidents.data && incidents.data.items.length > 0 && (
          <>
            <ScrollArea label="Tableau des incidents">
              <table className="w-full min-w-[44rem]">
                <caption className="sr-only">Incidents triés du plus récent au plus ancien</caption>
                <thead className="bg-panel-2">
                  <tr>
                    <th scope="col" className="table-head">Incident</th>
                    <th scope="col" className="table-head">Sévérité</th>
                    <th scope="col" className="table-head">Score</th>
                    <th scope="col" className="table-head">Alertes regroupées</th>
                    <th scope="col" className="table-head">Dernière activité</th>
                    <th scope="col" className="table-head">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {incidents.data.items.map((incident) => (
                    <tr key={incident.id} className="border-t border-line hover:bg-panel-2">
                      <td className="table-cell">
                        <Link to={`/incidents/${incident.id}`} className="font-medium text-ink underline-offset-4 hover:underline">
                          {incident.title}
                        </Link>
                        <div className="font-mono text-xs text-muted">{incident.key}</div>
                      </td>
                      <td className="table-cell">
                        <SeverityBadge severity={incident.severity} />
                      </td>
                      <td className="table-cell">
                        <ScoreMeter score={incident.score} />
                      </td>
                      <td className="table-cell">
                        <span className="font-semibold tabular-nums">{incident.alertCount}</span>
                        <span className="ml-2 inline-flex flex-wrap gap-1">
                          {incident.ruleIds.map((rule) => (
                            <span key={rule} className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-muted ring-1 ring-line">
                              {rule}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <time dateTime={incident.lastSeen} title={formatDateTime(incident.lastSeen)}>
                          {formatRelative(incident.lastSeen)}
                        </time>
                      </td>
                      <td className="table-cell">
                        <StatusBadge status={incident.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollArea>
            <Pagination page={incidents.data.page} total={incidents.data.total} limit={incidents.data.limit} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </section>
    </>
  );
}
