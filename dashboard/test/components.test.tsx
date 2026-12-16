import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { LiveFeed, mergeAlerts } from "../src/components/LiveFeed";
import { Pagination, ScoreMeter, SeverityBadge, StatusBadge } from "../src/components/ui";
import { OneTimeKey } from "../src/pages/AdminPage";
import type { FeedItem } from "../src/realtime/realtime";
import { alert } from "./utils";

describe("badges", () => {
  it("label severity and status with text, not color alone", () => {
    render(
      <>
        <SeverityBadge severity="critical" />
        <StatusBadge status="false_positive" />
        <ScoreMeter score={87} />
      </>,
    );
    expect(screen.getByText("Critique")).toBeInTheDocument();
    expect(screen.getByText("Faux positif")).toBeInTheDocument();
    expect(screen.getByTitle("Score 87 sur 100")).toHaveTextContent("87");
  });

  it("paginates", async () => {
    const onPage = vi.fn();
    render(<Pagination page={1} total={45} limit={20} onPage={onPage} />);
    expect(screen.getByText(/Page 1 sur 3/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Précédente" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Suivante" }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});

describe("live feed", () => {
  const fetched = [alert({ id: "old", triggeredAt: "2026-12-16T09:00:00.000Z" })];
  const feed: FeedItem[] = [
    { seq: 3, at: "", type: "alert:update", alert: alert({ id: "old", occurrences: 4, triggeredAt: "2026-12-16T09:00:00.000Z" }) },
    { seq: 2, at: "", type: "alert:new", alert: alert({ id: "new", ruleTitle: "Injection SQL", triggeredAt: "2026-12-16T10:30:00.000Z" }) },
  ];

  it("merges pushed alerts with fetched ones, newest first, without duplicates", () => {
    const rows = mergeAlerts(feed, fetched);
    expect(rows.map((row) => [row.alert.id, row.live])).toEqual([
      ["new", true],
      ["old", false],
    ]);
    expect(rows[1]?.alert.occurrences).toBe(4);
  });

  it("flags new alerts and renders log-derived text as text", () => {
    const hostile = alert({ id: "x", ruleTitle: "<img src=x onerror=alert(1)>", triggeredAt: "2026-12-16T11:00:00.000Z" });
    render(
      <MemoryRouter>
        <LiveFeed feed={[{ seq: 9, at: "", type: "alert:new", alert: hostile }, ...feed]} fetched={fetched} />
      </MemoryRouter>,
    );
    const items = within(screen.getByTestId("live-feed")).getAllByRole("link");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img")).toBeNull();
    expect(items[0]).toHaveAttribute("href", "/alerts/x");
    expect(within(items[0] as HTMLElement).getByText("Nouveau")).toBeInTheDocument();
  });

  it("shows an empty state", () => {
    render(
      <MemoryRouter>
        <LiveFeed feed={[]} fetched={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Aucune alerte pour le moment/)).toBeInTheDocument();
  });
});

describe("one-time agent key", () => {
  it("shows the key once, copies it and lets the admin dismiss it", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const onClose = vi.fn();
    const key = "snt_abcd1234_" + "x".repeat(43);
    render(
      <OneTimeKey created={{ id: "k", name: "web-01", prefix: "abcd1234", createdAt: "", lastUsedAt: null, revokedAt: null, key }} onClose={onClose} />,
    );
    expect(screen.getByRole("alertdialog")).toHaveTextContent("ne sera plus jamais affichée");
    expect(screen.getByLabelText("Clé d'agent")).toHaveValue(key);
    await user.click(screen.getByRole("button", { name: "Copier" }));
    expect(writeText).toHaveBeenCalledWith(key);
    expect(screen.getByRole("button", { name: "Copiée" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "J'ai copié la clé" }));
    expect(onClose).toHaveBeenCalled();
  });
});
