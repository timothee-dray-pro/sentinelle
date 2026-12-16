import { Link } from "react-router";
import type { Alert } from "../api/types";
import { formatTime } from "../lib/format";
import type { FeedItem } from "../realtime/realtime";
import { EmptyState, ScoreMeter, SeverityBadge } from "./ui";

/** Merge the alerts pushed over the WebSocket with the last page fetched from the API. */
export function mergeAlerts(feed: FeedItem[], fetched: Alert[], limit = 15): { alert: Alert; live: boolean }[] {
  const byId = new Map<string, { alert: Alert; live: boolean }>();
  for (const alert of fetched) byId.set(alert.id, { alert, live: false });
  // feed is newest first: keep the most recent version of each alert
  for (const item of [...feed].reverse()) {
    if (item.type === "alert:new" || item.type === "alert:update") byId.set(item.alert.id, { alert: item.alert, live: item.type === "alert:new" });
  }
  return [...byId.values()].sort((a, b) => b.alert.triggeredAt.localeCompare(a.alert.triggeredAt) || b.alert.id.localeCompare(a.alert.id)).slice(0, limit);
}

export function LiveFeed({ feed, fetched }: { feed: FeedItem[]; fetched: Alert[] }) {
  const rows = mergeAlerts(feed, fetched);
  if (rows.length === 0) return <EmptyState>Aucune alerte pour le moment. Lancez un scénario depuis le simulateur.</EmptyState>;
  return (
    <ol aria-live="polite" aria-relevant="additions" className="divide-y divide-line" data-testid="live-feed">
      {rows.map(({ alert, live }) => (
        <li key={alert.id} className={live ? "flash-in" : undefined}>
          <Link to={`/alerts/${alert.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-panel-2">
            <time dateTime={alert.triggeredAt} className="w-16 font-mono text-xs text-muted tabular-nums">
              {formatTime(alert.triggeredAt)}
            </time>
            <SeverityBadge severity={alert.severity} />
            <span className="min-w-0 flex-1 truncate font-medium">{alert.ruleTitle}</span>
            <span className="font-mono text-xs text-muted">{alert.ip ?? alert.groupKey}</span>
            <ScoreMeter score={alert.score} />
            {live && <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink">Nouveau</span>}
          </Link>
        </li>
      ))}
    </ol>
  );
}
