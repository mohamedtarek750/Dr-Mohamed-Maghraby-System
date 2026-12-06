import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "عيادات د. محمد مغربي",
    short_name: "د. محمد مغربي",
    description: "حجز مواعيد د. محمد مغربي — مخ وأعصاب وطب نفسي",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF7F5",
    theme_color: "#A32035",
    dir: "rtl",
    lang: "ar",
    icons: [
      { src: "/icons/icon-192.png?v=3", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png?v=3", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
