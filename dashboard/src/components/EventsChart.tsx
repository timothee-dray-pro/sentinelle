import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber, formatTime } from "../lib/format";
import { useTheme } from "../theme/theme";

// Validated with the dataviz palette checker: lightness band, chroma and 3:1 contrast on both surfaces.
const SERIES = { light: "#0d9488", dark: "#12a594" } as const;
const AXIS = { light: "#4b5563", dark: "#a3acb9" } as const;
const GRID = { light: "#e5e7eb", dark: "#223049" } as const;

interface Point {
  minute: string;
  count: number;
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload: Point }[] }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-md">
      <div className="text-muted">{formatTime(point.minute)}</div>
      <div className="font-semibold text-ink">{formatNumber(point.count)} événements</div>
    </div>
  );
}

/** Events per minute over the last hour: one series, so no legend; the table below is the accessible view. */
export function EventsChart({ data }: { data: Point[] }) {
  const { theme } = useTheme();
  const total = data.reduce((sum, point) => sum + point.count, 0);
  return (
    <figure className="m-0">
      <div className="h-72 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
            <defs>
              <linearGradient id="events-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={SERIES[theme]} stopOpacity={0.35} />
                <stop offset="100%" stopColor={SERIES[theme]} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={GRID[theme]} strokeDasharray="0" />
            <XAxis
              dataKey="minute"
              tickFormatter={(value: string) => formatTime(value).slice(0, 5)}
              tick={{ fill: AXIS[theme], fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: GRID[theme] }}
              minTickGap={40}
            />
            <YAxis allowDecimals={false} tick={{ fill: AXIS[theme], fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: AXIS[theme], strokeWidth: 1 }} />
            <Area type="monotone" dataKey="count" stroke={SERIES[theme]} strokeWidth={2} fill="url(#events-fill)" isAnimationActive={false} activeDot={{ r: 4 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 text-xs text-muted">{formatNumber(total)} événements reçus sur les 60 dernières minutes.</figcaption>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted">Voir les données sous forme de tableau</summary>
        <div className="mt-2 max-h-48 overflow-auto">
          <table className="w-full">
            <caption className="sr-only">Événements par minute</caption>
            <thead>
              <tr>
                <th scope="col" className="table-head">Minute</th>
                <th scope="col" className="table-head text-right">Événements</th>
              </tr>
            </thead>
            <tbody>
              {data
                .filter((point) => point.count > 0)
                .map((point) => (
                  <tr key={point.minute} className="border-t border-line">
                    <td className="table-cell">{formatTime(point.minute)}</td>
                    <td className="table-cell text-right tabular-nums">{formatNumber(point.count)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
