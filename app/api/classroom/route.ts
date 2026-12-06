import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { createClassroom, errorResponse, json, readBody, type StoreEnv } from "@/lib/store";
import { backupAfterWrite } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function POST(request:Request){try{const env=await getAuthEnv(),session=await requireTeacher(request,env);assertMutation(request,session);const result=await createClassroom(env as StoreEnv,session,await readBody(request,16000));return json({...result,backup:await backupAfterWrite(env as StoreEnv,result.classroom!.id)},201);}catch(error){return errorResponse(error);}}
