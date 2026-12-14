"use client";

import { Badge, Button, cn } from "@open-mtlms/core";
import { ArrowUp, Check, Loader2, Zap } from "lucide-react";

import type { PlanBillingCycle, PlanWithProducts } from "@/lib/api/plans";

type PlanRelation = "current" | "upgrade" | "downgrade" | "new";

interface PlanColumnHeaderProps {
  plan: PlanWithProducts;
  billingCycle: PlanBillingCycle;
  currency: "INR" | "USD";
  relation: PlanRelation;
  onSelect: (planVersionId: string) => void;
  onActivateFreePlan?: (planVersionId: string) => void;
  planSelectionLocked?: boolean;
  isSubscribing: boolean;
}

function formatPrice(amount: number, currency: "INR" | "USD"): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function PlanColumnHeader({
  plan,
  billingCycle,
  currency,
  relation,
  onSelect,
  onActivateFreePlan,
  planSelectionLocked,
  isSubscribing,
}: PlanColumnHeaderProps) {
  const isFree = plan.purchase_mode === "FREE";
  const prices = plan.checkout_prices?.[currency];
  const price = prices?.[billingCycle];
  const monthly = prices?.MONTHLY;
  const months = billingCycle === "MONTHLY" ? 1 : billingCycle === "YEARLY" ? 12 : 24;
  const priceSuffix = billingCycle === "MONTHLY" ? "/mo" : billingCycle === "YEARLY" ? "/yr" : "/2yr";
  const savings = monthly && price != null && months > 1
    ? Math.min(99, Math.round((1 - price / (monthly * months)) * 100))
    : 0;
  const isCurrent = relation === "current";

  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3 px-4 py-6",
        isCurrent && "bg-primary/5"
      )}
    >
      {/* Plan name + badge */}
      <div className="flex items-center gap-2">
        <h3 className="text-lg font-semibold">{plan.plan_name}</h3>
        {isCurrent && (
          <Badge variant="default" className="text-[10px]">
            Current
          </Badge>
        )}
      </div>

      {/* Description */}
      {plan.plan_description && (
        <p className="text-muted-foreground text-center text-xs">
          {plan.plan_description}
        </p>
      )}

      {/* Price */}
      {isFree ? (
        <p className="text-3xl font-bold tracking-tight">Free</p>
      ) : price != null ? (
        <div className="text-center">
          <div className="flex items-baseline justify-center gap-1">
            <span className="text-3xl font-bold tracking-tight">{formatPrice(price, currency)}</span>
            <span className="text-muted-foreground text-sm">{priceSuffix}</span>
          </div>
          {months > 1 && (
            <p className="text-muted-foreground mt-0.5 text-xs">≈ {formatPrice(price / months, currency)}/mo</p>
          )}
          {savings > 0 && <p className="text-primary mt-0.5 text-xs">Save {savings}% vs. monthly</p>}
          <p className="text-muted-foreground mt-0.5 text-xs">+18% taxes applicable</p>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">Unavailable for this billing period</p>
      )}

      {/* CTA */}
      {!isFree && price == null ? null : planSelectionLocked ? (
        <Button variant="outline" size="sm" disabled className="w-full max-w-[160px]">
          Available after trial
        </Button>
      ) : isCurrent ? (
        <Button variant="outline" size="sm" disabled className="w-full max-w-[160px]">
          <Check className="mr-1.5 h-3.5 w-3.5" />
          Current Plan
        </Button>
      ) : isFree ? (
        <Button
          size="sm"
          onClick={() => onActivateFreePlan ? onActivateFreePlan(plan.id) : onSelect(plan.id)}
          disabled={isSubscribing}
          className="w-full max-w-[160px]"
        >
          {isSubscribing ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Zap className="mr-1.5 h-3.5 w-3.5" />
          )}
          Get Started
        </Button>
      ) : relation === "downgrade" ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onSelect(plan.id)}
          disabled={isSubscribing}
          className="w-full max-w-[160px]"
        >
          {isSubscribing ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowUp className="mr-1.5 h-3.5 w-3.5 rotate-180" />
          )}
          Downgrade
        </Button>
      ) : (
        <Button
          size="sm"
          onClick={() => onSelect(plan.id)}
          disabled={isSubscribing}
          className="w-full max-w-[160px]"
        >
          {isSubscribing ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Zap className="mr-1.5 h-3.5 w-3.5" />
          )}
          {relation === "upgrade" ? "Upgrade" : "Get Started"}
        </Button>
      )}
    </div>
  );
}
