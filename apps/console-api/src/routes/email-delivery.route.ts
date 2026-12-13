import { Router } from "express";
import { sql } from "kysely";
import { z } from "zod";
import {
  EmailDeliveryError,
  sendViaEmailProvider,
  verifyEmailProvider,
  type EmailDeliverySettings,
  type EmailProviderConfig,
  type EmailProviderSettings,
} from "@open-mtlms/db/email-delivery";
import { openIntegration, sealIntegration } from "@open-mtlms/db/platform-integrations";
import config from "../config";
import { db } from "../db/connection";
import { BadRequestError } from "../errors/bad-request.error";
import { ConflictError } from "../errors/conflict-custom.error";
import { asyncHandler } from "../utils/asynchandler";
import { HttpSuccessStatus, sendSuccessResponse } from "../utils/response.util";

const key = "email_delivery";
const encryptionKey = config.CREDENTIALS_ENCRYPTION_KEY;
const providerName = z.enum(["ses", "resend", "brevo", "smtp"]);
const secret = z.string().trim().min(1).max(4096);
const address = z.string().trim().email().max(254);
const sender = {
  fromEmail: address,
  fromName: z
    .string()
    .trim()
    .max(128)
    .regex(/^[^\r\n]*$/)
    .optional(),
};
const smtpCredentials = {
  username: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(4096),
};
const standardProviders = z.discriminatedUnion("provider", [
  z
    .object({
      ...sender,
      provider: z.literal("ses"),
      region: z
        .string()
        .trim()
        .regex(/^[a-z]{2}(?:-[a-z]+)+-\d+$/),
      accessKeyId: z
        .string()
        .trim()
        .regex(/^[A-Z0-9]{16,128}$/),
      secretAccessKey: secret,
    })
    .strict(),
  z.object({ ...sender, provider: z.literal("resend"), apiKey: secret }).strict(),
  z
    .object({
      ...sender,
      provider: z.literal("smtp"),
      host: z
        .string()
        .trim()
        .toLowerCase()
        .max(253)
        .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/),
      port: z.union([z.literal(25), z.literal(465), z.literal(587), z.literal(2525)]),
      encryption: z.enum(["tls", "starttls"]),
      ...smtpCredentials,
    })
    .strict(),
]);
const providerConfig = z.union([
  standardProviders,
  z
    .object({
      ...sender,
      provider: z.literal("brevo"),
      transport: z.literal("api").optional(),
      apiKey: secret,
    })
    .strict()
    .transform(({ transport: _transport, ...value }) => value),
  z
    .object({
      ...sender,
      ...smtpCredentials,
      provider: z.literal("brevo"),
      transport: z.literal("smtp"),
      host: z.literal("smtp-relay.brevo.com"),
      port: z.literal(587),
      encryption: z.literal("starttls"),
    })
    .strict(),
]);

const legacyDefaults = {
  provider: "ses",
  region: config.AWS_SES_REGION,
  fromEmail: config.SES_FROM_EMAIL,
  fromName: config.SES_FROM_NAME,
  accessKeyId: config.AWS_SES_ACCESS_KEY,
  secretAccessKey: config.AWS_SES_SECRET_KEY,
} as const;

async function readSettings(connection = db) {
  const rows = await connection
    .selectFrom("platform_integrations")
    .select(["provider", "settings_ciphertext"])
    .where("provider", "in", [key, "email"])
    .execute();
  const platform = rows.find((row) => row.provider === key);
  const legacy = rows.find((row) => row.provider === "email");
  const settings: EmailDeliverySettings = platform
    ? openIntegration(key, platform.settings_ciphertext, encryptionKey)
    : { providers: {} };
  const legacyConfig = legacy
    ? { ...legacyDefaults, ...openIntegration("email", legacy.settings_ciphertext, encryptionKey) }
    : legacyDefaults;
  return { settings, legacyConfig, legacySaved: Boolean(legacy) };
}

