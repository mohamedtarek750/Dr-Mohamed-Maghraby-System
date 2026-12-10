import { test, expect, type Page } from "@playwright/test";

const PW = "E2e-Passw0rd!";
const uniq = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

async function signUpAndVerify(page: Page) {
  const email = `patient${uniq()}@test.local`;
  await page.getByRole("button", { name: "حساب جديد" }).click();
  await page.getByLabel("اسمك").fill("مريض تجريبي");
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("رقم الموبايل").fill("01012345678");
  await page.getByLabel("كلمة المرور").fill("patient-pass-1");
  await page.locator('input[type="checkbox"]').first().check();
  await page.getByRole("button", { name: "إنشاء الحساب" }).click();
  const code = (await page.locator("b.font-mono").first().textContent())!.trim();
  await page.getByLabel("رمز التأكيد").fill(code);
  await page.getByRole("button", { name: "تأكيد", exact: true }).click();
  await page.getByRole("button", { name: /ليس الآن/ }).click();
  return email;
}

async function wizardToPayment(page: Page, branch = "المهندسين") {
  await page.goto("/book");
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/book");
  await page.getByRole("button", { name: new RegExp(branch) }).first().click();
  // first available day
  await page.locator("button.bg-ok-soft").first().click();
  // first available period
  await page.locator("button.card", { hasText: "متاح" }).first().click();
  await page.getByRole("button", { name: "التالي" }).click();
  await signUpAndVerify(page);
  await page.getByLabel("الاسم الثلاثي للمريض").fill("محمد أحمد علي");
  await page.getByLabel("السن").fill("35");
  await page.getByLabel("رقم الموبايل").fill(`011${String(Date.now()).slice(-8)}`);
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByText("كشف أول", { exact: true }).click();
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByText("الدخول بأسبقية الحضور داخل الفترة.")).toBeVisible();
  const boxes = page.locator('input[type="checkbox"]');
  for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
  await page.getByRole("button", { name: "المتابعة للدفع" }).click();
}

async function staffLogin(page: Page, email: string) {
  await page.goto("/dashboard/login");
  await page.getByLabel("البريد الإلكتروني").fill(email);
  await page.getByLabel("كلمة المرور").fill(PW);
  await page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await page.waitForURL(/\/dashboard$/);
}

test("site opens in Arabic RTL and switches to English", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("د. محمد مغربي");
  await page.goto("/en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Dr. Mohamed Maghraby");
});

