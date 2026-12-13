import { randomUUID } from "node:crypto";
import config from "../../../config";
import logger from "../../../utils/logger";
import type {
  BillingGatewayAdapter,
  CreatePlanParams,
  CreatePlanResult,
  CreateSubscriptionParams,
  CreateSubscriptionResult,
  ParsedWebhookPayload,
  PlanDetails,
  SubscriptionStatus,
} from "./billing-gateway.interface";

export interface PesapalBillingCredentials {
  consumer_key: string;
  consumer_secret: string;
  ipn_id?: string;
}

interface PesapalTokenResponse {
  token?: string;
  expiryDate?: string;
  error?: { message?: string; code?: string };
  message?: string;
}

interface PesapalRegisterIpnResponse {
  ipn_id?: string;
  url?: string;
  error?: { message?: string };
}

interface PesapalSubmitOrderResponse {
  order_tracking_id?: string;
  merchant_reference?: string;
  redirect_url?: string;
  status?: string;
  error?: { message?: string; code?: string };
}

export interface PesapalTransactionStatusResponse {
  payment_method?: string;
  amount?: number | string;
  created_date?: string;
  confirmation_code?: string;
  order_status_code?: string;
  payment_status_description?: string;
  description?: string;
  message?: string;
  payment_account?: string;
  status_code?: number | string;
  merchant_reference?: string;
  currency?: string;
  error?: { message?: string; code?: string } | null;
  status?: number | string;
}

export function isCompletedPesapalPayment(tx: PesapalTransactionStatusResponse): boolean {
  const description = (tx.order_status_code || tx.payment_status_description || "").trim().toUpperCase();
  if (tx.status_code == null) return description === "COMPLETED";
  return String(tx.status_code) === "1" && (!description || description === "COMPLETED");
}

/**
 * Platform subscription billing via Pesapal API v3 (Uganda: MTN MoMo, Airtel Money, Card).
 *
 * Pesapal v3 is order-based (`SubmitOrderRequest` -> `redirect_url` -> IPN + `GetTransactionStatus`)
 * rather than an autopay subscription engine. Each plan checkout or renewal creates a Pesapal
 * order in USD (which Pesapal automatically converts to UGX on checkout when Mobile Money is
 * selected) and activates the subscription for the purchased cycle upon COMPLETED status.
 */
export class PesapalBillingAdapter implements BillingGatewayAdapter {
  private consumerKey: string;
  private consumerSecret: string;
  private configuredIpnId: string;
  private cachedToken: { token: string; expiresAtMs: number } | null = null;
  private cachedIpnId: string | null = null;

  constructor(credentials: PesapalBillingCredentials) {
    this.consumerKey = credentials.consumer_key;
    this.consumerSecret = credentials.consumer_secret;
    this.configuredIpnId = credentials.ipn_id?.trim() || "";
  }

