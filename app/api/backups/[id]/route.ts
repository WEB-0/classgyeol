import { getAuthEnv, requireTeacher } from "@/lib/auth";
import { errorResponse, type StoreEnv } from "@/lib/store";
import { downloadBackup } from "@/lib/backups";
export const dynamic = "force-dynamic";
export async function GET(request:Request,context:{params:Promise<{id:string}>|{id:string}}){try{const env=await getAuthEnv();return await downloadBackup(env as StoreEnv,await requireTeacher(request,env),(await context.params).id);}catch(error){return errorResponse(error);}}
