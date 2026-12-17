import { loadClinicShared as loadClinic } from "@/server/services/clinic";
import { json } from "../_lib";

export async function GET() {
  return json(async () => {
    const c = await loadClinic();
    return c.branches.map((b) => ({ id: b.id, slug: b.slug, nameAr: b.nameAr, nameEn: b.nameEn, addressAr: b.addressAr, addressEn: b.addressEn, mapUrl: b.mapUrl, isOnline: b.isOnline, prices: b.prices, periods: b.periods }));
  });
}
