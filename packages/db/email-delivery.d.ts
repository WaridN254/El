export type EmailProvider = "ses" | "resend" | "brevo" | "smtp";

interface SenderSettings {
  fromEmail: string;
  fromName?: string;
}

interface SmtpSettings {
  host: string;
  port: number;
  encryption: "tls" | "starttls";
  username: string;
  password: string;
}

export type EmailProviderConfig = SenderSettings &
  (
    | { provider: "ses"; region: string; accessKeyId: string; secretAccessKey: string }
    | { provider: "resend" | "brevo"; apiKey: string }
    | ({ provider: "smtp" } & SmtpSettings)
    | ({ provider: "brevo"; transport: "smtp" } & SmtpSettings)
  );

export interface EmailProviderSettings {
  config: EmailProviderConfig;
  enabled: boolean;
  checkedAt?: string;
  verifiedAt?: string;
  lastTest?: "checked" | "accepted" | "failed";
}

export interface EmailRouting {
  primary: EmailProviderConfig;
  fallback?: EmailProviderConfig;
}

export interface EmailDeliverySettings {
  providers: Partial<Record<EmailProvider, EmailProviderSettings>>;
  routing?: EmailRouting;
  lastTestStartedAt?: string;
}

export interface PlatformEmail {
  to: string;
  subject: string;
  html: string;
  text?: string;
  senderName?: string | null;
  replyTo?: string | null;
  idempotencyKey?: string;
}

export interface EmailSendResult {
  providerMessageId?: string;
  provider?: EmailProvider;
}

export class EmailDeliveryError extends Error {
  provider: EmailProvider;
  outcome: "rejected" | "unavailable" | "unknown";
}

export interface EmailAttemptStore {
  query(
    statement: string,
    values: (string | null)[]
  ): Promise<{
    rows: { state?: string; provider_message_id?: string | null }[];
  }>;
}

export function setPlatformEmailRouting(routing?: EmailRouting, store?: EmailAttemptStore): void;
export function verifyEmailProvider(config: EmailProviderConfig): Promise<void>;
export function sendViaEmailProvider(
  config: EmailProviderConfig,
  message: PlatformEmail
): Promise<EmailSendResult>;
export function sendPlatformEmail(
  message: PlatformEmail,
  sendLegacySes: () => Promise<EmailSendResult | void>
): Promise<EmailSendResult>;
