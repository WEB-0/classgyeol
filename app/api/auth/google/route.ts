import { googleLogin, jsonError } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try { return await googleLogin(request); } catch (error) { return jsonError(error); }
}
