import { sessionResponse, jsonError } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try { return await sessionResponse(request); } catch (error) { return jsonError(error); }
}
