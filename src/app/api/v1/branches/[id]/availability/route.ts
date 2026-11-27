import { z } from "zod";
import { branchAvailability } from "@/server/services/schedule";
import { json } from "../../../_lib";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return json(async () => branchAvailability(z.string().uuid().parse(id)));
}