test("full patient booking with a test payment", async ({ page }) => {
  await wizardToPayment(page);
  await page.getByText(/بطاقة بنكية/).click();
  await page.getByRole("button", { name: "تأكيد والدفع" }).click();
  await page.waitForURL(/\/pay\/mock\//);
  await expect(page.getByText(/وضع التجربة/).first()).toBeVisible();
  await page.getByRole("button", { name: "نجاح الدفع" }).click();
  await page.waitForURL(/\/account\/bookings\//);
  await expect(page.getByText("تم تأكيد حجزك")).toBeVisible();
  await expect(page.locator("p.font-mono")).toHaveText(/MM-[A-Z0-9]{4}-[A-Z0-9]{4}/);
});

test("online consultation: residence, nationality and passport set the price", async ({ page }) => {
  await page.goto("/book");
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/book");
  await page.getByRole("button", { name: /أونلاين/ }).first().click();
  await page.locator("button.bg-ok-soft").first().click();
  await signUpAndVerify(page);
  await page.getByLabel("الاسم الثلاثي للمريض").fill("أحمد محمد علي");
  await page.getByLabel("السن").fill("30");
  await page.getByLabel("رقم الموبايل").fill(`011${String(Date.now()).slice(-8)}`);
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByText("كشف أول", { exact: true }).click();
  await page.getByRole("button", { name: "التالي" }).click();
  await page.getByLabel("أين تقيم الآن؟").selectOption("AE");
  await page.getByText("مصري", { exact: true }).click();
  const sharp = (await import("sharp")).default;
  const img = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#ffffff" } }).png().toBuffer();
  await page.locator('input[type="file"]').setInputFiles({ name: "passport.png", mimeType: "image/png", buffer: img });
  await expect(page.getByText("سعر الاستشارة", { exact: true })).toBeVisible();
  await expect(page.getByText(/5,000/)).toBeVisible();
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByText("يحدد فريق العيادة الساعة")).toBeVisible();
});

test("manual transfer confirmed by booking staff", async ({ page, browser }) => {
  await wizardToPayment(page);
  await page.getByText("تحويل إنستاباي أو فودافون كاش").click();
  await page.getByRole("button", { name: "تأكيد والدفع" }).click();
  await page.waitForURL(/\/account\/bookings\//);
  await expect(page.getByText("أكمل التحويل لتأكيد الحجز")).toBeVisible();
  await expect(page.getByText("ارفع إيصال التحويل خلال 20 دقيقة للاحتفاظ بمكانك.")).toBeVisible();
  const wa = page.locator('a[href^="https://wa.me/2"]').first();
  const href = decodeURIComponent((await wa.getAttribute("href"))!);
  expect(href).toContain("رقم الحجز");
  const code = (await page.locator("p.font-mono").first().textContent())!.trim();

  const ctx = await browser.newContext({ ...test.info().project.use, locale: "ar-EG" });
  const staff = await ctx.newPage();
  await staffLogin(staff, "e2e-booking@test.local");
  await staff.goto(`/dashboard/transfers?q=${code}`);
  // staff type the reference and the amount received, read from the banking app
  const due = (await staff.locator("p.text-xl").first().textContent())!.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g, "");
  await staff.getByPlaceholder("رقم العملية (مطلوب)").fill("IP-E2E-1");
  await staff.getByPlaceholder("المبلغ المستلم (مطلوب)").fill(due);
  await staff.getByRole("button", { name: /تأكيد استلام/ }).click();
  await expect(staff.getByText(code)).toHaveCount(0, { timeout: 15000 });
  await ctx.close();
  await page.reload();
  await expect(page.getByText("مؤكد", { exact: true })).toBeVisible();
});

test("staff manual booking in under a minute", async ({ page }) => {
  const t0 = Date.now();
  await staffLogin(page, "e2e-booking@test.local");
  await page.goto("/dashboard/new-booking");
  // pick a date that has sessions: try the next 7 days
  for (let i = 1; i <= 8; i++) {
    const d = new Date(Date.now() + i * 86400_000).toISOString().slice(0, 10);
    const day = page.locator(`button[data-date="${d}"]`);
    if (!(await day.isVisible())) await page.getByRole("button", { name: "الشهر التالي" }).click();
    await day.click();
    const none = page.getByText("لا توجد فترات في هذا اليوم.");
    const slot = page.locator("button.rounded-xl", { hasText: /م|ص/ }).first();
    await expect(none.or(slot)).toBeVisible();
    await page.waitForTimeout(300);
    if (await slot.isVisible()) { await slot.click(); break; }
  }
  await page.getByPlaceholder("ابحث برقم الموبايل أو الاسم").fill("01234567890");
  await page.getByPlaceholder("الاسم", { exact: true }).fill("مريض واتساب");
  await page.getByPlaceholder("السن").fill("40");
  await page.getByRole("button", { name: "نقدي" }).click();
  await page.getByRole("button", { name: "حفظ كحجز مؤكد" }).click();
  await page.waitForURL(/\/dashboard\/bookings\/[0-9a-f-]{36}/);
  await expect(page.getByText("مؤكد").first()).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(60_000);
});

test("confirmation staff sets a call status and cannot change bookings", async ({ page }) => {
  await staffLogin(page, "e2e-confirm@test.local");
  // menu shows only what the role allows (mobile: open the menu first)
  await page.getByRole("button", { name: "القائمة" }).click();
  await expect(page.getByRole("link", { name: "مكالمات التأكيد" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "حجز جديد" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "المالية" })).toHaveCount(0);
  // find a day with bookings (the e2e flows above created some)
  for (let i = 0; i <= 31; i++) {
    const d = new Date(Date.now() + i * 86400_000).toISOString().slice(0, 10);
    await page.goto(`/dashboard/calls?date=${d}`);
    if (await page.getByRole("button", { name: "أكد الحضور" }).first().isVisible().catch(() => false)) break;
  }
  await page.getByRole("button", { name: "أكد الحضور" }).first().click();
  await expect(page.getByRole("button", { name: "أكد الحضور" }).first()).toHaveAttribute("aria-pressed", "true");
  await page.goto("/dashboard/new-booking");
  await expect(page).toHaveURL(/denied=1/);
});
