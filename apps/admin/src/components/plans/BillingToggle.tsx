"use client";

import { cn } from "@open-mtlms/core";
import type { PlanBillingCycle } from "@/lib/api/plans";

const CYCLE_LABELS: Record<PlanBillingCycle, string> = {
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
  TWO_YEARLY: "Every 2 years",
};

interface BillingToggleProps {
  availableCycles: PlanBillingCycle[];
  billingCycle: PlanBillingCycle;
  onToggle: (cycle: PlanBillingCycle) => void;
}

export function BillingToggle({
  availableCycles,
  billingCycle,
  onToggle,
}: BillingToggleProps) {
  return (
    <div className="mb-8 flex items-center justify-center gap-3">
      {availableCycles.map((cycle) => (
        <button
          key={cycle}
          type="button"
          aria-pressed={billingCycle === cycle}
          onClick={() => onToggle(cycle)}
          className={cn(
            "rounded-full px-5 py-2 text-sm font-medium transition-colors",
            billingCycle === cycle
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground hover:text-foreground"
          )}
        >
          {CYCLE_LABELS[cycle]}
        </button>
      ))}
    </div>
  );
}
