import { Router } from "express";
import { openIntegration, sealIntegration } from "@open-mtlms/db/platform-integrations";
import { z } from "zod";

import config from "../config";
import { db } from "../db/connection";
import { BadRequestError } from "../errors/bad-request.error";
import { authenticateAdmin, requireRole } from "../middlewares/admin.auth.middleware";
import { asyncHandler } from "../utils/asynchandler";
import { HttpSuccessStatus, sendSuccessResponse } from "../utils/response.util";
import emailDeliveryRouter from "./email-delivery.route";

const providerSchema = z.enum(["email", "ai"]);
const secret = z.string().trim().min(1).max(4096);

const emailSchema = z.object({
  region: z.string().trim().regex(/^[a-z]{2}(?:-[a-z]+)+-\d+$/),
  fromEmail: z.string().trim().email().max(254),
  accessKeyId: z.string().trim().regex(/^[A-Z0-9]{16,128}$/),
  secretAccessKey: secret,
}).strict();

const aiSchema = z.object({
  baseUrl: z.string().trim().url().max(512).refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  }).transform((value) => value.replace(/\/+$/, "")),
  textModel: z.string().trim().min(1).max(200),
  apiKey: secret,
}).strict();

const router: Router = Router();
router.use(asyncHandler(authenticateAdmin), asyncHandler(requireRole("SUPERADMIN")));
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.use("/email-delivery", emailDeliveryRouter);

router.get("/", asyncHandler(async (_req, res) => {
  const rows = await db.selectFrom("platform_integrations")
    .select(["provider", "settings_ciphertext"])
    .execute();
  const email = rows.find((row) => row.provider === "email");
  const ai = rows.find((row) => row.provider === "ai");
  const emailSettings = email && openIntegration("email", email.settings_ciphertext, config.CREDENTIALS_ENCRYPTION_KEY);
  const aiSettings = ai && openIntegration("ai", ai.settings_ciphertext, config.CREDENTIALS_ENCRYPTION_KEY);
  sendSuccessResponse({
    res,
    statusCode: HttpSuccessStatus.OK,
    data: {
      email: emailSettings ? { region: emailSettings.region, fromEmail: emailSettings.fromEmail } : null,
      ai: aiSettings ? { baseUrl: aiSettings.baseUrl, textModel: aiSettings.textModel } : null,
    },
  });
}));

router.put("/:provider", asyncHandler(async (req, res) => {
  const provider = providerSchema.safeParse(req.params.provider);
  if (!provider.success) throw new BadRequestError("Unknown integration");

  let ciphertext: string;
  if (provider.data === "email") {
    const email = emailSchema.safeParse(req.body);
    if (!email.success) throw new BadRequestError("Enter a valid SES region, verified sender address, and access keys.");
    ciphertext = sealIntegration("email", email.data, config.CREDENTIALS_ENCRYPTION_KEY);
  } else {
    const ai = aiSchema.safeParse(req.body);
    if (!ai.success) throw new BadRequestError("Enter a valid HTTPS provider URL, model name, and API key.");
    ciphertext = sealIntegration("ai", ai.data, config.CREDENTIALS_ENCRYPTION_KEY);
  }

  await db.insertInto("platform_integrations")
    .values({ provider: provider.data, settings_ciphertext: ciphertext })
    .onConflict((conflict) => conflict.column("provider").doUpdateSet({
      settings_ciphertext: ciphertext,
      updated_at: new Date(),
    }))
    .execute();
  sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { saved: true } });
}));

router.delete("/:provider", asyncHandler(async (req, res) => {
  const provider = providerSchema.safeParse(req.params.provider);
  if (!provider.success) throw new BadRequestError("Unknown integration");
  await db.deleteFrom("platform_integrations").where("provider", "=", provider.data).execute();
  sendSuccessResponse({ res, statusCode: HttpSuccessStatus.OK, data: { saved: false } });
}));

export default router;
