import { z } from "zod";
import { branchAvailability } from "@/server/services/schedule";
import { rateLimit } from "@/server/lib/audit";
import { clientIp } from "@/server/web/current";
import { json } from "../../../_lib";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return json(async () => { await rateLimit(`avail:${await clientIp()}`, 120, 60); return branchAvailability(z.string().uuid().parse(id)); });
}
