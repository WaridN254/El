import pg from "pg";

async function assignStorefront() {
  const { DATABASE_URL, STOREFRONT_ALIAS_TENANT, STOREFRONT_ALIAS_URL } = process.env;
  if (!DATABASE_URL || !STOREFRONT_ALIAS_TENANT || !STOREFRONT_ALIAS_URL) {
    throw new Error("Set DATABASE_URL, STOREFRONT_ALIAS_TENANT, and STOREFRONT_ALIAS_URL");
  }
  const url = new URL(STOREFRONT_ALIAS_URL);
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.onrender\.com$/.test(url.hostname)) {
    throw new Error("Use the assigned HTTPS Render storefront URL");
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query(
      `UPDATE tenant_domains AS domain
       SET domain_name = $1, updated_at = now()
       FROM tenants AS tenant
       WHERE domain.tenant_id = tenant.id AND tenant.slug = $2
         AND domain.domain_type = 'SUBDOMAIN' AND domain.status = 'ACTIVE'
         AND domain.domain_name = $3 AND domain.domain_name <> $1`,
      [url.hostname, STOREFRONT_ALIAS_TENANT, `${STOREFRONT_ALIAS_TENANT}.onrender.com`],
    );
    if (result.rowCount) console.log("Assigned the Render storefront to the configured school.");
  } finally {
    await client.end();
  }
}

assignStorefront().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not assign the Render storefront");
  process.exitCode = 1;
});
