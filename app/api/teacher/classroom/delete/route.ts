import { assertMutation, getAuthEnv, requireTeacher } from "@/lib/auth";
import { deleteClassroom, errorResponse, json, readBody, type StoreEnv } from "@/lib/store";

export const dynamic = "force-dynamic";
export async function POST(request:Request) {
 try {
  const env = await getAuthEnv();
  const session = await requireTeacher(request,env);
  assertMutation(request,session);
  return json(await deleteClassroom(env as StoreEnv,session,await readBody(request,2000)));
 } catch (error) { return errorResponse(error); }
}
