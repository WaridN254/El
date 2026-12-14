import { randomUUID } from "node:crypto";
import pg from "pg";

async function startExistingTrial() {
  const { DATABASE_URL, EXISTING_SCHOOL_TRIAL_SLUG: slug } = process.env;
  if (!DATABASE_URL || !slug) throw new Error("Set DATABASE_URL and EXISTING_SCHOOL_TRIAL_SLUG.");

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const { rows: [tenant] } = await client.query<{ id: string }>(
      "SELECT id FROM tenants WHERE slug = $1 AND status = 'ACTIVE'",
      [slug],
    );
    if (!tenant) throw new Error(`Active school '${slug}' was not found.`);

    await client.query("SELECT pg_advisory_xact_lock(hashtext('subscription_billing'), hashtext($1))", [tenant.id]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`tenant-entitlements:${tenant.id}`]);

    const priorTrial = await client.query(
      `SELECT 1 FROM subscription_events WHERE tenant_id = $1 AND event_type = 'TRIAL_STARTED'`,
      [tenant.id],
    );
    if (priorTrial.rowCount) {
      await client.query("COMMIT");
      console.log(`Existing school trial already recorded for ${slug}.`);
      return;
    }

    const current = await client.query<{ id: string; eligible: boolean }>(
      `SELECT id,
         (status = 'ACTIVE' AND billing_provider_name = 'FREE'
           AND billing_provider_id IS NULL AND external_subscription_id IS NULL
           AND original_price = 0 AND price_snapshot = 0 AND cancelled_at IS NULL
           AND current_period_end > statement_timestamp()) AS eligible
       FROM subscriptions
       WHERE tenant_id = $1 AND status IN ('ACTIVE', 'TRIALING', 'PAST_DUE', 'PENDING')`,
      [tenant.id],
    );
    const [subscription] = current.rows;
    if (current.rows.length !== 1 || !subscription?.eligible) {
      throw new Error(`School '${slug}' does not have one eligible active free subscription.`);
    }

    // Keep the same subscription ID so its plan version and entitlement links carry forward.
    const { rows: [trial] } = await client.query<{ end_iso: string }>(
      `WITH previous AS (
         SELECT current_period_start, current_period_end FROM subscriptions WHERE id = $1
       ), trial AS (
         UPDATE subscriptions SET status = 'TRIALING',
           current_period_start = statement_timestamp(),
           current_period_end = statement_timestamp() + interval '336 hours',
           updated_at = statement_timestamp()
         WHERE id = $1
         RETURNING current_period_end
       )
       INSERT INTO subscription_events (id, subscription_id, tenant_id, event_type, event_source, metadata)
       SELECT $2, $1, $3, 'TRIAL_STARTED', 'SYSTEM', jsonb_build_object(
         'previous_period_start', previous.current_period_start,
         'previous_period_end', previous.current_period_end,
         'trial_ends_at', trial.current_period_end,
         'reason', 'Trial granted to an existing school'
       ) FROM previous, trial
       RETURNING to_char((metadata->>'trial_ends_at')::timestamp, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS end_iso`,
      [subscription.id, randomUUID(), tenant.id],
    );
    await client.query("COMMIT");
    console.log(`Started a 14-day trial for ${slug}; trial ends ${trial.end_iso}.`);
  } finally {
    // Ending the dedicated connection also rolls back any unfinished transaction.
    await client.end();
  }
}

startExistingTrial().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not start the existing school trial.");
  process.exitCode = 1;
});