  private async getAccessToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAtMs) {
      return this.cachedToken.token;
    }

    const res = await fetch(`${config.PESAPAL_API_BASE}/api/Auth/RequestToken`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        consumer_key: this.consumerKey,
        consumer_secret: this.consumerSecret,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as PesapalTokenResponse;
    if (!res.ok || !json.token) {
      throw new Error(
        `Pesapal RequestToken failed (${res.status}): ${json.error?.message ?? json.message ?? "unknown error"}`
      );
    }

    // Pesapal tokens expire in 5 minutes; cache for 4 minutes.
    this.cachedToken = {
      token: json.token,
      expiresAtMs: Date.now() + 4 * 60 * 1000,
    };
    return json.token;
  }

  private async ensureIpnId(token: string): Promise<string> {
    if (this.configuredIpnId) return this.configuredIpnId;
    if (this.cachedIpnId) return this.cachedIpnId;

    const ipnUrl = `${config.PUBLIC_API_BASE_URL}/webhook/pesapal/subscription`;
    const res = await fetch(`${config.PESAPAL_API_BASE}/api/URLSetup/RegisterIPN`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        url: ipnUrl,
        ipn_notification_type: "GET",
      }),
    });

    const json = (await res.json().catch(() => ({}))) as PesapalRegisterIpnResponse;
    if (!res.ok || !json.ipn_id) {
      throw new Error(
        `Pesapal RegisterIPN failed (${res.status}): ${json.error?.message ?? "missing ipn_id"}`
      );
    }

    this.cachedIpnId = json.ipn_id;
    return json.ipn_id;
  }

  async createPlan(params: CreatePlanParams): Promise<CreatePlanResult> {
    // Pesapal has no remote plan object; encode plan metadata into the deterministic ID.
    const encodedName = Buffer.from(params.item.name, "utf8").toString("base64url");
    return {
      id: `pesapal:${params.item.currency}:${params.item.amount}:${params.period}:${params.interval}:${encodedName}`,
    };
  }

  async fetchPlan(externalPlanId: string): Promise<PlanDetails> {
    const [, currency = "USD", amountStr = "0", period = "monthly", intervalStr = "1"] =
      externalPlanId.split(":");
    return {
      id: externalPlanId,
      period,
      interval: Number(intervalStr) || 1,
      amount: Number(amountStr) || 0,
      currency,
    };
  }

  async createSubscription(params: CreateSubscriptionParams): Promise<CreateSubscriptionResult> {
    const plan = await this.fetchPlan(params.plan_id);
    const addonSmallest = (params.addons ?? []).reduce((sum, a) => sum + a.item.amount, 0);
    const totalSmallest = plan.amount + addonSmallest;
    if (!Number.isSafeInteger(totalSmallest) || totalSmallest <= 0) {
      throw new Error("Pesapal checkout requires a positive order amount");
    }
    const amountMajor = totalSmallest / 100;

    const token = await this.getAccessToken();
    const notificationId = await this.ensureIpnId(token);

    const encodedName = params.plan_id.split(":")[5];
    const planName = encodedName
      ? Buffer.from(encodedName, "base64url").toString("utf8")
      : "LMS Plan Subscription";
    const merchantRef = `sub_${randomUUID()}`;

    const email = params.notes?.tenant_email || config.CONTACT_EMAIL || "billing@example.com";
    const callbackUrl = `${config.ADMIN_PORTAL_URL}/dashboard/plans?pesapal_ref=${encodeURIComponent(merchantRef)}`;

    const res = await fetch(`${config.PESAPAL_API_BASE}/api/Transactions/SubmitOrderRequest`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        id: merchantRef,
        currency: plan.currency,
        amount: amountMajor,
        description: `${planName} (${params.notes?.billing_cycle ?? plan.period})`.slice(0, 100),
        callback_url: callbackUrl,
        notification_id: notificationId,
        billing_address: {
          email_address: email,
          country_code: "UG",
          first_name: params.notes?.tenant_name || "Academy",
          last_name: "Admin",
        },
      }),
    });

    const json = (await res.json().catch(() => ({}))) as PesapalSubmitOrderResponse;
    if (!res.ok || !json.order_tracking_id || !json.redirect_url ||
        (json.merchant_reference && json.merchant_reference !== merchantRef)) {
      throw new Error(
        `Pesapal SubmitOrderRequest failed (${res.status}): ${json.error?.message ?? "missing order_tracking_id or redirect_url"}`
      );
    }

    return {
      id: json.order_tracking_id,
      short_url: json.redirect_url,
      status: "created",
      payment_verification: {
        merchant_reference: merchantRef,
        amount_minor: totalSmallest,
        currency: plan.currency,
      },
    };
  }

  async cancelSubscription(_externalSubscriptionId: string): Promise<void> {
    // Pesapal orders are single-cycle payments; no remote autopay subscription to cancel.
    logger.info("Pesapal subscription cancel: local cancellation only (no remote recurring mandate)");
  }

  async getTransactionStatus(orderTrackingId: string): Promise<PesapalTransactionStatusResponse> {
    const token = await this.getAccessToken();
    const res = await fetch(
      `${config.PESAPAL_API_BASE}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
      {
        method: "GET",
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      }
    );

    const json = (await res.json().catch(() => ({}))) as PesapalTransactionStatusResponse;
    if (!res.ok || json.error?.code || json.error?.message ||
        (json.status != null && String(json.status) !== "200")) {
      throw new Error(
        `Pesapal GetTransactionStatus failed (${res.status}): ${json.error?.message ?? json.message ?? "unknown error"}`
      );
    }
    return json;
  }

  async fetchSubscription(externalSubscriptionId: string): Promise<SubscriptionStatus> {
    const tx = await this.getTransactionStatus(externalSubscriptionId);
    const code = (tx.order_status_code || tx.payment_status_description || "").toUpperCase();

    let status = "created";
    if (isCompletedPesapalPayment(tx)) {
      status = "active";
    } else if (code === "FAILED" || code === "INVALID" || code === "REVERSED" || tx.status_code === 2 || tx.status_code === 3) {
      status = "cancelled";
    }

    return {
      id: externalSubscriptionId,
      status,
      current_start: status === "active" ? Math.floor(Date.now() / 1000) : undefined,
    };
  }

  verifyWebhookSignature(_body: string, _signature: string): boolean {
    // Pesapal IPN does not sign payloads; callers verify status via GetTransactionStatus.
    return false;
  }

  parseWebhookPayload(body: string): ParsedWebhookPayload {
    const data = JSON.parse(body) as Record<string, unknown>;
    const orderTrackingId = String(data.OrderTrackingId ?? data.order_tracking_id ?? "");
    return {
      event: "subscription.activated",
      event_id: `pesapal_${orderTrackingId}`,
      subscription_id: orderTrackingId || undefined,
      payload: data,
    };
  }
}
