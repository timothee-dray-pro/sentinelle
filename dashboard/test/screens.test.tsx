import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Stats } from "../src/api/types";
import { AdminPage } from "../src/pages/AdminPage";
import { IncidentsPage } from "../src/pages/IncidentsPage";
import { OverviewPage } from "../src/pages/OverviewPage";
import { RulesPage } from "../src/pages/RulesPage";
import { SimulatorPage } from "../src/pages/SimulatorPage";
import { alert, incident, mockFetch, renderWithProviders, users } from "./utils";

const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, limit: 20 });
const me = (role: keyof typeof users) => (url: URL) => (url.pathname === "/api/auth/me" ? { body: { user: users[role] } } : undefined);

const stats: Stats = {
  totals: { events24h: 1747, alerts24h: 10, openIncidents: 8, criticalIncidents: 2 },
  bySeverity: { low: 0, medium: 1, high: 7, critical: 2 },
  byTechnique: [{ technique: "T1110", count: 3 }],
  byHour: [],
  eventsPerMinute: [
    { minute: "2026-12-16T10:00:00.000Z", count: 12 },
    { minute: "2026-12-16T10:01:00.000Z", count: 0 },
  ],
  incidentsByStatus: { open: 7, in_progress: 1, false_positive: 0, resolved: 0 },
};

