"use client";

import { Button, Card, CardContent, useToast } from "@open-mtlms/core";
import { useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BillingToggle } from "@/components/plans/BillingToggle";
import { CancelSubscriptionDialog } from "@/components/plans/CancelSubscriptionDialog";
import { CurrentSubscriptionBanner } from "@/components/plans/CurrentSubscriptionBanner";
import { EligibilityDialog } from "@/components/plans/EligibilityDialog";
import { PaymentProcessingDialog } from "@/components/plans/PaymentProcessingDialog";
import { PlanComparisonTable } from "@/components/plans/PlanComparisonTable";
import { TenantSelector } from "@/components/tenant-selector";
import { plansApi, type PlanBillingCycle } from "@/lib/api/plans";
import { isSignupTrial, subscriptionsApi } from "@/lib/api/subscriptions";
import { applicationKeys } from "@/lib/hooks/use-applications";
import { useCurrency } from "@/lib/hooks/use-currency";
import { entitlementKeys, useEntitlements } from "@/lib/hooks/use-entitlements";
import { usePlansWithProducts } from "@/lib/hooks/use-plans";
import { sidebarKeys } from "@/lib/hooks/use-sidebar-config";
import {
  useCancelSubscription,
  useCreateCheckout,
  useCurrentSubscription,
} from "@/lib/hooks/use-subscriptions";
import { useTenantStore } from "@/lib/stores/tenant-store";

const PAYMENT_AWAIT_WINDOW_MS = 5 * 60 * 1000;
const PROCESSING_POLL_INTERVAL_MS = 2000;
const PROCESSING_DURATION_MS = 10000;
const BILLING_CYCLES: PlanBillingCycle[] = ["MONTHLY", "YEARLY", "TWO_YEARLY"];

