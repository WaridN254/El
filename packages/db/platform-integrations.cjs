const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

function encryptionKey(secret) {
  if (!secret || secret.length < 32 || secret.startsWith("dev-only-")) {
    throw new Error("A configured credentials encryption key is required");
  }
  return createHash("sha256").update("platform-integrations\0").update(secret).digest();
}

function sealIntegration(provider, settings, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  cipher.setAAD(Buffer.from(provider));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(settings), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64")).join(".");
}

function openIntegration(provider, sealed, secret) {
  const [iv, tag, ciphertext] = sealed.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), iv);
  decipher.setAAD(Buffer.from(provider));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
}

async function watchIntegrationSettings({ load, secret, apply, onError }) {
  let previous = "";
  let refreshing = false;
  let failed = false;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const rows = await load();
      const revision = JSON.stringify(rows.map((row) => [row.provider, row.settings_ciphertext]));
      if (revision === previous) {
        failed = false;
        return;
      }
      const settings = {};
      for (const row of rows) {
        if (row.provider === "email" || row.provider === "ai" || row.provider === "email_delivery") {
          settings[row.provider] = openIntegration(row.provider, row.settings_ciphertext, secret);
        }
      }
      apply(settings);
      previous = revision;
      failed = false;
    } catch {
      if (!failed) onError();
      failed = true;
    } finally {
      refreshing = false;
    }
  }
  await refresh();
  setInterval(() => void refresh(), 5000).unref();
}

function createSesClientGetter(config, createClient) {
  let current;
  return () => {
    const { AWS_SES_REGION: region, AWS_SES_ACCESS_KEY: accessKeyId, AWS_SES_SECRET_KEY: secretAccessKey } = config;
    if (!current || current.region !== region || current.accessKeyId !== accessKeyId || current.secretAccessKey !== secretAccessKey) {
      current = {
        region, accessKeyId, secretAccessKey,
        client: createClient({ region, credentials: { accessKeyId, secretAccessKey } }),
      };
    }
    return current.client;
  };
}

module.exports = { sealIntegration, openIntegration, watchIntegrationSettings, createSesClientGetter };
