// Kör testerna i tests/ med Nodes inbyggda testverktyg. TypeScript och sökvägarna "@/" löses med jiti.
//   npm test                 alla tester
//   npm test -- tests/x.ts   bara de angivna filerna
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const given = process.argv.slice(2);
const files = given.length ? given : readdirSync(path.join(root, "tests")).filter((f) => f.endsWith(".test.ts")).sort().map((f) => path.join("tests", f));
const res = spawnSync(process.execPath, ["--import", "jiti/register", "--test", "--test-concurrency=1", ...files], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, JITI_ALIAS: JSON.stringify({ "@/": `${root}/` }) },
});
process.exit(res.status ?? 1);
