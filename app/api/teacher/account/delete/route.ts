import { assertMutation, clearSession, getAuthEnv, requireTeacher } from "@/lib/auth";
import { deleteTeacherAccount, errorResponse, json, readBody, type StoreEnv } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function POST(request:Request) {
 try {
  const env = await getAuthEnv();
  const session = await requireTeacher(request,env);
  assertMutation(request,session);
  const result = await deleteTeacherAccount(env as StoreEnv,session,await readBody(request,2000));
  return json(result,200,{"Set-Cookie":await clearSession(request,env)});
 } catch (error) { return errorResponse(error); }
}
