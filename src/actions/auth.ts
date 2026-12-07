"use server";

import { redirect } from "next/navigation";
import { signIn, signOut } from "@/auth";
import { db } from "@/db";
import { runAction, str, type ActionState } from "@/lib/action";
import { currentUser } from "@/lib/session";
import { createOrganization } from "@/server/catalog";

export async function signInWithGoogle() {
  await signIn("google", { redirectTo: "/dashboard" });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

export async function onboard(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const result = await runAction(async () => {
    await createOrganization(db, user.id, {
      name: str(form, "name"),
      locationName: str(form, "locationName"),
      timezone: str(form, "timezone") || "America/Denver",
    });
  });
  if (result?.error) return result;
  redirect("/dashboard");
}
