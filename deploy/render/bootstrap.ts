import { execFileSync } from "node:child_process";
import pg from "pg";

function runConsoleTask(task: "seed" | "bootstrap:operator") {
  execFileSync("bash", ["-c", 'exec corepack pnpm --filter @open-mtlms/console-api run "$1"', "bootstrap", task], {
    stdio: "inherit",
  });
}

async function bootstrap() {
  const { DATABASE_URL, BOOTSTRAP_OPERATOR_EMAIL, BOOTSTRAP_OPERATOR_PASSWORD } = process.env;
  if (!DATABASE_URL || !BOOTSTRAP_OPERATOR_EMAIL || !BOOTSTRAP_OPERATOR_PASSWORD) {
    throw new Error("Set DATABASE_URL, BOOTSTRAP_OPERATOR_EMAIL, and BOOTSTRAP_OPERATOR_PASSWORD");
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(727102)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS render_bootstrap (
        task text PRIMARY KEY
      )
    `);
    const { rowCount } = await client.query(
      "SELECT 1 FROM render_bootstrap WHERE task = $1",
      ["initial-catalog"],
    );
    if (rowCount === 0) {
      runConsoleTask("seed");
      await client.query("INSERT INTO render_bootstrap (task) VALUES ($1)", ["initial-catalog"]);
    }
    runConsoleTask("bootstrap:operator");
    await client.query("COMMIT");
  } finally {
    await client.end();
  }
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Elearn bootstrap failed");
  process.exitCode = 1;
});
