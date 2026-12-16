import { describe, expect, it } from "vitest";
import { loadRule, run, web } from "../helpers.js";

const rule = await loadRule("sql-injection");
const fires = (path: string) => run(rule, [web(path)]).length === 1;

describe("rule sql-injection (T1190)", () => {
  it.each([
    "/search?q=%27%20OR%20%271%27%3D%271",
    "/search?q=' or 1=1-- ",
    "/produits?id=admin%27--",
    "/produits?id=1+UNION+SELECT+username%2C+password+FROM+users",
    "/api/orders?sort=1%27%20AND%20SLEEP(5)--%20-",
    "/api/orders?sort=1' AND benchmark(5000000,md5(1))%23",
    "/compte/factures?annee=1%3B%20DROP%20TABLE%20orders",
    "/search?q=1%2527%2520OR%25201%253D1", // double encoding
    "/search?q=1 UNION/**/SELECT null",
  ])("triggers on %s", (path) => {
    expect(fires(path)).toBe(true);
  });

  it.each([
    "/recherche?q=l%27or+blanc",
    "/recherche?q=O%27Neill+veste",
    "/blog/2026/12/retour-sur-l-annee--partie-1",
    "/recherche?q=union+des+commer%C3%A7ants",
    "/produits/482",
  ])("does not trigger on legitimate %s", (path) => {
    expect(fires(path)).toBe(false);
  });

  it("edge case: the apostrophe alone is not enough, the comparison makes it an injection", () => {
    expect(fires("/recherche?q=l%27or+blanc")).toBe(false);
    expect(fires("/recherche?q=l%27or+blanc%3D1")).toBe(true);
  });

  it("only looks at web events", () => {
    expect(run(rule, [web("/search?q=' or 1=1", { source: "app" })])).toHaveLength(0);
  });

  it("survives malformed percent-encoding", () => {
    expect(fires("/search?q=%E0%A4%A' or 'a'='a")).toBe(true);
  });
});