export default function PlansPage() {
  const { toast } = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();
  const currency = useCurrency();
  const tenantId = useTenantStore((s) => s.selectedTenantId);

  // Data hooks
  const { data: plans, isLoading: plansLoading } = usePlansWithProducts();
  const { data: currentSubscription, refetch: refetchSubscription } =
    useCurrentSubscription();
  const signupTrialActive = isSignupTrial(currentSubscription) && currentSubscription.status === "TRIALING";
  const { data: entitlements } = useEntitlements(tenantId ?? undefined);

  // Mutations
  const createCheckout = useCreateCheckout();
  const cancelSubscription = useCancelSubscription();

  // Local state
  const [preferredCycle, setPreferredCycle] = useState<PlanBillingCycle>("YEARLY");
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);

  // Payment flow refs
  const paymentWindowOpenedAt = useRef<number | null>(null);
  const checkoutId = useRef<string | null>(null);

  const sortedPlans = useMemo(() => {
    return (plans ?? [])
      .filter((plan) =>
        plan.purchase_mode === "PAID" &&
        BILLING_CYCLES.some((cycle) => plan.checkout_prices?.[currency][cycle] != null)
      )
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [plans, currency]);
  const availableCycles = BILLING_CYCLES.filter((cycle) =>
    sortedPlans.some((plan) => plan.checkout_prices[currency][cycle] != null)
  );
  const billingCycle = availableCycles.includes(preferredCycle)
    ? preferredCycle
    : availableCycles[0] ?? preferredCycle;

  // Current plan version ID, treat as null during scheduled cancellation
  // so all plans show "Get Started" buttons instead of "Current Plan"
  const isCancellationScheduled =
    !!currentSubscription?.cancelled_at &&
    currentSubscription.status !== "CANCELLED" &&
    currentSubscription.status !== "EXPIRED";
  const currentPlanVersionId = isCancellationScheduled || currentSubscription?.status === "EXPIRED"
    ? null
    : (currentSubscription?.plan_version_id ?? null);

  // Selected plan object for the eligibility dialog
  const selectedPlan = useMemo(
    () => sortedPlans.find((p) => p.id === selectedPlanId) ?? null,
    [sortedPlans, selectedPlanId]
  );

  // Handle plan selection → open eligibility dialog
  const handleSelectPlan = useCallback((planVersionId: string) => {
    setSelectedPlanId(planVersionId);
  }, []);

  // Handle eligibility confirmed → create checkout
  const handleConfirmSubscribe = useCallback(
    async (
      planVersionId: string,
      cycle: PlanBillingCycle,
      provider: "RAZORPAY" | "STRIPE" | "PESAPAL"
    ) => {
      setIsSubscribing(true);
      try {
        const result = await createCheckout.mutateAsync({
          plan_version_id: planVersionId,
          billing_cycle: cycle,
          currency,
          trial_days: 0,
          provider,
        });
        setSelectedPlanId(null);
        if (result.short_url) {
          checkoutId.current = result.subscription_id;
          paymentWindowOpenedAt.current = Date.now();
          window.open(result.short_url, "_blank", "noopener,noreferrer");
          toast({
            title: "Payment opened",
            description:
              "Complete payment in the new tab. Return here when done.",
          });
        }
      } catch (err) {
        toast({
          title:
            err instanceof Error ? err.message : "Failed to create checkout",
          variant: "destructive",
        });
      } finally {
        setIsSubscribing(false);
      }
    },
    [currency, createCheckout, toast]
  );

  // Activate free plan
  const handleActivateFreePlan = useCallback(
    async (planVersionId: string) => {
      setIsSubscribing(true);
      try {
        await plansApi.activateFreePlan(planVersionId);
        await refetchSubscription();
        queryClient.invalidateQueries({ queryKey: applicationKeys.all });
        queryClient.invalidateQueries({ queryKey: entitlementKeys.all });
        queryClient.invalidateQueries({ queryKey: sidebarKeys.all });
        toast({ title: "Free plan activated", description: "Your plan is now active." });
      } catch (err) {
        toast({
          title: err instanceof Error ? err.message : "Failed to activate free plan",
          variant: "destructive",
        });
      } finally {
        setIsSubscribing(false);
      }
    },
    [queryClient, refetchSubscription, toast]
  );

  // Cancel subscription
  const handleCancelConfirm = useCallback(async () => {
    if (!currentSubscription) return;
    try {
      await cancelSubscription.mutateAsync(currentSubscription.id);
      setCancelDialogOpen(false);
      toast({ title: "Subscription cancelled" });
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : "Failed to cancel",
        variant: "destructive",
      });
    }
  }, [currentSubscription, cancelSubscription, toast]);

  // Payment visibility polling
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const openedAt = paymentWindowOpenedAt.current;
      if (!openedAt || Date.now() - openedAt > PAYMENT_AWAIT_WINDOW_MS) return;
      paymentWindowOpenedAt.current = null;
      setProcessingPayment(true);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Payment processing poll loop
  useEffect(() => {
    const expectedId = checkoutId.current;
    if (!processingPayment || !expectedId) return;
    const start = Date.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      const sub = await subscriptionsApi.getCurrent().catch(() => null);
      if (stopped) return;
      const confirmed = sub?.external_subscription_id === expectedId &&
        (sub.status === "ACTIVE" || sub.status === "TRIALING");
      if (!confirmed && Date.now() - start < PROCESSING_DURATION_MS) {
        timer = setTimeout(poll, PROCESSING_POLL_INTERVAL_MS);
        return;
      }

      setProcessingPayment(false);
      if (confirmed) {
        void refetchSubscription();
        void queryClient.invalidateQueries({ queryKey: applicationKeys.all });
        void queryClient.invalidateQueries({ queryKey: entitlementKeys.all });
        void queryClient.invalidateQueries({ queryKey: sidebarKeys.all });
        toast({
          title: "Payment successful",
          description: "Your subscription is now active.",
        });
      } else {
        toast({
          title: "Awaiting payment confirmation",
          description: "If you completed checkout, allow time for the payment provider to confirm it.",
        });
      }
    };
    timer = setTimeout(poll, PROCESSING_POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [processingPayment, queryClient, refetchSubscription, toast]);

  return (
    <div className="container mx-auto max-w-7xl py-8">
      {/* Header */}
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Plans</h1>
          <p className="text-muted-foreground">
            Choose a plan to unlock LMS features for your organization.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push("/dashboard/billing/invoices")}
          >
            <FileText className="mr-2 h-4 w-4" />
            Invoices
          </Button>
          <TenantSelector />
        </div>
      </div>

      {/* Current subscription banner */}
      {currentSubscription && (
        <CurrentSubscriptionBanner
          subscription={currentSubscription}
          onCancel={() => setCancelDialogOpen(true)}
          isCancelling={cancelSubscription.isPending}
        />
      )}

      {/* Billing toggle */}
      {availableCycles.length > 1 && (
        <BillingToggle
          availableCycles={availableCycles}
          billingCycle={billingCycle}
          onToggle={setPreferredCycle}
        />
      )}

      {/* Plans comparison table */}
      {plansLoading && (
        <div className="space-y-4">
          <div className="bg-muted/50 h-[400px] w-full animate-pulse rounded-lg" />
        </div>
      )}
      {!plansLoading && sortedPlans.length > 0 && (
        <PlanComparisonTable
          plans={sortedPlans}
          billingCycle={billingCycle}
          currency={currency}
          currentPlanVersionId={currentPlanVersionId}
          entitlements={entitlements}
          onSelectPlan={handleSelectPlan}
          onActivateFreePlan={handleActivateFreePlan}
          planSelectionLocked={signupTrialActive}
          isSubscribing={isSubscribing}
        />
      )}
      {!plansLoading && sortedPlans.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">
              No plans available at the moment.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Eligibility dialog */}
      <EligibilityDialog
        plan={selectedPlan}
        billingCycle={billingCycle}
        currency={currency}
        isOpen={!!selectedPlanId}
        onConfirm={handleConfirmSubscribe}
        onCancel={() => setSelectedPlanId(null)}
        isSubscribing={isSubscribing}
      />

      {/* Cancel subscription dialog */}
      {currentSubscription && (
        <CancelSubscriptionDialog
          subscription={currentSubscription}
          isOpen={cancelDialogOpen}
          onConfirm={handleCancelConfirm}
          onCancel={() => setCancelDialogOpen(false)}
          isPending={cancelSubscription.isPending}
        />
      )}

      {/* Payment processing dialog */}
      <PaymentProcessingDialog isOpen={processingPayment} />
    </div>
  );
}
