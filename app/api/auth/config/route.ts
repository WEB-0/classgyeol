import { createAuthConfig, jsonError } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try { return await createAuthConfig(request); } catch (error) { return jsonError(error); }
}
