import "server-only";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";

export type CurrentUser = {
  id: number;
  name: string;
  email: string;
};

export async function getCurrentUser(): Promise<CurrentUser> {
  "use cache: private";

  const user = await getSessionUser();
  if (!user) {
    redirect("/auth/expired");
  }

  return user;
}
