import { getAuthEnv } from "../../../lib/auth";
import { handleAi, type AiEnv } from "../../../lib/ai";
export const dynamic = "force-dynamic";
async function handle(request:Request){return handleAi(request,await getAuthEnv() as AiEnv);}
export const GET=handle;
export const POST=handle;
