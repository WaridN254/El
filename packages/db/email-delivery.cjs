const { createHash } = require("node:crypto");
const { lookup } = require("node:dns").promises;
const { isIP } = require("node:net");
const { SESv2Client, GetAccountCommand, SendEmailCommand } = require("@aws-sdk/client-sesv2");
const ipaddr = require("ipaddr.js");
const nodemailer = require("nodemailer");

const TIMEOUT_MS = 10_000;
let routing;
let attemptStore;

class EmailDeliveryError extends Error {
  constructor(provider, outcome, message) {
    super(message);
    this.name = "EmailDeliveryError";
    this.provider = provider;
    this.outcome = outcome;
  }
}

function setPlatformEmailRouting(next, store) {
  routing = next;
  attemptStore = store;
}

function fromName(config, input) {
  return (input?.trim() || config.fromName || "").replace(/["\r\n]/g, "").trim();
}

function fromAddress(config, input) {
  const name = fromName(config, input);
  return name ? `"${name}" <${config.fromEmail}>` : config.fromEmail;
}

function usesSmtp(config) {
  return config.provider === "smtp" || (config.provider === "brevo" && config.transport === "smtp");
}

function sesClient(config) {
  return new SESv2Client({
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    maxAttempts: 1,
  });
}

async function smtpTransport(config) {
  const hostname = config.host.toLowerCase().replace(/\.$/, "");
  if (isIP(hostname) || !hostname.includes(".")) {
    throw new EmailDeliveryError(
      config.provider,
      "rejected",
      "Use the public hostname of your SMTP server."
    );
  }
  const addresses = await lookup(hostname, { all: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) => ipaddr.process(address).range() !== "unicast")
  ) {
    throw new EmailDeliveryError(
      config.provider,
      "rejected",
      "SMTP must resolve to public addresses."
    );
  }
  // Connect to the checked address and use the SMTP hostname for certificate verification.
  return nodemailer.createTransport({
    host: addresses[0].address,
    port: config.port,
    secure: config.encryption === "tls",
    requireTLS: config.encryption === "starttls",
    auth: { user: config.username, pass: config.password },
    tls: { servername: hostname, minVersion: "TLSv1.2", rejectUnauthorized: true },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

async function apiRequest(config, url, headers, body) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...headers, ...(body && { "Content-Type": "application/json" }) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const status = response.status;
    // A provider's explicit rate-limit rejection is safe to fail over.
    // Conflicts, request timeouts and server errors can have unknown acceptance.
    const outcome =
      status === 429
        ? "unavailable"
        : status >= 500 || status === 408 || status === 409
          ? "unknown"
          : "rejected";
    throw new EmailDeliveryError(config.provider, outcome, `The provider returned HTTP ${status}.`);
  }
  return response;
}

async function verifyEmailProvider(config) {
  try {
    switch (usesSmtp(config) ? "smtp" : config.provider) {
      case "ses": {
        const client = sesClient(config);
        try {
          const account = await client.send(new GetAccountCommand({}), {
            abortSignal: AbortSignal.timeout(TIMEOUT_MS),
          });
          if (account.SendingEnabled === false) {
            throw new EmailDeliveryError(
              "ses",
              "rejected",
              "Sending is disabled on this SES account."
            );
          }
        } finally {
          client.destroy();
        }
        break;
      }
      case "resend": {
        const response = await apiRequest(config, "https://api.resend.com/domains", {
          Authorization: `Bearer ${config.apiKey}`,
        });
        await response.body?.cancel();
        break;
      }
      case "brevo": {
        const response = await apiRequest(config, "https://api.brevo.com/v3/account", {
          "api-key": config.apiKey,
        });
        await response.body?.cancel();
        break;
      }
      case "smtp": {
        const transport = await smtpTransport(config);
        try {
          await transport.verify();
        } finally {
          transport.close();
        }
        break;
      }
    }
  } catch (error) {
    if (error instanceof EmailDeliveryError) throw error;
    throw new EmailDeliveryError(
      config.provider,
      "rejected",
      "Connection verification failed. Check the saved credentials and provider permissions."
    );
  }
}

async function sendViaEmailProvider(config, message) {
  const { to, subject, html, text, senderName, replyTo, idempotencyKey } = message;
  let providerMessageId;
  try {
    switch (usesSmtp(config) ? "smtp" : config.provider) {
      case "ses": {
        const client = sesClient(config);
        try {
          const response = await client.send(
            new SendEmailCommand({
              FromEmailAddress: fromAddress(config, senderName),
              Destination: { ToAddresses: [to] },
              ReplyToAddresses: replyTo ? [replyTo] : undefined,
              Content: {
                Simple: {
                  Subject: { Data: subject, Charset: "UTF-8" },
                  Body: {
                    Html: { Data: html, Charset: "UTF-8" },
                    Text: text ? { Data: text, Charset: "UTF-8" } : undefined,
                  },
                },
              },
            }),
            { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
          );
          providerMessageId = response.MessageId;
        } finally {
          client.destroy();
        }
        break;
      }
      case "resend": {
        const headers = { Authorization: `Bearer ${config.apiKey}` };
        if (idempotencyKey) {
          headers["Idempotency-Key"] = createHash("sha256").update(idempotencyKey).digest("hex");
        }
        const response = await apiRequest(config, "https://api.resend.com/emails", headers, {
          from: fromAddress(config, senderName),
          to: [to],
          subject,
          html,
          text,
          reply_to: replyTo || undefined,
        });
        providerMessageId = (await response.json().catch(() => ({}))).id;
        break;
      }
      case "brevo": {
        const response = await apiRequest(
          config,
          "https://api.brevo.com/v3/smtp/email",
          {
            "api-key": config.apiKey,
          },
          {
            sender: { email: config.fromEmail, name: fromName(config, senderName) || undefined },
            to: [{ email: to }],
            subject,
            htmlContent: html,
            textContent: text,
            replyTo: replyTo ? { email: replyTo } : undefined,
          }
        );
        providerMessageId = (await response.json().catch(() => ({}))).messageId;
        break;
      }
      case "smtp": {
        const transport = await smtpTransport(config);
        try {
          const result = await transport.sendMail({
            from: { address: config.fromEmail, name: fromName(config, senderName) },
            to: { address: to, name: "" },
            subject,
            html,
            text,
            replyTo: replyTo || undefined,
          });
          providerMessageId = result.messageId;
        } finally {
          transport.close();
        }
        break;
      }
    }
  } catch (error) {
    if (error instanceof EmailDeliveryError) throw error;
    const status = error?.$metadata?.httpStatusCode;
    const smtpPreDelivery = usesSmtp(config) && ["CONN", "RCPT TO"].includes(error?.command);
    if (
      status === 429 ||
      (smtpPreDelivery && error.responseCode >= 400 && error.responseCode < 500)
    ) {
      throw new EmailDeliveryError(
        config.provider,
        "unavailable",
        "The provider declined the message temporarily."
      );
    }
    if (
      (status >= 400 && status < 500 && ![408, 409].includes(status)) ||
      error?.code === "EAUTH" ||
      (smtpPreDelivery && error.responseCode >= 500 && error.responseCode < 600)
    ) {
      throw new EmailDeliveryError(
        config.provider,
        "rejected",
        "The provider rejected the message. Check the sender and credentials."
      );
    }
    throw new EmailDeliveryError(
      config.provider,
      "unknown",
      "The provider's acceptance could not be determined."
    );
  }
  return { provider: config.provider, providerMessageId };
}

async function sendWithRouting(selected, message) {
  try {
    return await sendViaEmailProvider(selected.primary, message);
  } catch (error) {
    if (
      error instanceof EmailDeliveryError &&
      error.outcome === "unavailable" &&
      selected.fallback &&
      selected.primary.fromEmail.toLowerCase() === selected.fallback.fromEmail.toLowerCase()
    ) {
      return sendViaEmailProvider(selected.fallback, message);
    }
    throw error;
  }
}

async function sendPlatformEmail(message, sendLegacySes) {
  const selected = routing;
  const store = attemptStore;
  if (!selected) return (await sendLegacySes()) || {};
  if (!store || !message.idempotencyKey) return sendWithRouting(selected, message);

  const key = createHash("sha256")
    .update(message.idempotencyKey)
    .update("\0")
    .update(message.to.trim().toLowerCase())
    .digest("hex");
  const claim = await store.query(
    "insert into platform_email_attempts (attempt_key, state) values ($1, 'sending') " +
      "on conflict do nothing returning attempt_key",
    [key]
  );
  if (!claim.rows.length) {
    const {
      rows: [previous],
    } = await store.query(
      "select state, provider_message_id from platform_email_attempts where attempt_key = $1",
      [key]
    );
    if (previous?.state === "accepted") {
      return { providerMessageId: previous.provider_message_id ?? undefined };
    }
    throw new EmailDeliveryError(
      selected.primary.provider,
      "unknown",
      "An earlier delivery attempt may already have sent this message."
    );
  }

  let accepted;
  try {
    accepted = await sendWithRouting(selected, message);
  } catch (error) {
    const definitelyUnsent = error instanceof EmailDeliveryError && error.outcome !== "unknown";
    await store
      .query(
        definitelyUnsent
          ? "delete from platform_email_attempts where attempt_key = $1 and state = 'sending'"
          : "update platform_email_attempts set state = 'unknown' where attempt_key = $1",
        [key]
      )
      .catch(() => {
        // A remaining sending claim also prevents automatic replay.
      });
    throw error;
  }
  await store
    .query(
      "update platform_email_attempts set state = 'accepted', provider_message_id = $2 where attempt_key = $1",
      [key, accepted.providerMessageId ?? null]
    )
    .catch(() => {
      // Acceptance already happened. Leaving the claim in place is safer than resending.
    });
  return accepted;
}

module.exports = {
  EmailDeliveryError,
  setPlatformEmailRouting,
  verifyEmailProvider,
  sendViaEmailProvider,
  sendPlatformEmail,
};
