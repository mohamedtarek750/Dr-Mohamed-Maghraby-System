import { afterEach, describe, expect, it, vi } from "vitest";
import { __test, type EmailProvider, type EmailMessage } from "@/server/providers/email";

const msg: EmailMessage = { to: "p@test.local", subject: "S", text: "T" };
const ok = (name: string): EmailProvider & { got: EmailMessage[] } => ({ name, got: [], async send(m) { this.got.push(m); } });
const bad = (name: string, why: string): EmailProvider => ({ name, async send() { throw new Error(why); } });

describe("email from the clinic domain, with the clinic mailbox as a reserve", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("the domain carries the message when it works; the mailbox is not used", async () => {
    const first = ok("resend"), second = ok("gmail");
    expect(await new __test.DomainThenMailbox(first, second).send(msg)).toBeUndefined();
    expect(first.got.length).toBe(1);
    expect(second.got.length).toBe(0);
  });

  it("when the domain refuses, the same message leaves from the mailbox and the reason is kept", async () => {
    const second = ok("gmail");
    const r = await new __test.DomainThenMailbox(bad("resend", "resend 403"), second).send(msg);
    expect(second.got).toEqual([msg]);
    expect(r).toEqual({ via: "gmail", note: expect.stringContaining("resend 403") });
  });

  it("when both fail the message is reported as failed with both reasons", async () => {
    await expect(new __test.DomainThenMailbox(bad("resend", "resend 500"), bad("gmail", "no login")).send(msg)).rejects.toThrow(/resend 500.*gmail: no login/);
  });

  it("the sender shows the clinic name and replies go to the clinic mailbox", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("EMAIL_FROM", "clinic@clinic.test");
    vi.stubEnv("EMAIL_FROM_NAME", "Clinic Name");
    vi.stubEnv("GMAIL_USER", "inbox@mail.test");
    vi.stubEnv("GMAIL_APP_PASSWORD", "");
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; }));
    const { emailProvider } = await import("@/server/providers/email");
    await emailProvider().send(msg);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].body.from).toBe("Clinic Name <clinic@clinic.test>");
    expect(calls[0].body.reply_to).toBe("inbox@mail.test");
    expect(calls[0].body.to).toEqual(["p@test.local"]);
  });
});
