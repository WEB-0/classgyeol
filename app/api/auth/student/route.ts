import { studentLogin, jsonError } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try { return await studentLogin(request); } catch (error) { return jsonError(error); }
}
