import { setPlatformEmailRouting } from "@open-mtlms/db/email-delivery";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { createSesClientGetter, watchIntegrationSettings } from "@open-mtlms/db/platform-integrations";
import config from "./index";
import { db, pool } from "../db/connection";
import logger from "../utils/logger";

export const getSesClient = createSesClientGetter(config, (options) => new SESv2Client(options));

export function startPlatformIntegrations(): Promise<void> {
  const defaults = {
    AWS_SES_REGION: config.AWS_SES_REGION,
    AWS_SES_ACCESS_KEY: config.AWS_SES_ACCESS_KEY,
    AWS_SES_SECRET_KEY: config.AWS_SES_SECRET_KEY,
    SES_FROM_EMAIL: config.SES_FROM_EMAIL,
  };

  return watchIntegrationSettings({
    load: () => db.selectFrom("platform_integrations").where("provider", "in", ["email", "email_delivery"])
      .select(["provider", "settings_ciphertext"]).execute(),
    secret: config.CREDENTIALS_ENCRYPTION_KEY,
    apply: ({ email, email_delivery }) => {
      setPlatformEmailRouting(email_delivery?.routing, pool);
      Object.assign(config, defaults, email && {
        AWS_SES_REGION: email.region,
        AWS_SES_ACCESS_KEY: email.accessKeyId,
        AWS_SES_SECRET_KEY: email.secretAccessKey,
        SES_FROM_EMAIL: email.fromEmail,
      });
    },
    onError: () => logger.warn("Could not refresh platform integration settings"),
  });
}
