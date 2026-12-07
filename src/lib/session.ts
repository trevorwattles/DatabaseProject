// The app's entry point into the data-access layer: who is signed in, which
// org and location they act for, and their role. Every page and server action
// gets its OrgContext from here, so every query is scoped to that org.
import { and, asc, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/auth";
import { db } from "@/db";
import { locations, memberships, organizations } from "@/db/schema";
import { DomainError, type OrgContext } from "@/server/context";

export type Role = "owner" | "manager" | "staff";
const rank: Record<Role, number> = { staff: 0, manager: 1, owner: 2 };
export const atLeast = (role: Role, min: Role) => rank[role] >= rank[min];

export async function currentUser() {
  // Request-time only: Auth.js uses crypto randomness, which can't be prerendered.
  await connection();
  const session = await auth();
  return session?.user?.id ? { id: session.user.id, email: session.user.email ?? "", name: session.user.name } : null;
}

/** For pages: redirects to sign-in or onboarding when needed. */
export async function requireMember() {
  const user = await currentUser();
  if (!user) redirect("/signin");

  // MVP: one org per user, one location per org (multi-location is stretch).
  const [m] = await db
    .select({ role: memberships.role, org: organizations })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(and(eq(memberships.userId, user.id), isNull(memberships.removedAt)))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!m) redirect("/onboarding");

  const [location] = await db
    .select()
    .from(locations)
    .where(eq(locations.organizationId, m.org.id))
    .orderBy(asc(locations.createdAt))
    .limit(1);
  if (!location) redirect("/onboarding");

  const ctx: OrgContext = { organizationId: m.org.id, userId: user.id };
  return { user, role: m.role as Role, org: m.org, location, ctx };
}

/** For server actions: like requireMember, plus a minimum role. */
export async function requireRole(min: Role) {
  const member = await requireMember();
  if (!atLeast(member.role, min)) {
    throw new DomainError(`Only a ${min} or owner can do that`);
  }
  return member;
}
