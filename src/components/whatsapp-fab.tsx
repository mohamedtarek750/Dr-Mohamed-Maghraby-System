import { L } from "@/lib/l";

/** Floating WhatsApp button, bottom-right on every public page. */
export function WhatsAppFab({ locale }: { locale: string }) {
  const msg = L(locale, "السلام عليكم، أريد الاستفسار عن حجز موعد مع د. محمد مغربي.", "Hello, I would like to ask about booking an appointment with Dr. Mohamed Maghraby.");
  return (
    <a href={`https://wa.me/201020805974?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener"
      aria-label={L(locale, "تواصل معنا على واتساب", "Chat with us on WhatsApp")}
      className="wa-fab fixed bottom-5 right-5 z-50 grid h-14 w-14 place-items-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-105 focus-visible:outline-offset-4"
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
      <svg viewBox="0 0 32 32" className="h-8 w-8" fill="currentColor" aria-hidden>
        <path d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6a10.6 10.6 0 0 1-5.4-1.5l-.4-.2-3.9 1 1-3.8-.2-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7 0a8.7 8.7 0 0 1-4.3-3.8c-.3-.6.3-.5.9-1.7.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.7 3.7 0 0 0-1.1 2.7 6.4 6.4 0 0 0 1.3 3.4 14.7 14.7 0 0 0 5.6 5c2.1.9 2.9 1 4 .8a3.4 3.4 0 0 0 2.2-1.6 2.8 2.8 0 0 0 .2-1.6c-.1-.1-.3-.2-.6-.4z" />
      </svg>
    </a>
  );
}
