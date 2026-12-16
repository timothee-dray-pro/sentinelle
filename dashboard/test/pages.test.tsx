import { QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { AlertDetailPage } from "../src/pages/AlertDetailPage";
import { IncidentDetailPage } from "../src/pages/IncidentDetailPage";
import { LoginPage } from "../src/pages/LoginPage";
import { localSyntaxErrors, RuleEditor } from "../src/pages/RuleEditorPage";
import { alert, incident, mockFetch, renderWithProviders, users } from "./utils";

const unauthenticated = (url: URL) => (url.pathname === "/api/auth/me" ? { status: 401, body: { error: "non authentifié" } } : undefined);
const signedIn = (user: keyof typeof users) => (url: URL) => (url.pathname === "/api/auth/me" ? { body: { user: users[user] } } : undefined);

describe("login page", () => {
  it("signs in and leaves the login page", async () => {
    const calls = mockFetch((url, init) => {
      if (url.pathname === "/api/auth/login" && init.method === "POST") return { body: { user: users.analyst } };
      return unauthenticated(url);
    });
    renderWithProviders(<LoginPage />, { route: "/login", path: "/login" });
    await userEvent.type(screen.getByLabelText("Adresse e-mail"), "analyste@example.com");
    await userEvent.type(screen.getByLabelText("Mot de passe"), "un-mot-de-passe-de-test");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Connexion" })).not.toBeInTheDocument());
    const login = calls.find((call) => call.url.pathname === "/api/auth/login");
    expect(JSON.parse(String(login?.init.body))).toEqual({ email: "analyste@example.com", password: "un-mot-de-passe-de-test" });
  });

  it.each([
    [401, "Adresse e-mail ou mot de passe incorrect."],
    [429, "Trop de tentatives. Réessayez dans quelques minutes."],
    [500, "Connexion impossible. Le serveur est-il démarré ?"],
  ])("explains a %s answer", async (status, message) => {
    mockFetch((url) => (url.pathname === "/api/auth/login" ? { status, body: { error: "x" } } : unauthenticated(url)));
    renderWithProviders(<LoginPage />, { route: "/login", path: "/login" });
    await userEvent.type(screen.getByLabelText("Adresse e-mail"), "a@example.com");
    await userEvent.type(screen.getByLabelText("Mot de passe"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("toggles dark mode and remembers it", async () => {
    mockFetch(unauthenticated);
    renderWithProviders(<LoginPage />, { route: "/login", path: "/login" });
    await userEvent.click(screen.getByRole("button", { name: "Activer le mode sombre" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("sentinelle.theme")).toBe("dark");
    expect(screen.getByRole("button", { name: "Activer le mode clair" })).toBeInTheDocument();
  });
});

describe("application shell", () => {
  it("sends anonymous visitors to the login page", async () => {
    mockFetch(unauthenticated);
    window.history.pushState({}, "", "/incidents");
    render(<App client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} />);
    expect(await screen.findByRole("heading", { name: "Connexion" })).toBeInTheDocument();
  });

  it("only shows the pages allowed by the role", async () => {
    mockFetch(signedIn("reader"));
    window.history.pushState({}, "", "/admin");
    render(<App client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("réservée au rôle Administrateur");
    const nav = screen.getAllByRole("navigation", { name: "Navigation principale" })[0];
    expect(nav).toHaveTextContent("Incidents");
    expect(nav).not.toHaveTextContent("Administration");
    expect(nav).not.toHaveTextContent("Règles");
  });
});

describe("alert detail", () => {
  it("shows the MITRE link, the score breakdown and escaped source events", async () => {
    mockFetch((url) => {
      if (url.pathname === "/api/alerts/a-1") {
        return {
          body: {
            alert: alert({ technique: "T1110.003", scoreBreakdown: { severity: 60, occurrences: 5, reputation: 7, total: 72 }, score: 72 }),
            incident: incident(),
            rule: { id: "password-spraying", title: "x", severity: "high", technique: "T1110.003", condition: { type: "distinct" }, threshold: 10, window: 300, version: 2 },
            events: [
              {
                id: "e1",
                timestamp: "2026-12-16T10:00:00.000Z",
                source: "web",
                host: "web-01",
                ip: "203.0.113.7",
                user: null,
                action: "http_request",
                status: "200",
                path: "/",
                raw: '<script>alert("xss")</script>',
                meta: {},
                receivedAt: "2026-12-16T10:00:01.000Z",
              },
            ],
          },
        };
      }
      return signedIn("analyst")(url);
    });
    renderWithProviders(<AlertDetailPage />, { route: "/alerts/a-1", path: "/alerts/:id" });
    const mitre = await screen.findByRole("link", { name: /T1110\.003 · Password Spraying/ });
    expect(mitre).toHaveAttribute("href", "https://attack.mitre.org/techniques/T1110/003/");
    expect(mitre).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("heading", { name: "Score détaillé : 72 / 100" })).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: /Réputation de l'IP/ }).closest("tr")).toHaveTextContent("+7");
    expect(screen.getByText('<script>alert("xss")</script>')).toBeInTheDocument();
    expect(document.querySelectorAll("script")).toHaveLength(0);
    expect(screen.getByText(/type distinct · seuil 10 · fenêtre 300 s/)).toBeInTheDocument();
  });
});

describe("incident detail", () => {
  it("lets an analyst change the status with an audit comment", async () => {
    let current = incident();
    const calls = mockFetch((url, init) => {
      if (url.pathname === "/api/incidents/i-1" && init.method === "PATCH") {
        current = { ...current, status: "in_progress" };
        return { body: current };
      }
      if (url.pathname === "/api/incidents/i-1") return { body: { incident: current, alerts: [alert()] } };
      return signedIn("analyst")(url);
    });
    renderWithProviders(<IncidentDetailPage />, { route: "/incidents/i-1", path: "/incidents/:id" });
    expect(await screen.findByRole("heading", { name: "1 alerte regroupée" })).toBeInTheDocument();
    const apply = screen.getByRole("button", { name: "Appliquer" });
    expect(apply).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText("Nouveau statut"), "in_progress");
    await userEvent.type(screen.getByLabelText("Commentaire (journal d'audit)"), "pris en charge");
    await userEvent.click(apply);
    expect(await screen.findByText("Statut mis à jour.")).toBeInTheDocument();
    const patch = calls.find((call) => call.init.method === "PATCH");
    expect(JSON.parse(String(patch?.init.body))).toEqual({ status: "in_progress", comment: "pris en charge" });
  });

  it("is read-only for readers", async () => {
    mockFetch((url) => (url.pathname === "/api/incidents/i-1" ? { body: { incident: incident(), alerts: [alert()] } } : signedIn("reader")(url)));
    renderWithProviders(<IncidentDetailPage />, { route: "/incidents/i-1", path: "/incidents/:id" });
    expect(await screen.findByText("Le rôle Lecteur ne permet pas de modifier le statut.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Appliquer" })).not.toBeInTheDocument();
  });
});

describe("rule editor", () => {
  const yaml = "id: demo\ntitle: Démo\nseverity: high\n";

  it("reports YAML syntax errors with their line locally", () => {
    expect(localSyntaxErrors(yaml)).toEqual([]);
    const errors = localSyntaxErrors("id: demo\ncondition: [unclosed\n");
    expect(errors[0]?.line).toBeGreaterThanOrEqual(2);
  });

  it("validates against the server schema while typing and saves", async () => {
    const calls = mockFetch((url, init) => {
      if (url.pathname === "/api/rules/validate") {
        const body = JSON.parse(String(init.body)) as { yaml: string };
        return body.yaml.includes("severity: extreme")
          ? { body: { valid: false, errors: [{ path: "severity", message: "valeur attendue : low, medium, high, critical", line: 3 }] } }
          : { body: { valid: true, errors: [] } };
      }
      if (url.pathname === "/api/rules/demo" && init.method === "PUT") return { body: { id: "demo", definition: {}, sourceYaml: yaml, version: 2, updatedAt: "", updatedBy: null } };
      return signedIn("admin")(url);
    });
    renderWithProviders(<RuleEditor initial={yaml} ruleId="demo" canSave />);
    expect(await screen.findByTestId("rule-valid")).toBeInTheDocument();
    const editor = screen.getByLabelText(/Source YAML/);
    await userEvent.clear(editor);
    await userEvent.type(editor, "id: demo\ntitle: Démo\nseverity: extreme");
    expect(await screen.findByTestId("rule-errors")).toHaveTextContent("ligne 3 · severity");
    expect(screen.getByRole("button", { name: "Enregistrer et recharger" })).toBeDisabled();
    await userEvent.type(editor, "{Backspace}".repeat(7) + "critical");
    expect(await screen.findByTestId("rule-valid")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Enregistrer et recharger" }));
    await waitFor(() => expect(calls.some((call) => call.init.method === "PUT")).toBe(true));
  });

  it("is read-only without the admin role", async () => {
    mockFetch((url) => (url.pathname === "/api/rules/validate" ? { body: { valid: true, errors: [] } } : signedIn("analyst")(url)));
    renderWithProviders(<RuleEditor initial={yaml} ruleId="demo" canSave={false} />);
    expect(screen.getByLabelText(/lecture seule/)).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Enregistrer et recharger" })).not.toBeInTheDocument();
    expect(await screen.findByTestId("rule-valid")).toBeInTheDocument();
  });
});
