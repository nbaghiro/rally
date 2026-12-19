// Writes packages/rules/src/smoke.json, the expected output of the rules smoke run that the Node,
// workerd and app tests compare against. Run it only after a deliberate change to the rules, and
// review the diff: a frozen generator version must never change its output.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { smoke } from "@rally/rules/smoke";

const ROOT = join(import.meta.dirname, "..");
const file = join(ROOT, "packages/rules/src/smoke.json");

writeFileSync(file, `${JSON.stringify(smoke(), null, 4)}\n`);
execFileSync("pnpm", ["exec", "prettier", "--write", file], { cwd: ROOT, stdio: "inherit" });
