import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createTenant } from "./support/fixtures";
import { call, startStack, type Stack } from "./support/stack";

let stack: Stack;
let planVersionId: string;

beforeAll(async () => {
  stack = await startStack();
  const version = await stack.db.selectFrom("plan_versions")
    .innerJoin("plans", "plans.id", "plan_versions.plan_id")
    .select("plan_versions.id")
    .where("plans.code", "=", "growth")
    .where("plan_versions.is_active", "=", true)
    .executeTakeFirstOrThrow();
  planVersionId = version.id;
});
afterAll(() => stack?.stop());

async function createCheckout() {
  const tenant = await createTenant(stack.db, "pesapal");
  const response = await call<{ data: { subscription_id: string; short_url: string } }>(
    stack.admin,
    "POST",
    "/tenant/subscriptions/create-checkout",
    {
      token: tenant.token,
      tenantId: tenant.id,
      body: { plan_version_id: planVersionId, billing_cycle: "MONTHLY", currency: "USD", provider: "PESAPAL" },
    },
  );
  expect(response.status, response.text).toBe(200);
  const { subscription_id: trackingId, short_url: url } = response.body.data;
  expect(new URL(url).origin).toBe(stack.stubs);
  const pending = () => stack.db.selectFrom("pending_subscription_checkouts").selectAll()
    .where("external_subscription_id", "=", trackingId).executeTakeFirst();
  const event = () => stack.db.selectFrom("billing_webhooks").selectAll()
    .where("event_id", "=", `pesapal_${trackingId}`).executeTakeFirst();
  const subscriptions = () => stack.db.selectFrom("subscriptions").selectAll()
    .where("tenant_id", "=", tenant.id).execute();
  const order = (await pending())!;
  expect(order.merchant_reference).toMatch(/^sub_/);
  expect(Number(order.expected_amount_minor)).toBeGreaterThan(0);
  const notify = () => call(stack.admin, "POST", "/webhook/pesapal/subscription", {
    body: { OrderTrackingId: trackingId, OrderMerchantReference: order.merchant_reference, OrderNotificationType: "IPNCHANGE" },
  });
  const pay = async () => {
    const response = await fetch(`${url}/pay`, { method: "POST", redirect: "manual" });
    expect(response.status).toBe(302);
    return stack.webhooks.find((hook) => hook.path.includes("/pesapal/subscription") && hook.body.includes(trackingId))!;
  };
  return { tenant, trackingId, pending, event, subscriptions, order, notify, pay };
}

describe("Pesapal plan payments", () => {
  it.each([
    { expected_amount_minor: "100" },
    { currency: "INR" },
    { merchant_reference: "unrelated_checkout" },
  ])("rejects a completed payment with mismatched order details (%j)", async (mismatch) => {
    const checkout = await createCheckout();
    expect((await checkout.notify()).status).toBe(200);
    expect(await checkout.subscriptions()).toHaveLength(0);
    await stack.db.updateTable("pending_subscription_checkouts").set(mismatch)
      .where("external_subscription_id", "=", checkout.trackingId).execute();

    expect((await checkout.pay()).status).toBe(500);
    expect(await checkout.event()).toMatchObject({ status: "FAILED" });
    expect(await checkout.pending()).toBeDefined();
    expect(await checkout.subscriptions()).toHaveLength(0);
  });

  it("retries fulfillment after a rollback and tolerates concurrent deliveries", async () => {
    const checkout = await createCheckout();
    const { default: subscriptions } = await import("../../src/repositories/subscription.repository");
    const transientFailure = vi.spyOn(subscriptions, "create")
      .mockRejectedValueOnce(new Error("Temporary test failure while creating subscription"));
    try {
      const delivery = await checkout.pay();
      expect(delivery.status).toBe(500);
      expect(await checkout.event()).toMatchObject({ status: "FAILED" });
      expect(await checkout.pending()).toBeDefined();
      expect(await checkout.subscriptions()).toHaveLength(0);

      const retries = await Promise.all([stack.replay(delivery), stack.replay(delivery)]);
      expect(retries.map((retry) => retry.status)).toEqual([200, 200]);
      expect(await checkout.event()).toMatchObject({ status: "COMPLETED", error_message: null });
      expect(await checkout.pending()).toBeUndefined();
      const active = await checkout.subscriptions();
      expect(active).toHaveLength(1);
      expect(active[0]).toMatchObject({
        external_subscription_id: checkout.trackingId, status: "ACTIVE",
        billing_provider_name: "PESAPAL", currency: "USD",
      });
      expect(Number(active[0].price_snapshot) * 100).toBeCloseTo(Number(checkout.order.expected_amount_minor));
      expect((await checkout.notify()).status).toBe(200);
      expect(await checkout.subscriptions()).toEqual(active);
    } finally {
      transientFailure.mockRestore();
    }
  });

  it("uses the same verification for payments recovered by polling", async () => {
    const valid = await createCheckout();
    const wrongCurrency = await createCheckout();
    await stack.db.updateTable("pending_subscription_checkouts").set({ currency: "INR" })
      .where("external_subscription_id", "=", wrongCurrency.trackingId).execute();

    stack.relay.forward = false;
    try {
      await valid.pay();
      await wrongCurrency.pay();
    } finally {
      stack.relay.forward = true;
    }
    const { default: billing } = await import("../../src/services/billing/subscription-billing.service");
    await billing.reconcilePendingSubscriptions();
    expect(await valid.event()).toMatchObject({ status: "COMPLETED" });
    expect(await valid.subscriptions()).toHaveLength(1);
    expect(await wrongCurrency.event()).toMatchObject({ status: "FAILED" });
    expect(await wrongCurrency.subscriptions()).toHaveLength(0);
  });
});
