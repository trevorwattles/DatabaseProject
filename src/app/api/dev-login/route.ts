// Dev-only sign-in: creates a real database session for an email, the same
// row Auth.js would create after Google sign-in. 404 unless DEV_LOGIN=1 and
// not in production.
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { devLoginEnabled } from "@/auth";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";

export async function POST(request: Request) {
  if (!devLoginEnabled) return new NextResponse(null, { status: 404 });

  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) return NextResponse.redirect(new URL("/signin?error=email", request.url), 303);

  const [user] = await db
    .insert(users)
    .values({ email, name: email.split("@")[0] })
    .onConflictDoUpdate({ target: users.email, set: { email } })
    .returning();
  const sessionToken = randomUUID();
  const expires = new Date(Date.now() + 30 * 86_400_000);
  await db.insert(sessions).values({ sessionToken, userId: user.id, expires });

  (await cookies()).set("authjs.session-token", sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires,
  });
  return NextResponse.redirect(new URL("/dashboard", request.url), 303);
}
