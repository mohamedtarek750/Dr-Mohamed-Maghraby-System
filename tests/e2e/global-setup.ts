import { execSync } from "node:child_process";

/** Creates dedicated e2e staff users (known password, no forced change) in the target database. */
export default function globalSetup() {
  execSync("npx tsx tests/e2e/seed-e2e.ts", { stdio: "inherit", env: process.env });
}
