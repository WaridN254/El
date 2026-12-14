# Elearn on Render for testing

[Create the Elearn Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/WaridN254/El) from the `main` branch of `WaridN254/El`. Select a Render workspace with a free Postgres and a free Key Value slot available. Review the plan before deploying. The Blueprint defines six free web services, one free PostgreSQL database, and one free Key Value instance in Frankfurt.

Render asks for `BOOTSTRAP_OPERATOR_EMAIL`. Enter the email address you want to use to sign in as the platform operator. Elearn applies the SQL migrations and seeds its default roles, entitlements, and plans on the new database. Render generates the operator password. Retrieve it under **Environment** on **elearn-warid-test-console-api**, sign in on **elearn-warid-test-console**, and change it there.

The test database starts fresh. Enter any required provider credentials through their normal settings. For OTP and invitations, configure **Brevo → API** under the system console's email settings with your Brevo API key and an approved sender. Render's free web services block common outbound SMTP ports. File upload tests that require S3 and tests of paid providers also need their own test credentials. The admin service uses the Pesapal sandbox for new test settings.

## Test a school from the landing page

1. Open the assigned URL for **elearn-warid-test-admin**. The Elearn landing page and school owner signup are on this service.
2. Open the Render details for **elearn-warid-test-storefront** and copy the label before `.onrender.com` from its assigned hostname. Render can append a suffix. When onboarding the school, enter that label as its school name so the generated school slug matches the storefront hostname.
3. Finish onboarding and publish the school homepage in Academy Admin. Visit the assigned storefront URL and test learner signup and course access there.

The Blueprint provisions one Render storefront address for this test. To give each school its own public address, connect a domain you control with wildcard DNS and TLS, then update the tenant root domain and rebuild the frontends.

Free web services sleep after inactivity and share a monthly allowance. Free Postgres expires after 30 days, and free Key Value data is cleared when the instance restarts. [Render free plan limits](https://render.com/docs/free)
