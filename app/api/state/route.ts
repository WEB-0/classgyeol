import { assertMutation, getAuthEnv, requireSession, requireTeacher } from "@/lib/auth";
import { errorResponse, getState, json, ownedClass, readBody, saveTeacherState, type StoreEnv } from "@/lib/store";
import { backupAfterWrite } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function GET(request:Request){try{const env=await getAuthEnv();return json(await getState(env as StoreEnv,await requireSession(request,env)));}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{const env=await getAuthEnv(),session=await requireTeacher(request,env);assertMutation(request,session);const saved=await saveTeacherState(env as StoreEnv,session,await readBody(request));const row=await ownedClass(env as StoreEnv,session);return json({...saved,backup:row?await backupAfterWrite(env as StoreEnv,row.id):null});}catch(error){return errorResponse(error);}}
