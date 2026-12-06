import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { backupAfterWrite } from "@/lib/backups";
import { deleteStudentReflections, errorResponse, json, readBody, type StoreEnv } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function POST(request:Request) {
 try {
  const env = await getAuthEnv();
  const session = await requireTeacher(request,env);
  assertMutation(request,session);
  const {deleted,classroomId} = await deleteStudentReflections(env as StoreEnv,session,await readBody(request,192_000));
  if (deleted) await backupAfterWrite(env as StoreEnv,classroomId);
  return json({deleted});
 } catch (error) { return errorResponse(error); }
}