async function updateSettings<T>(
  change: (state: Awaited<ReturnType<typeof readSettings>>) => T
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext('platform-email-delivery-settings'))`.execute(
      trx
    );
    const state = await readSettings(trx);
    const result = change(state);
    const ciphertext = sealIntegration(key, state.settings, encryptionKey);
    await trx
      .insertInto("platform_integrations")
      .values({ provider: key, settings_ciphertext: ciphertext })
      .onConflict((conflict) =>
        conflict.column("provider").doUpdateSet({
          settings_ciphertext: ciphertext,
          updated_at: new Date(),
        })
      )
      .execute();
    return result;
  });
}

function publicConfig(value: EmailProviderConfig) {
  const { fromEmail, fromName } = value;
  if (value.provider === "ses") return { fromEmail, fromName, region: value.region };
  if (value.provider === "brevo" && "transport" in value) {
    const { host, port, encryption, transport } = value;
    return { fromEmail, fromName, host, port, encryption, transport };
  }
  if (value.provider === "smtp")
    return {
      fromEmail,
      fromName,
      host: value.host,
      port: value.port,
      encryption: value.encryption,
    };
  return { fromEmail, fromName };
}

function sameConfig(
  first: EmailProviderConfig | undefined,
  second: EmailProviderConfig | undefined
) {
  return JSON.stringify(first) === JSON.stringify(second);
}

const router: Router = Router();

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const { settings, legacyConfig, legacySaved } = await readSettings();
    const providers = Object.fromEntries(
      providerName.options.map((name) => {
        const item = settings.providers[name];
        const value = item?.config ?? (name === "ses" ? legacyConfig : undefined);
        const active =
          settings.routing?.primary.provider === name
            ? settings.routing.primary
            : settings.routing?.fallback?.provider === name
              ? settings.routing.fallback
              : undefined;
        return [
          name,
          {
            config: value ? publicConfig(value) : null,
            configured: Boolean(
              item || (name === "ses" && legacyConfig.accessKeyId && legacyConfig.secretAccessKey)
            ),
            saved: Boolean(item),
            enabled: item?.enabled ?? false,
            lastTest: item?.lastTest ?? null,
            checkedAt: item?.checkedAt ?? null,
            verifiedAt: item?.verifiedAt ?? null,
            pendingRoutingUpdate: Boolean(active && !sameConfig(active, value)),
          },
        ];
      })
    );
    sendSuccessResponse({
      res,
      statusCode: HttpSuccessStatus.OK,
      data: {
        providers,
        primary: settings.routing?.primary.provider ?? null,
        fallback: settings.routing?.fallback?.provider ?? null,
        legacySesSource: legacySaved ? "console" : "environment",
      },
    });
  })
);

router.put(
  "/providers/:provider",
  asyncHandler(async (req, res) => {
    const name = providerName.safeParse(req.params.provider);
    if (!name.success) throw new BadRequestError("Unknown email provider.");
    await updateSettings(({ settings, legacyConfig }) => {
      const current = settings.providers[name.data];
      const previous = current?.config ?? (name.data === "ses" ? legacyConfig : undefined);
      const fields = { ...req.body };
      for (const field of ["accessKeyId", "secretAccessKey", "apiKey", "username", "password"]) {
        if (fields[field] === "") delete fields[field];
      }
      const previousTransport = previous && "transport" in previous ? previous.transport : "api";
      const changingBrevoTransport =
        name.data === "brevo" && fields.transport && fields.transport !== previousTransport;
      const base = changingBrevoTransport
        ? { fromEmail: previous?.fromEmail, fromName: previous?.fromName }
        : previous;
      const parsed = providerConfig.safeParse({ ...base, ...fields, provider: name.data });
      if (!parsed.success)
        throw new BadRequestError("Check the provider fields and enter any missing credentials.");
      if (current && sameConfig(current.config, parsed.data)) return;
      settings.providers[name.data] = {
        config: parsed.data,
        enabled: current?.enabled ?? false,
      };
    });
    sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { saved: true } });
  })
);

router.patch(
  "/providers/:provider",
  asyncHandler(async (req, res) => {
    const name = providerName.safeParse(req.params.provider);
    const input = z.object({ enabled: z.boolean() }).strict().safeParse(req.body);
    if (!name.success || !input.success)
      throw new BadRequestError("Choose a provider and set its enabled status.");
    await updateSettings(({ settings }) => {
      const record = settings.providers[name.data];
      if (!record) throw new BadRequestError("Save the provider configuration first.");
      if (
        !input.data.enabled &&
        [settings.routing?.primary.provider, settings.routing?.fallback?.provider].includes(
          name.data
        )
      ) {
        throw new ConflictError("Change delivery routing before disabling this provider.");
      }
      record.enabled = input.data.enabled;
    });
    sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { saved: true } });
  })
);

router.post(
  "/providers/:provider/test",
  asyncHandler(async (req, res) => {
    const name = providerName.safeParse(req.params.provider);
    const input = z
      .object({ recipient: address.optional() })
      .strict()
      .safeParse(req.body ?? {});
    if (!name.success || !input.success)
      throw new BadRequestError("Choose a provider and enter a valid test recipient if sending.");
    const value = await updateSettings(({ settings, legacyConfig }) => {
      if (Date.now() - Date.parse(settings.lastTestStartedAt ?? "") < 5_000) {
        throw new ConflictError("Wait a few seconds before running another test.");
      }
      const current =
        settings.providers[name.data]?.config ?? (name.data === "ses" ? legacyConfig : undefined);
      const parsed = providerConfig.safeParse(current);
      if (!parsed.success)
        throw new BadRequestError("Save valid provider settings before testing.");
      settings.lastTestStartedAt = new Date().toISOString();
      return parsed.data;
    });
    const recipient = input.data.recipient;
    let failure: unknown;
    try {
      if (recipient) {
        await sendViaEmailProvider(value, {
          to: recipient,
          subject: "Email configuration test",
          html: "<p>This test email was sent from the Integrations page.</p>",
          text: "This test email was sent from the Integrations page.",
        });
      } else {
        await verifyEmailProvider(value);
      }
    } catch (error) {
      failure = error;
    }
    await updateSettings(({ settings, legacyConfig }) => {
      const existing = settings.providers[name.data];
      const current = existing?.config ?? (name.data === "ses" ? legacyConfig : undefined);
      const parsed = providerConfig.safeParse(current);
      if (!parsed.success || !sameConfig(parsed.data, value)) {
        throw new ConflictError("Settings changed during the test. Test the updated settings.");
      }
      const record: EmailProviderSettings = existing ?? { enabled: false, config: value };
      const at = new Date().toISOString();
      record.lastTest = failure ? "failed" : recipient ? "accepted" : "checked";
      if (!failure && recipient) record.verifiedAt = at;
      if (!failure && !recipient) record.checkedAt = at;
      settings.providers[name.data] = record;
    });
    if (failure) {
      throw new BadRequestError(
        failure instanceof EmailDeliveryError ? failure.message : "The provider test failed."
      );
    }
    sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { tested: true } });
  })
);

router.put(
  "/routing",
  asyncHandler(async (req, res) => {
    const input = z
      .object({ primary: providerName.nullable(), fallback: providerName.nullable() })
      .strict()
      .safeParse(req.body);
    if (!input.success)
      throw new BadRequestError("Choose the primary and optional fallback provider.");
    const { primary, fallback } = input.data;
    if (fallback && (!primary || primary === fallback)) {
      throw new BadRequestError("A fallback must be different from the selected primary provider.");
    }
    await updateSettings(({ settings }) => {
      if (!primary) {
        delete settings.routing;
        return;
      }
      const main = settings.providers[primary];
      const backup = fallback ? settings.providers[fallback] : undefined;
      if (
        !main?.enabled ||
        !main.verifiedAt ||
        (fallback && (!backup?.enabled || !backup.verifiedAt))
      ) {
        throw new BadRequestError(
          "Enable each provider and send a successful test email before applying routing."
        );
      }
      if (backup && main.config.fromEmail.toLowerCase() !== backup.config.fromEmail.toLowerCase()) {
        throw new BadRequestError("The primary and fallback must use the same sender email.");
      }
      settings.routing = { primary: main.config, ...(backup && { fallback: backup.config }) };
    });
    sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { saved: true } });
  })
);

export default router;