describe("overview", () => {
  it("shows counters, the chart data table, the live feed and open incidents", async () => {
    mockFetch((url) => {
      if (url.pathname === "/api/stats") return { body: stats };
      if (url.pathname === "/api/alerts") return { body: page([alert()]) };
      if (url.pathname === "/api/incidents") return { body: page([incident()]) };
      return me("analyst")(url);
    });
    renderWithProviders(<OverviewPage />);
    expect(await screen.findByText("1 747")).toBeInTheDocument();
    expect(screen.getByText("Incidents critiques").parentElement).toHaveTextContent("2");
    expect(screen.getByText("12 événements reçus sur les 60 dernières minutes.")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Événements par minute" })).getAllByRole("row")).toHaveLength(2);
    expect(await screen.findByTestId("live-feed")).toHaveTextContent("Brute force SSH / web");
    expect(screen.getByTestId("open-incidents")).toHaveTextContent("1 alerte · T1110");
    expect(screen.getByText("Brute Force")).toBeInTheDocument();
  });
});

describe("incidents", () => {
  it("filters through the URL and shows the grouping", async () => {
    const calls = mockFetch((url) => (url.pathname === "/api/incidents" ? { body: page([incident({ alertCount: 2, ruleIds: ["brute-force", "directory-scan"] })]) } : me("reader")(url)));
    renderWithProviders(<IncidentsPage />, { route: "/incidents" });
    const row = await screen.findByRole("row", { name: /Brute force SSH/ });
    expect(row).toHaveTextContent("2brute-forcedirectory-scan");
    await userEvent.selectOptions(screen.getByLabelText("Statut"), "open,in_progress");
    await userEvent.selectOptions(screen.getByLabelText("Sévérité"), "critical");
    await userEvent.type(screen.getByLabelText("Adresse IP"), "203.0.113.7");
    await userEvent.click(screen.getByRole("button", { name: "Filtrer" }));
    await waitFor(() => {
      const last = calls.filter((call) => call.url.pathname === "/api/incidents").at(-1);
      expect(Object.fromEntries(last?.url.searchParams ?? [])).toMatchObject({ status: "open,in_progress", severity: "critical", ip: "203.0.113.7" });
    });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(screen.getByLabelText("Adresse IP")).toHaveValue("");
  });

  it("shows an empty state", async () => {
    mockFetch((url) => (url.pathname === "/api/incidents" ? { body: page([]) } : me("reader")(url)));
    renderWithProviders(<IncidentsPage />);
    expect(await screen.findByText("Aucun incident ne correspond aux filtres.")).toBeInTheDocument();
  });
});

describe("rules", () => {
  it("lists rules with their technique and state", async () => {
    mockFetch((url) =>
      url.pathname === "/api/rules"
        ? {
            body: [
              {
                id: "sql-injection",
                definition: { id: "sql-injection", title: "Injection SQL", severity: "high", technique: "T1190", condition: { type: "match" }, description: "Motifs d'injection" },
                sourceYaml: "",
                version: 3,
                updatedAt: "2026-12-16T10:00:00.000Z",
                updatedBy: "admin@example.com",
              },
            ],
          }
        : me("analyst")(url),
    );
    renderWithProviders(<RulesPage />);
    expect(await screen.findByRole("link", { name: "Injection SQL" })).toHaveAttribute("href", "/rules/sql-injection");
    expect(screen.getByRole("link", { name: "T1190" })).toHaveAttribute("href", "https://attack.mitre.org/techniques/T1190/");
    expect(screen.getByText("Correspondance")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText(/par admin@example.com/)).toBeInTheDocument();
  });
});

describe("simulator", () => {
  it("launches a scenario with the chosen variant", async () => {
    const calls = mockFetch((url, init) => {
      if (url.pathname === "/api/simulator/scenarios") {
        return { body: [{ id: "brute-force", title: "Brute force", technique: "T1110", tactic: "Credential Access", description: "Rafale", variants: ["ssh", "web", "slow"] }] };
      }
      if (url.pathname === "/api/simulator/runs") return { body: [] };
      if (url.pathname === "/api/simulator/scenarios/brute-force/run" && init.method === "POST") {
        return { status: 201, body: { run_id: "r", scenario: "brute-force", technique: "T1110", variant: "web", attacker_ip: "203.0.113.9", lines: 30, started_at: "2026-12-16T10:00:00Z" } };
      }
      if (url.pathname === "/api/simulator/traffic/benign") return { status: 201, body: { lines: 1200 } };
      return me("analyst")(url);
    });
    renderWithProviders(<SimulatorPage />);
    const card = await screen.findByTestId("scenario-brute-force");
    await userEvent.selectOptions(within(card).getByLabelText("Variante"), "web");
    await userEvent.click(within(card).getByRole("button", { name: "Lancer le scénario Brute force" }));
    expect(await within(card).findByRole("status")).toHaveTextContent("30 lignes écrites depuis 203.0.113.9");
    const run = calls.find((call) => call.url.pathname.endsWith("/run"));
    expect(JSON.parse(String(run?.init.body))).toEqual({ variant: "web" });

    // A fixed attacker address groups several scenarios into one incident; only RFC 5737 ranges are accepted.
    await userEvent.type(screen.getByLabelText("Adresse de l'attaquant (facultative)"), "10.0.0.1");
    expect(screen.getByText(/Adresse refusée/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Adresse de l'attaquant (facultative)"));
    await userEvent.type(screen.getByLabelText("Adresse de l'attaquant (facultative)"), "203.0.113.66");
    await userEvent.click(within(card).getByRole("button", { name: "Lancer le scénario Brute force" }));
    await waitFor(() => expect(calls.filter((call) => call.url.pathname.endsWith("/run"))).toHaveLength(2));
    const second = calls.filter((call) => call.url.pathname.endsWith("/run"))[1];
    expect(JSON.parse(String(second?.init.body))).toEqual({ variant: "web", attacker_ip: "203.0.113.66" });
    expect(screen.getByText("Aucun scénario lancé depuis le démarrage du simulateur.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Générer 30 min de trafic légitime" }));
    expect(await screen.findByText("1200 lignes de trafic légitime écrites.")).toBeInTheDocument();
  });
});

describe("administration", () => {
  it("manages users, agent keys and shows the audit log", async () => {
    const calls = mockFetch((url, init) => {
      if (url.pathname === "/api/admin/users" && init.method === "POST") return { status: 201, body: {} };
      if (url.pathname === "/api/admin/users") {
        return {
          body: [
            { ...users.admin, disabled: false, createdAt: "2026-12-16T10:00:00Z", lastLoginAt: "2026-12-16T11:00:00Z" },
            { ...users.reader, disabled: false, createdAt: "2026-12-16T10:00:00Z", lastLoginAt: null },
          ],
        };
      }
      if (url.pathname.startsWith("/api/admin/users/")) return { body: {} };
      if (url.pathname === "/api/admin/agent-keys" && init.method === "POST") {
        return { status: 201, body: { id: "k2", name: "web-02", prefix: "zzzz9999", createdAt: "", lastUsedAt: null, revokedAt: null, key: `snt_zzzz9999_${"y".repeat(43)}` } };
      }
      if (url.pathname === "/api/admin/agent-keys") return { body: [{ id: "k1", name: "web-01", prefix: "abcd1234", createdAt: "2026-12-16T10:00:00Z", lastUsedAt: null, revokedAt: null }] };
      if (url.pathname === "/api/admin/agent-keys/k1" && init.method === "DELETE") return { status: 204 };
      if (url.pathname === "/api/admin/audit") {
        return { body: page([{ id: "1", at: "2026-12-16T10:00:00Z", actorEmail: "admin@example.com", action: "rule.updated", targetType: "rule", targetId: "brute-force", details: { version: 2 } }]) };
      }
      return me("admin")(url);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(<AdminPage />);

    expect(await screen.findByText("Règle modifiée")).toBeInTheDocument();
    expect(await screen.findByLabelText("Rôle de Admin")).toBeDisabled(); // cannot demote yourself
    await userEvent.selectOptions(screen.getByLabelText("Rôle de Lecteur"), "analyst");
    await waitFor(() => expect(calls.some((c) => c.init.method === "PATCH" && c.url.pathname === "/api/admin/users/u-reader")).toBe(true));

    await userEvent.type(screen.getByLabelText("Adresse e-mail"), "nouvel@example.com");
    await userEvent.type(screen.getByLabelText("Nom affiché"), "Nouvel analyste");
    await userEvent.type(screen.getByLabelText("Mot de passe (12 caractères min.)"), "Mot-de-passe-solide-2026");
    await userEvent.selectOptions(screen.getByLabelText("Rôle"), "analyst");
    await userEvent.click(screen.getByRole("button", { name: "Créer" }));
    await waitFor(() => expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/admin/users")).toBe(true));

    expect(screen.getByText("snt_abcd1234_…")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Nom de l'agent"), "web-02");
    await userEvent.click(screen.getByRole("button", { name: "Générer une clé" }));
    expect(await screen.findByTestId("one-time-key")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "J'ai copié la clé" }));
    expect(screen.queryByTestId("one-time-key")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Révoquer la clé web-01" }));
    await waitFor(() => expect(calls.some((c) => c.init.method === "DELETE")).toBe(true));
  });
});
