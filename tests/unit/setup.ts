process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://app:app@localhost:5432/clinic_test";
process.env.AUTH_SECRET = "test-secret";
process.env.PAYMENT_PROVIDER = "mock";
process.env.EMAIL_PROVIDER = "log";
process.env.APP_URL = "http://127.0.0.1:1"; // unreachable: mock webhook falls back to the direct code path
process.env.PAYMOB_HMAC_SECRET = "hmac-test";
