export const TZ = "Africa/Cairo";

export const env = {
  appUrl: () =>
    (process.env.APP_URL ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
    ).replace(/\/$/, ""),
  authSecret: () => {
    const s = process.env.AUTH_SECRET;
    if (!s && process.env.NODE_ENV === "production" && !process.env.NEXT_PHASE) throw new Error("AUTH_SECRET missing");
    return s || "dev-secret";
  },
  isProd: () => process.env.VERCEL_ENV === "production",
  paymentProvider: () => (process.env.PAYMENT_PROVIDER || "mock") as "mock" | "paymob",
  allowMock: () => process.env.ALLOW_MOCK_PAYMENTS === "true",
  emailProvider: () => (process.env.EMAIL_PROVIDER || "log") as "log" | "resend" | "gmail",
  staff2fa: () => process.env.STAFF_2FA_REQUIRED === "true",
  phoneVerification: () => process.env.PHONE_VERIFICATION_ENABLED === "true",
  /** Codes (password reset, sign-in, invites) appear on screen only on a developer's own machine, or when
   *  SHOW_DEV_CODES=true is set on purpose. Never on any deployed site (production or preview builds). */
  showCodesOnScreen: () => process.env.SHOW_DEV_CODES === "true" || (process.env.NODE_ENV !== "production" && !process.env.VERCEL_ENV),
};
