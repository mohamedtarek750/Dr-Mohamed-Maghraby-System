// Runs before `next build`: applies migrations and the idempotent seed when a database is configured.
import { execSync } from "node:child_process";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.log("[prebuild] DATABASE_URL not set — skipping migrations and seed.");
  process.exit(0);
}
const run = (cmd) => execSync(cmd, { stdio: "inherit", env: process.env });
run("npx tsx src/server/db/migrate.ts");
run("npx tsx src/server/db/seed.ts");
