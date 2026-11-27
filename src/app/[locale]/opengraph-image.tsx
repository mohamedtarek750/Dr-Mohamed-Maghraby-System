import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Dr. Mohamed Maghraby — Neurology and Psychiatry";

export default async function OG({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const en = locale === "en";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", background: "#FAF7F5", color: "#141414" }}>
        <div style={{ fontSize: 76, fontWeight: 700 }}>Dr. Mohamed Maghraby</div>
        <div style={{ width: 160, height: 6, background: "#A32035", borderRadius: 6, margin: "28px 0" }} />
        <div style={{ fontSize: 38, color: "#4a4a4a" }}>{en ? "Neurology & Psychiatry · Mohandessin · New Cairo · Online" : "Neurology & Psychiatry — Book online"}</div>
      </div>
    ),
    size,
  );
}
