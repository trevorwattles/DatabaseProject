// Auth.js with Google sign-in and database sessions (users, accounts and
// sessions live in Postgres next to memberships).
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { db } from "@/db";
import { accounts, sessions, users } from "@/db/schema";

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

/** Local-only shortcut for testing without Google keys. Never on in production. */
export const devLoginEnabled =
  process.env.NODE_ENV !== "production" && process.env.DEV_LOGIN === "1";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: DrizzleAdapter(db, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
  }),
  session: { strategy: "database" },
  providers: googleEnabled
    ? [
        // Google verifies email addresses, so a seeded user (same email) can
        // sign in and keep their membership.
        Google({ allowDangerousEmailAccountLinking: true }),
      ]
    : [],
  pages: { signIn: "/signin" },
  trustHost: true,
});
