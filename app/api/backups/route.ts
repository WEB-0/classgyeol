import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { errorResponse, json, readBody, StoreError, type StoreEnv } from "@/lib/store";
import { backupList, manualBackup, restoreBackup } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function GET(request:Request){try{const env=await getAuthEnv();return json(await backupList(env as StoreEnv,await requireTeacher(request,env)));}catch(error){return errorResponse(error);}}
export async function POST(request:Request){try{const env=await getAuthEnv(),session=await requireTeacher(request,env);assertMutation(request,session);const body=await readBody(request,4000);if(body.action==="create")return json(await manualBackup(env as StoreEnv,session));if(body.action==="restore")return json(await restoreBackup(env as StoreEnv,session,body));throw new StoreError(400,"백업 작업을 확인해 주세요.");}catch(error){return errorResponse(error);}}
