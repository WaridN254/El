# Elearn on Render for testing

[Create the Elearn Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/WaridN254/El) from the `main` branch of `WaridN254/El`. Select a Render workspace with a free Postgres and a free Key Value slot available. Review the plan before deploying. The Blueprint defines six free web services, one free PostgreSQL database, and one free Key Value instance in Frankfurt.

Render asks for `BOOTSTRAP_OPERATOR_EMAIL`. Enter the email address you want to use to sign in as the platform operator. Elearn applies the SQL migrations and seeds its default roles, entitlements, and plans on the new database. Render generates the operator password. Retrieve it under **Environment** on **elearn-warid-test-console-api**, sign in on **elearn-warid-test-console**, and change it there.

The test database starts fresh. Enter any required provider credentials through their normal settings. For OTP and invitations, configure **Brevo → API** under the system console's email settings with your Brevo API key and an approved sender. Render's free web services block common outbound SMTP ports. File upload tests that require S3 and tests of paid providers also need their own test credentials. The admin service uses the Pesapal sandbox for new test settings.

## Test a school from the landing page

1. Open the assigned URL for **elearn-warid-test-admin**. The Elearn landing page and school owner signup are on this service.
2. Use the school selected by `STOREFRONT_ALIAS_TENANT` in the Blueprint. The test deployment selects `lolox` and routes its storefront through **elearn-warid-test-storefront**.
3. Finish onboarding and publish the school homepage in Academy Admin. Use **Visit Site** to open the assigned Render address and test learner signup and course access there.

The Blueprint provisions one shared Render storefront address plus one **school-named storefront** service (`lolox` → `https://lolox.onrender.com`). A school's public address is `<slug>.onrender.com`.

## Give a school its own subdomain

Render builds a web service's hostname from its service name, so a service named after a school's slug serves that school at `https://<slug>.onrender.com`. No custom domain is needed.

To add a school:

1. Sign up the school in Academy Admin and note its **slug** (Settings → Organisation). The slug must be lowercase letters, numbers and hyphens, and must not be a reserved subdomain (`www`, `admin`, `api`, `console`, `api-console`, `api-admin`, `assets`).
2. Add a service for it — either in the Render Dashboard (**New → Web Service**, Free plan) or by adding a block to `render.yaml` next to the `lolox` service and pushing:
   - **Name:** exactly the school slug (this becomes the hostname)
   - **Build command:** `bash deploy/render/service.sh build web`
   - **Start command:** `bash deploy/render/service.sh start web`
   - **Env vars:** `NEXT_TELEMETRY_DISABLED=1`, `NEXT_PUBLIC_ROOT_DOMAIN=onrender.com`, `ELEARN_API_ORIGIN` = the learner API's `RENDER_EXTERNAL_URL`, `NEXT_PUBLIC_PLATFORM_URL` = the admin service's `RENDER_EXTERNAL_URL`
3. Wait for the first deploy, then open `https://<slug>.onrender.com`.

The storefront classifies the hostname as a subdomain of `ROOT_DOMAIN`, asks learner-api to resolve it, and learner-api falls back to the tenant slug — so the service name and the tenant slug are the only two things that must match. Academy Admin's **Visit Site** link already points at `https://<slug>.onrender.com` for every school except the alias tenant.

Each storefront service is a separate free instance sharing the workspace's 750 monthly instance hours, and spins down after 15 minutes without traffic.

The shared `elearn-warid-test-storefront` address keeps serving the `STOREFRONT_ALIAS_TENANT` school (`lolox`) through the alias written by `deploy/render/storefront-alias.ts`. To retire the shared address and make the school-named URL the only one, remove the `STOREFRONT_ALIAS_*` / `NEXT_PUBLIC_STOREFRONT_ALIAS_*` env vars from the Blueprint and reset that school's `tenant_domains` row to `<slug>.onrender.com`.

To give each school its own address **on a domain you own** instead, connect a domain with wildcard DNS and TLS, then update the tenant root domain and rebuild the frontends.

Free web services sleep after inactivity and share a monthly allowance. Free Postgres expires after 30 days, and free Key Value data is cleared when the instance restarts. [Render free plan limits](https://render.com/docs/free)
