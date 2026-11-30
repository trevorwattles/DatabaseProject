// 4a. Tenancy and auth.
import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { orgId, pk, timestamps, tstz } from "./_shared";
import { membershipRole, posProvider } from "./enums";

export const organizations = pgTable("organizations", {
  id: pk(),
  name: text("name").notNull(),
  ...timestamps,
});

export const locations = pgTable(
  "locations",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    name: text("name").notNull(),
    /** IANA zone, for local-day reports. */
    timezone: text("timezone").notNull().default("America/Denver"),
    /** Null until linked to a Square location. */
    squareLocationId: text("square_location_id"),
    ...timestamps,
  },
  (t) => [
    unique("locations_org_id_uk").on(t.organizationId, t.id),
    unique("locations_square_location_uk").on(
      t.organizationId,
      t.squareLocationId,
    ),
  ],
);

// --- Auth.js adapter tables (database sessions). Property names follow the
// @auth/drizzle-adapter shape; column names stay snake_case.

export const users = pgTable("users", {
  id: pk(),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: tstz("email_verified"),
  image: text("image"),
  ...timestamps,
});

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index("accounts_user_idx").on(t.userId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: tstz("expires").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * A user's role in an organization. Other tables record who did something with
 * a composite FK (organization_id, user_id) -> memberships, so the actor must be
 * a member of the same org. Memberships are therefore never hard-deleted;
 * set removed_at instead.
 */
export const memberships = pgTable(
  "memberships",
  {
    id: pk(),
    organizationId: orgId().references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: membershipRole("role").notNull(),
    removedAt: tstz("removed_at"),
    ...timestamps,
  },
  (t) => [
    unique("memberships_org_user_uk").on(t.organizationId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

/** Square connection: one per organization (merchant). */
export const posConnections = pgTable(
  "pos_connections",
  {
    id: pk(),
    organizationId: orgId()
      .references(() => organizations.id)
      .unique("pos_connections_org_uk"),
    provider: posProvider("provider").notNull().default("square"),
    merchantId: text("merchant_id").notNull().unique(),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    expiresAt: tstz("expires_at").notNull(),
    revokedAt: tstz("revoked_at"),
    ...timestamps,
  },
);

/** FK helper: an actor column that must be a member of the row's org. */
export function memberFk(
  name: string,
  orgColumn: Parameters<typeof foreignKey>[0]["columns"][number],
  userColumn: Parameters<typeof foreignKey>[0]["columns"][number],
) {
  return [
    foreignKey({
      name: `${name}_fk`,
      columns: [orgColumn, userColumn],
      foreignColumns: [memberships.organizationId, memberships.userId],
    }),
    index(`${name}_idx`).on(userColumn),
  ] as const;
}
