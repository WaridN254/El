import { setPlatformEmailRouting } from "@open-mtlms/db/email-delivery";
import { SESv2Client } from "@aws-sdk/client-sesv2";
import { createSesClientGetter, watchIntegrationSettings } from "@open-mtlms/db/platform-integrations";
import config from "./index";
import { db, pool } from "../db/connection";
import logger from "../utils/logger";

export const getSesClient = createSesClientGetter(config, (options) => new SESv2Client(options));

let consoleAiConfigured = false;
export const hasConsoleAiSettings = (): boolean => consoleAiConfigured;

export function startPlatformIntegrations(): Promise<void> {
  const defaults = {
    AWS_SES_REGION: config.AWS_SES_REGION,
    AWS_SES_ACCESS_KEY: config.AWS_SES_ACCESS_KEY,
    AWS_SES_SECRET_KEY: config.AWS_SES_SECRET_KEY,
    SES_FROM_EMAIL: config.SES_FROM_EMAIL,
    legacyFromEmail: config.legacyFromEmail,
    AI_PROVIDER: config.AI_PROVIDER,
    AI_BASE_URL: config.AI_BASE_URL,
    AI_API_KEY: config.AI_API_KEY,
    AI_TEXT_MODEL: config.AI_TEXT_MODEL,
    AI_IMAGE_MODEL: config.AI_IMAGE_MODEL,
  };

  return watchIntegrationSettings({
    load: () => db.selectFrom("platform_integrations")
      .select(["provider", "settings_ciphertext"]).orderBy("provider").execute(),
    secret: config.CREDENTIALS_ENCRYPTION_KEY,
    apply: ({ email, email_delivery, ai }) => {
      setPlatformEmailRouting(email_delivery?.routing, pool);
      consoleAiConfigured = Boolean(ai);
      Object.assign(config, defaults, email && {
        AWS_SES_REGION: email.region,
        AWS_SES_ACCESS_KEY: email.accessKeyId,
        AWS_SES_SECRET_KEY: email.secretAccessKey,
        SES_FROM_EMAIL: email.fromEmail,
        legacyFromEmail: email.fromEmail,
      }, ai && {
        AI_PROVIDER: "openai",
        AI_BASE_URL: ai.baseUrl,
        AI_API_KEY: ai.apiKey,
        AI_TEXT_MODEL: ai.textModel,
        AI_IMAGE_MODEL: "",
      });
    },
    onError: () => logger.warn("Could not refresh platform integration settings"),
  });
}
