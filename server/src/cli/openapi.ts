/** Writes docs/api/openapi.yaml from the zod schemas. `--check` fails if the committed file is outdated. */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { buildOpenApi } from "../http/openapi.js";

const target = fileURLToPath(new URL("../../../docs/api/openapi.yaml", import.meta.url));
const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
const content = `# Généré par \`npm run openapi\` (server/src/http/openapi.ts). Ne pas modifier à la main.\n${stringify(buildOpenApi(pkg.version).document, { lineWidth: 0 })}`;

if (process.argv.includes("--check")) {
  const current = await readFile(target, "utf8").catch(() => "");
  if (current !== content) {
    console.error("docs/api/openapi.yaml n'est pas à jour : lancez `npm run openapi`.");
    process.exit(1);
  }
  console.log("docs/api/openapi.yaml est à jour.");
} else {
  await writeFile(target, content);
  console.log(`écrit : ${target}`);
}
