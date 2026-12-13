import type { EmailDeliverySettings } from "./email-delivery";

export interface EmailIntegration {
  region: string;
  fromEmail: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface AiIntegration {
  baseUrl: string;
  textModel: string;
  apiKey: string;
}

export interface PlatformIntegrations {
  email?: EmailIntegration;
  email_delivery?: EmailDeliverySettings;
  ai?: AiIntegration;
}

export interface IntegrationRow {
  provider: string;
  settings_ciphertext: string;
}

export function sealIntegration<K extends keyof PlatformIntegrations>(
  provider: K,
  settings: NonNullable<PlatformIntegrations[K]>,
  secret: string,
): string;

export function openIntegration<K extends keyof PlatformIntegrations>(
  provider: K,
  sealed: string,
  secret: string,
): NonNullable<PlatformIntegrations[K]>;

export function watchIntegrationSettings(options: {
  load: () => Promise<IntegrationRow[]>;
  secret: string;
  apply: (settings: PlatformIntegrations) => void;
  onError: () => void;
}): Promise<void>;

export function createSesClientGetter<T>(config: {
  AWS_SES_REGION: string;
  AWS_SES_ACCESS_KEY: string;
  AWS_SES_SECRET_KEY: string;
}, createClient: (options: {
  region: string;
  credentials: { accessKeyId: string; secretAccessKey: string };
}) => T): () => T;

