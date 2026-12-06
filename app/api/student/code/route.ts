import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { errorResponse, json, ownedClass, readBody, rotateStudentCode, type StoreEnv } from "@/lib/store";
import { backupAfterWrite } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function POST(request:Request){try{const env=await getAuthEnv(),session=await requireTeacher(request,env);assertMutation(request,session);const result=await rotateStudentCode(env as StoreEnv,session,await readBody(request,2000)),row=await ownedClass(env as StoreEnv,session);return json({...result,backup:row?await backupAfterWrite(env as StoreEnv,row.id):null});}catch(error){return errorResponse(error);}}
