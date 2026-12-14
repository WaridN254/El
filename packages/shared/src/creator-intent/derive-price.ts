import { USD_REVENUE_TARGETS, type QuizAnswers, type UsdRevenueTarget } from "./types";

const [starter, growing, established, scaling] = USD_REVENUE_TARGETS;
const revenueTargets = new Map<string, UsdRevenueTarget>([
  ...USD_REVENUE_TARGETS.map((target) => [target, target] as const),
  ["Below ₹50k", starter],
  ["₹50k–₹2L", growing],
  ["₹2L–₹10L", established],
  ["₹10L+", scaling],
]);

export function normalizeRevenueTarget(value: string): UsdRevenueTarget | undefined {
  return revenueTargets.get(value);
}

const pricesUSD = {
  [starter]: { live: 19, testSeries: 4, community: 3, recorded: 6 },
  [growing]: { live: 59, testSeries: 6, community: 6, recorded: 12 },
  [established]: { live: 179, testSeries: 12, community: 12, recorded: 35 },
  [scaling]: { live: 349, testSeries: 19, community: 19, recorded: 59 },
};

export function derivePriceUSD(
  revenueIntent: QuizAnswers["revenue_intent"],
  courseType: QuizAnswers["course_type"],
): number {
  const target = normalizeRevenueTarget(revenueIntent);
  if (!target) throw new Error("Invalid onboarding income target");

  const price = pricesUSD[target];
  switch (courseType) {
    case "Live classes":
    case "Cohort programs":
    case "Mentorship":
      return price.live;
    case "Test series":
      return price.testSeries;
    case "Community":
      return price.community;
    case "Recorded courses":
      return price.recorded;
  }
}
