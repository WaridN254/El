/**
 * Local Pesapal API v3 stub (Uganda: MTN MoMo, Airtel Money, Card).
 * Simulates RequestToken, RegisterIPN, SubmitOrderRequest, GetTransactionStatus,
 * and a hosted Uganda checkout page showing USD -> UGX conversion.
 */
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { config } from "./config.ts";
import type { Handler, Req } from "./http.ts";
import { escapeHtml, html, json } from "./http.ts";
import { deliver } from "./webhooks.ts";

interface PesapalOrder {
  orderTrackingId: string;
  merchantReference: string;
  currency: string;
  amount: number;
  description: string;
  callbackUrl: string;
  notificationId: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  statusCode: 0 | 1 | 2;
  paymentMethod: string;
  createdAt: string;
}

const orders = new Map<string, PesapalOrder>();
const ipns = new Map<string, string>();
const USD_TO_UGX_DEMO_RATE = 3700;

function requestToken(_req: Req, res: ServerResponse): void {
  json(res, 200, {
    token: `pesapal_stub_token_${randomUUID()}`,
    expiryDate: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    status: "200",
    message: "Request processed successfully",
  });
}

function registerIpn(req: Req, res: ServerResponse): void {
  const url = String(req.body.url ?? `${config.adminApiUrl}${config.adminPesapalWebhookPath}`);
  const ipnId = randomUUID();
  ipns.set(ipnId, url);
  json(res, 200, {
    url,
    created_date: new Date().toISOString(),
    ipn_id: ipnId,
    status: "20",
  });
}

function submitOrder(req: Req, res: ServerResponse): void {
  const orderTrackingId = randomUUID();
  const merchantReference = String(req.body.id ?? `sub_${Date.now()}`);
  const currency = String(req.body.currency ?? "USD").toUpperCase();
  const amount = Number(req.body.amount ?? 0);
  const description = String(req.body.description ?? "LMS Plan Subscription");
  const callbackUrl = String(req.body.callback_url ?? "");
  const notificationId = String(req.body.notification_id ?? "");

  orders.set(orderTrackingId, {
    orderTrackingId,
    merchantReference,
    currency,
    amount,
    description,
    callbackUrl,
    notificationId,
    status: "PENDING",
    statusCode: 0,
    paymentMethod: "MTN_MOMO_UG",
    createdAt: new Date().toISOString(),
  });

  json(res, 200, {
    order_tracking_id: orderTrackingId,
    merchant_reference: merchantReference,
    redirect_url: `${config.publicUrl}/pesapal/checkout/${encodeURIComponent(orderTrackingId)}`,
    status: "200",
  });
}

function getTransactionStatus(req: Req, res: ServerResponse): void {
  const trackingId = String(req.query.get("orderTrackingId") ?? "");
  const order = orders.get(trackingId);
  if (!order) {
    json(res, 404, { error: { message: "Order not found" }, status_code: 3 });
    return;
  }

  json(res, 200, {
    payment_method: order.paymentMethod,
    amount: order.amount,
    created_date: order.createdAt,
    confirmation_code: order.status === "COMPLETED" ? `UG_${order.orderTrackingId.slice(0, 8).toUpperCase()}` : "",
    order_status_code: order.status,
    payment_status_description: order.status === "COMPLETED" ? "Completed" : order.status === "FAILED" ? "Failed" : "Pending",
    description: order.description,
    message: "Request processed successfully",
    payment_account: "25677****000",
    call_back_url: order.callbackUrl,
    status_code: order.statusCode,
    merchant_reference: order.merchantReference,
    currency: order.currency,
    error: null,
  });
}

function hostedPage(req: Req, res: ServerResponse, params: Record<string, string>): void {
  const order = orders.get(params.id ?? "");
  if (!order) {
    html(res, 404, "<h1>Pesapal stub: order not found</h1>");
    return;
  }
  const ugxEstimate = order.currency === "USD" ? Math.round(order.amount * USD_TO_UGX_DEMO_RATE).toLocaleString("en-US") : null;
  const actionBase = `/pesapal/checkout/${encodeURIComponent(order.orderTrackingId)}`;

  html(
    res,
    200,
    `<!doctype html><meta charset="utf-8"><title>Pesapal Uganda Checkout (Stub)</title>
<body style="font-family:system-ui;max-width:460px;margin:48px auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
  <h2 style="margin-top:0">Pesapal Uganda (Local Stub)</h2>
  <p style="color:#4b5563">${escapeHtml(order.description)}</p>
  <p><strong>Order Amount:</strong> ${escapeHtml(order.currency)} ${order.amount.toFixed(2)}</p>
  ${ugxEstimate ? `<p style="background:#f3f4f6;padding:10px;border-radius:8px"><strong>Auto-converted for Mobile Money:</strong> UGX ${ugxEstimate} <span style="color:#6b7280">(1 USD ≈ ${USD_TO_UGX_DEMO_RATE} UGX)</span></p>` : ""}
  <form method="post" action="${actionBase}/pay" style="display:flex;flex-direction:column;gap:10px;margin-top:16px">
    <button name="method" value="MTN_MOMO_UG" style="padding:12px;background:#fbbf24;border:none;border-radius:8px;font-weight:600;cursor:pointer">Pay with MTN Mobile Money (UGX)</button>
    <button name="method" value="AIRTEL_MOMO_UG" style="padding:12px;background:#ef4444;color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer">Pay with Airtel Money (UGX)</button>
    <button name="method" value="CARD" style="padding:12px;background:#1d4ed8;color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer">Pay with Visa / Mastercard</button>
  </form>
  <form method="post" action="${actionBase}/fail" style="margin-top:10px">
    <button style="width:100%;padding:10px;background:#f3f4f6;border:1px solid #d1d5db;border-radius:8px;cursor:pointer">Simulate Failed / Cancelled Payment</button>
  </form>
</body>`,
  );
}

async function pay(req: Req, res: ServerResponse, params: Record<string, string>): Promise<void> {
  const order = orders.get(params.id ?? "");
  if (!order) {
    html(res, 404, "<h1>Order not found</h1>");
    return;
  }
  order.status = "COMPLETED";
  order.statusCode = 1;
  order.paymentMethod = String(req.body.method ?? "MTN_MOMO_UG");

  const ipnUrl = ipns.get(order.notificationId) ?? `${config.adminApiUrl}${config.adminPesapalWebhookPath}`;
  await deliver(
    "pesapal",
    "IPNCHANGE",
    ipnUrl,
    JSON.stringify({
      OrderTrackingId: order.orderTrackingId,
      OrderMerchantReference: order.merchantReference,
      OrderNotificationType: "IPNCHANGE",
    }),
    {}
  );

  if (order.callbackUrl) {
    res.writeHead(302, { Location: order.callbackUrl });
    res.end();
    return;
  }
  html(res, 200, "<h1>Payment completed! You can close this tab.</h1>");
}

async function fail(_req: Req, res: ServerResponse, params: Record<string, string>): Promise<void> {
  const order = orders.get(params.id ?? "");
  if (!order) {
    html(res, 404, "<h1>Order not found</h1>");
    return;
  }
  order.status = "FAILED";
  order.statusCode = 2;
  if (order.callbackUrl) {
    res.writeHead(302, { Location: order.callbackUrl });
    res.end();
    return;
  }
  html(res, 200, "<h1>Payment failed / cancelled.</h1>");
}

export const pesapalRoutes = {
  requestToken,
  registerIpn,
  submitOrder,
  getTransactionStatus,
  hostedPage,
  pay,
  fail,
} satisfies Record<string, Handler>;
