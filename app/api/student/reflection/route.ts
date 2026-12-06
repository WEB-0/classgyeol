import { assertMutation, getAuthEnv, requireSession } from "@/lib/auth";
import { errorResponse, json, readBody, saveStudentReflection, type StoreEnv } from "@/lib/store";
import { backupAfterWrite } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function POST(request:Request){try{const env=await getAuthEnv(),session=await requireSession(request,env);assertMutation(request,session);const saved=await saveStudentReflection(env as StoreEnv,session,await readBody(request,8000));return json({...saved,backup:await backupAfterWrite(env as StoreEnv,session.classroomId!)});}catch(error){return errorResponse(error);}}
