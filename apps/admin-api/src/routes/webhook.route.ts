import { Router } from "express";

import { asyncHandler } from "../utils/asynchandler";
import * as webhookController from "../controllers/webhook.controller";

const router: Router = Router();

router.post(
  "/razorpay/subscription",
  asyncHandler(webhookController.razorpaySubscriptionWebhook)
);

router.post(
  "/stripe/subscription",
  asyncHandler(webhookController.stripeSubscriptionWebhook)
);

router.get(
  "/pesapal/subscription",
  asyncHandler(webhookController.pesapalSubscriptionWebhook)
);

router.post(
  "/pesapal/subscription",
  asyncHandler(webhookController.pesapalSubscriptionWebhook)
);

export default router;
