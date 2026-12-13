const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const dns = require("node:dns").promises;
const test = require("node:test");
const nodemailer = require("nodemailer");
const { SESv2Client } = require("@aws-sdk/client-sesv2");

const sender = { fromEmail: "sender@example.com", fromName: "Open LMS Cloud" };
const resend = { ...sender, provider: "resend", apiKey: "test-resend" };
const brevo = { ...sender, provider: "brevo", apiKey: "test-brevo" };
const message = {
  to: "recipient@example.com",
  subject: "Email delivery test",
  html: "<p>Hello</p>",
  text: "Hello",
  replyTo: "reply@example.com",
  idempotencyKey: "signup:test",
};

test("platform email provider routing and transport contracts", async (t) => {
  const lookup = t.mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  const {
    sendPlatformEmail,
    sendViaEmailProvider,
    setPlatformEmailRouting,
    verifyEmailProvider,
  } = require("../email-delivery.cjs");

  await t.test("preserves the legacy SES path when routing was never published", async () => {
    setPlatformEmailRouting();
    const result = await sendPlatformEmail(message, async () => ({
      providerMessageId: "legacy-ses",
    }));
    assert.deepEqual(result, { providerMessageId: "legacy-ses" });
  });

  await t.test("passes the existing message content and a stable key to Resend", async (t) => {
    t.mock.method(globalThis, "fetch", async (url, request) => {
      assert.equal(url, "https://api.resend.com/emails");
      assert.equal(request.redirect, "error");
      assert.equal(
        request.headers["Idempotency-Key"],
        createHash("sha256").update(message.idempotencyKey).digest("hex")
      );
      const body = JSON.parse(request.body);
      assert.equal(body.from, '"Open LMS Cloud" <sender@example.com>');
      assert.equal(body.html, message.html);
      assert.equal(body.text, message.text);
      assert.equal(body.reply_to, message.replyTo);
      assert.deepEqual(body.to, [message.to]);
      return Response.json({ id: "resend-message" });
    });
    assert.deepEqual(await sendViaEmailProvider(resend, message), {
      provider: "resend",
      providerMessageId: "resend-message",
    });
  });

  await t.test("uses Brevo only after a definite temporary rejection by the primary", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", async (url, request) => {
      if (url === "https://api.resend.com/emails") return new Response(null, { status: 429 });
      assert.equal(url, "https://api.brevo.com/v3/smtp/email");
      const body = JSON.parse(request.body);
      assert.equal(body.sender.email, sender.fromEmail);
      assert.equal(body.subject, message.subject);
      assert.equal(body.replyTo.email, message.replyTo);
      return Response.json({ messageId: "brevo-message" });
    });
    setPlatformEmailRouting({ primary: resend, fallback: brevo });
    assert.deepEqual(await sendPlatformEmail(message, assert.fail), {
      provider: "brevo",
      providerMessageId: "brevo-message",
    });
    assert.equal(fetch.mock.callCount(), 2);
  });

  await t.test("never falls back after an uncertain outcome or permanent rejection", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("Timed out");
    });
    setPlatformEmailRouting({ primary: resend, fallback: brevo });
    await assert.rejects(sendPlatformEmail(message, assert.fail), { outcome: "unknown" });
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.mockImplementation(async () => new Response(null, { status: 403 }));
    await assert.rejects(sendPlatformEmail(message, assert.fail), { outcome: "rejected" });
    assert.equal(fetch.mock.callCount(), 2);
  });

  await t.test("uses SES without SDK send retries for a newly selected provider", async (t) => {
    const ses = {
      ...sender,
      provider: "ses",
      region: "us-east-1",
      accessKeyId: "test",
      secretAccessKey: "test",
    };
    const send = t.mock.method(SESv2Client.prototype, "send", async (command) => {
      if (command.constructor.name === "GetAccountCommand") return { SendingEnabled: true };
      assert.equal(command.input.Destination.ToAddresses[0], message.to);
      return { MessageId: "ses-message" };
    });
    await verifyEmailProvider(ses);
    assert.equal((await sendViaEmailProvider(ses, message)).providerMessageId, "ses-message");
    assert.equal(send.mock.callCount(), 2);
  });

  await t.test("keeps uncertain sends in the attempt store and blocks replay", async (t) => {
    let state;
    const store = {
      query: async (statement) => {
        if (statement.startsWith("insert")) {
          if (state) return { rows: [] };
          state = "sending";
          return { rows: [{}] };
        }
        if (statement.startsWith("select")) return { rows: [{ state }] };
        assert.ok(statement.includes("'unknown'"));
        state = "unknown";
        return { rows: [] };
      },
    };
    const fetch = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(null, { status: 503 })
    );
    setPlatformEmailRouting({ primary: resend, fallback: brevo }, store);
    await assert.rejects(sendPlatformEmail(message, assert.fail), { outcome: "unknown" });
    assert.equal(state, "unknown");
    await assert.rejects(sendPlatformEmail(message, assert.fail), { outcome: "unknown" });
    assert.equal(fetch.mock.callCount(), 1);
  });

  await t.test("pins the checked SMTP destination and refuses private addresses", async (t) => {
    const smtp = {
      ...sender,
      provider: "smtp",
      host: "smtp.example.com",
      port: 587,
      encryption: "starttls",
      username: "test-user",
      password: "test-password",
    };
    const createTransport = t.mock.method(nodemailer, "createTransport", (options) => {
      assert.equal(options.host, "1.1.1.1");
      assert.equal(options.tls.servername, smtp.host);
      assert.equal(options.requireTLS, true);
      return {
        verify: async () => true,
        sendMail: async () => ({ messageId: "smtp-message" }),
        close: () => {},
      };
    });
    await verifyEmailProvider(smtp);
    assert.equal((await sendViaEmailProvider(smtp, message)).providerMessageId, "smtp-message");
    lookup.mock.mockImplementation(async () => [{ address: "127.0.0.1", family: 4 }]);
    await assert.rejects(verifyEmailProvider(smtp), { outcome: "rejected" });
    assert.equal(createTransport.mock.callCount(), 2);
  });

  await t.test(
    "tests and sends a Brevo SMTP profile through TLS under the Brevo provider",
    async (t) => {
      lookup.mock.mockImplementation(async () => [{ address: "1.1.1.1", family: 4 }]);
      const config = {
        ...sender,
        provider: "brevo",
        transport: "smtp",
        host: "smtp-relay.brevo.com",
        port: 587,
        encryption: "starttls",
        username: "fixture-login",
        password: "fixture-smtp-key",
      };
      t.mock.method(globalThis, "fetch", assert.fail);
      const createTransport = t.mock.method(nodemailer, "createTransport", (options) => {
        assert.equal(options.port, 587);
        assert.equal(options.tls.servername, config.host);
        assert.equal(options.requireTLS, true);
        assert.equal(options.auth.user, config.username);
        return {
          verify: async () => true,
          sendMail: async (mail) => {
            assert.equal(mail.from.address, sender.fromEmail);
            return { messageId: "brevo-smtp-message" };
          },
          close: () => {},
        };
      });
      await verifyEmailProvider(config);
      assert.deepEqual(await sendViaEmailProvider(config, message), {
        provider: "brevo",
        providerMessageId: "brevo-smtp-message",
      });
      assert.equal(createTransport.mock.callCount(), 2);
    }
  );
});
