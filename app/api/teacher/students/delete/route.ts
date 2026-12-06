import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { backupAfterWrite } from "@/lib/backups";
import { deleteStudent, errorResponse, json, readBody, type StoreEnv } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function POST(request:Request) {
 try {
  const env = await getAuthEnv();
  const session = await requireTeacher(request,env);
  assertMutation(request,session);
  const {classroomId,...result} = await deleteStudent(env as StoreEnv,session,await readBody(request,2000));
  // Earlier snapshot files were removed with the student; keep one of the remaining class.
  return json({...result,backup:await backupAfterWrite(env as StoreEnv,classroomId)});
 } catch (error) { return errorResponse(error); }
}
