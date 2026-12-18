import { z } from "zod";
import { countLook, sharedAvailability } from "@/server/web/availability";
import { clientIp } from "@/server/web/current";
import { json } from "../../../_lib";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return json(async () => { countLook(await clientIp()); return sharedAvailability(z.string().uuid().parse(id)); });
}
