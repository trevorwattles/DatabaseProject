CREATE TYPE "public"."count_kind" AS ENUM('opening', 'regular');--> statement-breakpoint
CREATE TYPE "public"."count_status" AS ENUM('draft', 'submitted');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('pending_review', 'confirmed');--> statement-breakpoint
CREATE TYPE "public"."membership_role" AS ENUM('owner', 'manager', 'staff');--> statement-breakpoint
CREATE TYPE "public"."movement_type" AS ENUM('opening_balance', 'sale', 'waste', 'count_adjustment', 'delivery', 'void');--> statement-breakpoint
CREATE TYPE "public"."pos_provider" AS ENUM('square');--> statement-breakpoint
CREATE TYPE "public"."purchase_order_status" AS ENUM('draft', 'sent', 'partially_received', 'received', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."unit_dimension" AS ENUM('mass', 'volume', 'count', 'package');--> statement-breakpoint
CREATE TYPE "public"."unmapped_kind" AS ENUM('variation', 'modifier');--> statement-breakpoint
CREATE TYPE "public"."waste_reason" AS ENUM('dropped', 'expired', 'burnt', 'spoiled', 'overproduced', 'other');--> statement-breakpoint
CREATE TYPE "public"."webhook_status" AS ENUM('pending', 'processing', 'processed', 'failed', 'ignored');--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'America/Denver' NOT NULL,
	"square_location_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "locations_square_location_uk" UNIQUE("organization_id","square_location_id")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "membership_role" NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_org_user_uk" UNIQUE("organization_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pos_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"provider" "pos_provider" DEFAULT 'square' NOT NULL,
	"merchant_id" text NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_connections_org_uk" UNIQUE("organization_id"),
	CONSTRAINT "pos_connections_merchant_id_unique" UNIQUE("merchant_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" timestamp with time zone,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"base_unit" text NOT NULL,
	"is_prepped" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredients_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "ingredients_org_name_uk" UNIQUE("organization_id","name")
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"count_unit" text NOT NULL,
	"par_level" numeric(18, 6) DEFAULT '0' NOT NULL,
	"reorder_point" numeric(18, 6) DEFAULT '0' NOT NULL,
	"on_hand" numeric(18, 6) DEFAULT '0' NOT NULL,
	"avg_cost" numeric(18, 6) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_items_loc_ingredient_uk" UNIQUE("organization_id","location_id","ingredient_id"),
	CONSTRAINT "inventory_items_nonneg_ck" CHECK ("inventory_items"."par_level" >= 0 and "inventory_items"."reorder_point" >= 0 and "inventory_items"."avg_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"sku" text,
	"pack_label" text NOT NULL,
	"pack_qty_base" numeric(18, 6) NOT NULL,
	"pack_price" numeric(14, 4) NOT NULL,
	"is_preferred" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_items_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "supplier_items_pack_ck" CHECK ("supplier_items"."pack_qty_base" > 0 and "supplier_items"."pack_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"lead_time_days" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "suppliers_org_name_uk" UNIQUE("organization_id","name"),
	CONSTRAINT "suppliers_lead_time_ck" CHECK ("suppliers"."lead_time_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "unit_conversions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"from_unit" text NOT NULL,
	"to_unit" text NOT NULL,
	"factor" numeric(24, 12) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unit_conversions_uk" UNIQUE("ingredient_id","from_unit","to_unit"),
	CONSTRAINT "unit_conversions_factor_ck" CHECK ("unit_conversions"."factor" > 0),
	CONSTRAINT "unit_conversions_distinct_ck" CHECK ("unit_conversions"."from_unit" <> "unit_conversions"."to_unit")
);
--> statement-breakpoint
CREATE TABLE "units" (
	"code" text PRIMARY KEY NOT NULL,
	"dimension" "unit_dimension" NOT NULL,
	"to_dimension_base" numeric(24, 12),
	CONSTRAINT "units_factor_ck" CHECK (("units"."dimension" = 'package') = ("units"."to_dimension_base" is null)
          and ("units"."to_dimension_base" is null or "units"."to_dimension_base" > 0))
);
--> statement-breakpoint
CREATE TABLE "menu_item_variations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"square_variation_id" text,
	"name" text NOT NULL,
	"price" numeric(14, 4),
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_item_variations_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "menu_item_variations_square_uk" UNIQUE("organization_id","square_variation_id")
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"square_item_id" text,
	"name" text NOT NULL,
	"category" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "menu_items_square_uk" UNIQUE("organization_id","square_item_id")
);
--> statement-breakpoint
CREATE TABLE "modifier_recipe_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"modifier_id" uuid NOT NULL,
	"menu_item_variation_id" uuid,
	"ingredient_id" uuid NOT NULL,
	"qty_delta_base" numeric(18, 6) NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modifier_recipe_lines_uk" UNIQUE NULLS NOT DISTINCT("modifier_id","menu_item_variation_id","ingredient_id","effective_from"),
	CONSTRAINT "modifier_recipe_lines_qty_ck" CHECK ("modifier_recipe_lines"."qty_delta_base" <> 0),
	CONSTRAINT "modifier_recipe_lines_effective_ck" CHECK ("modifier_recipe_lines"."effective_to" is null or "modifier_recipe_lines"."effective_to" > "modifier_recipe_lines"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "modifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"square_modifier_id" text,
	"square_modifier_list_id" text,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modifiers_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "modifiers_square_uk" UNIQUE("organization_id","square_modifier_id")
);
--> statement-breakpoint
CREATE TABLE "recipe_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"qty_base" numeric(18, 6) NOT NULL,
	"display_unit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_lines_uk" UNIQUE("recipe_id","ingredient_id"),
	CONSTRAINT "recipe_lines_qty_ck" CHECK ("recipe_lines"."qty_base" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"menu_item_variation_id" uuid,
	"produces_ingredient_id" uuid,
	"yield_qty_base" numeric(18, 6),
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipes_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "recipes_kind_ck" CHECK (num_nonnulls("recipes"."menu_item_variation_id", "recipes"."produces_ingredient_id") = 1),
	CONSTRAINT "recipes_yield_ck" CHECK (("recipes"."produces_ingredient_id" is null and "recipes"."yield_qty_base" is null)
          or ("recipes"."produces_ingredient_id" is not null and "recipes"."yield_qty_base" > 0)),
	CONSTRAINT "recipes_effective_ck" CHECK ("recipes"."effective_to" is null or "recipes"."effective_to" > "recipes"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "pos_order_line_modifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"pos_order_line_id" uuid NOT NULL,
	"square_modifier_uid" text NOT NULL,
	"square_modifier_id" text,
	"modifier_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(18, 6) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_order_line_modifiers_uk" UNIQUE("pos_order_line_id","square_modifier_uid"),
	CONSTRAINT "pos_order_line_modifiers_qty_ck" CHECK ("pos_order_line_modifiers"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pos_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"pos_order_id" uuid NOT NULL,
	"square_line_uid" text NOT NULL,
	"square_variation_id" text,
	"menu_item_variation_id" uuid,
	"name" text NOT NULL,
	"quantity" numeric(18, 6) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_order_lines_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "pos_order_lines_uk" UNIQUE("pos_order_id","square_line_uid"),
	CONSTRAINT "pos_order_lines_qty_ck" CHECK ("pos_order_lines"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pos_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"square_order_id" text NOT NULL,
	"state" text NOT NULL,
	"square_version" integer NOT NULL,
	"closed_at" timestamp with time zone,
	"edited_after_completion" boolean DEFAULT false NOT NULL,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_orders_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "pos_orders_square_uk" UNIQUE("organization_id","square_order_id")
);
--> statement-breakpoint
CREATE TABLE "pos_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"pos_order_id" uuid,
	"square_refund_id" text NOT NULL,
	"amount" numeric(14, 4) NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pos_refunds_square_uk" UNIQUE("organization_id","square_refund_id")
);
--> statement-breakpoint
CREATE TABLE "unmapped_pos_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"kind" "unmapped_kind" NOT NULL,
	"square_object_id" text NOT NULL,
	"name" text NOT NULL,
	"times_sold" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unmapped_pos_items_uk" UNIQUE("location_id","kind","square_object_id"),
	CONSTRAINT "unmapped_pos_items_times_ck" CHECK ("unmapped_pos_items"."times_sold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"location_id" uuid,
	"merchant_id" text,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "webhook_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_event_uk" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "inventory_count_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"inventory_count_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"entered_qty" numeric(18, 6) NOT NULL,
	"entered_unit" text NOT NULL,
	"counted_qty" numeric(18, 6) NOT NULL,
	"expected_qty" numeric(18, 6),
	"variance_qty" numeric(18, 6),
	"unit_cost" numeric(18, 6),
	"variance_cost" numeric(14, 4),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_count_lines_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "inventory_count_lines_uk" UNIQUE("inventory_count_id","ingredient_id"),
	CONSTRAINT "inventory_count_lines_qty_ck" CHECK ("inventory_count_lines"."entered_qty" >= 0 and "inventory_count_lines"."counted_qty" >= 0),
	CONSTRAINT "inventory_count_lines_variance_ck" CHECK ("inventory_count_lines"."variance_qty" is null
          or "inventory_count_lines"."variance_qty" = "inventory_count_lines"."counted_qty" - "inventory_count_lines"."expected_qty")
);
--> statement-breakpoint
CREATE TABLE "inventory_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"kind" "count_kind" NOT NULL,
	"status" "count_status" DEFAULT 'draft' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"counted_at" timestamp with time zone,
	"counted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_counts_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "inventory_counts_submitted_ck" CHECK (("inventory_counts"."status" = 'submitted') = ("inventory_counts"."counted_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"qty_base" numeric(18, 6) NOT NULL,
	"unit_cost" numeric(18, 6) NOT NULL,
	"ai_confidence" numeric(4, 3),
	"confirmed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_lines_qty_ck" CHECK ("invoice_lines"."qty_base" > 0 and "invoice_lines"."unit_cost" >= 0),
	CONSTRAINT "invoice_lines_confidence_ck" CHECK ("invoice_lines"."ai_confidence" is null or "invoice_lines"."ai_confidence" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"receipt_id" uuid,
	"invoice_number" text,
	"image_url" text,
	"status" "invoice_status" DEFAULT 'pending_review' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_org_id_uk" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "purchase_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"supplier_item_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"qty_packs" numeric(18, 6) NOT NULL,
	"pack_price" numeric(14, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_order_lines_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "purchase_order_lines_uk" UNIQUE("purchase_order_id","supplier_item_id"),
	CONSTRAINT "purchase_order_lines_qty_ck" CHECK ("purchase_order_lines"."qty_packs" > 0 and "purchase_order_lines"."pack_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"po_number" text NOT NULL,
	"status" "purchase_order_status" DEFAULT 'draft' NOT NULL,
	"sent_at" timestamp with time zone,
	"expected_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "purchase_orders_number_uk" UNIQUE("organization_id","po_number")
);
--> statement-breakpoint
CREATE TABLE "receipt_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"purchase_order_line_id" uuid,
	"ingredient_id" uuid NOT NULL,
	"qty_packs" numeric(18, 6) NOT NULL,
	"qty_base" numeric(18, 6) NOT NULL,
	"unit_cost" numeric(18, 6) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipt_lines_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "receipt_lines_qty_ck" CHECK ("receipt_lines"."qty_packs" >= 0 and "receipt_lines"."qty_base" > 0 and "receipt_lines"."unit_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_order_id" uuid,
	"idempotency_key" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"received_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_idempotency_uk" UNIQUE("idempotency_key"),
	CONSTRAINT "receipts_org_id_uk" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "waste_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"ingredient_id" uuid,
	"menu_item_variation_id" uuid,
	"entered_qty" numeric(18, 6) NOT NULL,
	"entered_unit" text NOT NULL,
	"reason" "waste_reason" NOT NULL,
	"notes" text,
	"photo_url" text,
	"logged_by" uuid NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waste_logs_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "waste_logs_target_ck" CHECK (num_nonnulls("waste_logs"."ingredient_id", "waste_logs"."menu_item_variation_id") = 1),
	CONSTRAINT "waste_logs_qty_ck" CHECK ("waste_logs"."entered_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"qty_delta" numeric(18, 6) NOT NULL,
	"movement_type" "movement_type" NOT NULL,
	"pos_order_line_id" uuid,
	"waste_log_id" uuid,
	"inventory_count_line_id" uuid,
	"receipt_line_id" uuid,
	"voids_movement_id" uuid,
	"unit_cost" numeric(18, 6) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"notes" text,
	CONSTRAINT "stock_movements_org_id_uk" UNIQUE("organization_id","id"),
	CONSTRAINT "stock_movements_one_source_ck" CHECK (num_nonnulls("stock_movements"."pos_order_line_id", "stock_movements"."waste_log_id", "stock_movements"."inventory_count_line_id", "stock_movements"."receipt_line_id", "stock_movements"."voids_movement_id") = 1),
	CONSTRAINT "stock_movements_type_source_ck" CHECK (case "stock_movements"."movement_type"
            when 'sale' then "stock_movements"."pos_order_line_id" is not null and "stock_movements"."qty_delta" < 0
            when 'waste' then "stock_movements"."waste_log_id" is not null and "stock_movements"."qty_delta" < 0
            when 'delivery' then "stock_movements"."receipt_line_id" is not null and "stock_movements"."qty_delta" > 0
            when 'opening_balance' then "stock_movements"."inventory_count_line_id" is not null
            when 'count_adjustment' then "stock_movements"."inventory_count_line_id" is not null and "stock_movements"."qty_delta" <> 0
            when 'void' then "stock_movements"."voids_movement_id" is not null
            else false
          end),
	CONSTRAINT "stock_movements_cost_ck" CHECK ("stock_movements"."unit_cost" >= 0)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_connections" ADD CONSTRAINT "pos_connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_base_unit_units_code_fk" FOREIGN KEY ("base_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_count_unit_units_code_fk" FOREIGN KEY ("count_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_supplier_fk" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_from_unit_units_code_fk" FOREIGN KEY ("from_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_to_unit_units_code_fk" FOREIGN KEY ("to_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_variations" ADD CONSTRAINT "menu_item_variations_item_fk" FOREIGN KEY ("organization_id","menu_item_id") REFERENCES "public"."menu_items"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifier_recipe_lines" ADD CONSTRAINT "modifier_recipe_lines_modifier_fk" FOREIGN KEY ("organization_id","modifier_id") REFERENCES "public"."modifiers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifier_recipe_lines" ADD CONSTRAINT "modifier_recipe_lines_variation_fk" FOREIGN KEY ("organization_id","menu_item_variation_id") REFERENCES "public"."menu_item_variations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifier_recipe_lines" ADD CONSTRAINT "modifier_recipe_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifiers" ADD CONSTRAINT "modifiers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_display_unit_units_code_fk" FOREIGN KEY ("display_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_recipe_fk" FOREIGN KEY ("organization_id","recipe_id") REFERENCES "public"."recipes"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_lines" ADD CONSTRAINT "recipe_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_variation_fk" FOREIGN KEY ("organization_id","menu_item_variation_id") REFERENCES "public"."menu_item_variations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_produces_fk" FOREIGN KEY ("organization_id","produces_ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_order_line_modifiers" ADD CONSTRAINT "pos_order_line_modifiers_line_fk" FOREIGN KEY ("organization_id","pos_order_line_id") REFERENCES "public"."pos_order_lines"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_order_line_modifiers" ADD CONSTRAINT "pos_order_line_modifiers_modifier_fk" FOREIGN KEY ("organization_id","modifier_id") REFERENCES "public"."modifiers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_order_fk" FOREIGN KEY ("organization_id","pos_order_id") REFERENCES "public"."pos_orders"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_order_lines" ADD CONSTRAINT "pos_order_lines_variation_fk" FOREIGN KEY ("organization_id","menu_item_variation_id") REFERENCES "public"."menu_item_variations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_orders" ADD CONSTRAINT "pos_orders_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_order_fk" FOREIGN KEY ("organization_id","pos_order_id") REFERENCES "public"."pos_orders"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unmapped_pos_items" ADD CONSTRAINT "unmapped_pos_items_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_entered_unit_units_code_fk" FOREIGN KEY ("entered_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_count_fk" FOREIGN KEY ("organization_id","inventory_count_id") REFERENCES "public"."inventory_counts"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_count_lines" ADD CONSTRAINT "inventory_count_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_counted_by_fk" FOREIGN KEY ("organization_id","counted_by") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_fk" FOREIGN KEY ("organization_id","invoice_id") REFERENCES "public"."invoices"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_supplier_fk" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_receipt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."receipts"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_supplier_item_fk" FOREIGN KEY ("organization_id","supplier_item_id") REFERENCES "public"."supplier_items"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_fk" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_receipt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."receipts"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_po_line_fk" FOREIGN KEY ("organization_id","purchase_order_line_id") REFERENCES "public"."purchase_order_lines"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_lines" ADD CONSTRAINT "receipt_lines_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_supplier_fk" FOREIGN KEY ("organization_id","supplier_id") REFERENCES "public"."suppliers"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_received_by_fk" FOREIGN KEY ("organization_id","received_by") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_logs" ADD CONSTRAINT "waste_logs_entered_unit_units_code_fk" FOREIGN KEY ("entered_unit") REFERENCES "public"."units"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_logs" ADD CONSTRAINT "waste_logs_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_logs" ADD CONSTRAINT "waste_logs_ingredient_fk" FOREIGN KEY ("organization_id","ingredient_id") REFERENCES "public"."ingredients"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_logs" ADD CONSTRAINT "waste_logs_variation_fk" FOREIGN KEY ("organization_id","menu_item_variation_id") REFERENCES "public"."menu_item_variations"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waste_logs" ADD CONSTRAINT "waste_logs_logged_by_fk" FOREIGN KEY ("organization_id","logged_by") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_inventory_item_fk" FOREIGN KEY ("organization_id","location_id","ingredient_id") REFERENCES "public"."inventory_items"("organization_id","location_id","ingredient_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_pos_order_line_fk" FOREIGN KEY ("organization_id","pos_order_line_id") REFERENCES "public"."pos_order_lines"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_waste_log_fk" FOREIGN KEY ("organization_id","waste_log_id") REFERENCES "public"."waste_logs"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_count_line_fk" FOREIGN KEY ("organization_id","inventory_count_line_id") REFERENCES "public"."inventory_count_lines"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_receipt_line_fk" FOREIGN KEY ("organization_id","receipt_line_id") REFERENCES "public"."receipt_lines"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_voids_fk" FOREIGN KEY ("organization_id","voids_movement_id") REFERENCES "public"."stock_movements"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."memberships"("organization_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ingredients_base_unit_idx" ON "ingredients" USING btree ("base_unit");--> statement-breakpoint
CREATE INDEX "inventory_items_location_idx" ON "inventory_items" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "inventory_items_ingredient_idx" ON "inventory_items" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "inventory_items_count_unit_idx" ON "inventory_items" USING btree ("count_unit");--> statement-breakpoint
CREATE INDEX "supplier_items_supplier_idx" ON "supplier_items" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_items_ingredient_idx" ON "supplier_items" USING btree ("ingredient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_items_preferred_uk" ON "supplier_items" USING btree ("ingredient_id") WHERE is_preferred and archived_at is null;--> statement-breakpoint
CREATE INDEX "unit_conversions_ingredient_idx" ON "unit_conversions" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "menu_item_variations_item_idx" ON "menu_item_variations" USING btree ("menu_item_id");--> statement-breakpoint
CREATE INDEX "modifier_recipe_lines_modifier_idx" ON "modifier_recipe_lines" USING btree ("modifier_id");--> statement-breakpoint
CREATE INDEX "modifier_recipe_lines_variation_idx" ON "modifier_recipe_lines" USING btree ("menu_item_variation_id");--> statement-breakpoint
CREATE INDEX "modifier_recipe_lines_ingredient_idx" ON "modifier_recipe_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "modifier_recipe_lines_lookup_idx" ON "modifier_recipe_lines" USING btree ("modifier_id","effective_from");--> statement-breakpoint
CREATE INDEX "recipe_lines_recipe_idx" ON "recipe_lines" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "recipe_lines_ingredient_idx" ON "recipe_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "recipes_variation_idx" ON "recipes" USING btree ("menu_item_variation_id");--> statement-breakpoint
CREATE INDEX "recipes_produces_idx" ON "recipes" USING btree ("produces_ingredient_id");--> statement-breakpoint
CREATE INDEX "pos_order_line_modifiers_line_idx" ON "pos_order_line_modifiers" USING btree ("pos_order_line_id");--> statement-breakpoint
CREATE INDEX "pos_order_line_modifiers_modifier_idx" ON "pos_order_line_modifiers" USING btree ("modifier_id");--> statement-breakpoint
CREATE INDEX "pos_order_lines_order_idx" ON "pos_order_lines" USING btree ("pos_order_id");--> statement-breakpoint
CREATE INDEX "pos_order_lines_variation_idx" ON "pos_order_lines" USING btree ("menu_item_variation_id");--> statement-breakpoint
CREATE INDEX "pos_orders_location_idx" ON "pos_orders" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "pos_orders_closed_idx" ON "pos_orders" USING btree ("location_id","closed_at");--> statement-breakpoint
CREATE INDEX "pos_refunds_location_idx" ON "pos_refunds" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "pos_refunds_order_idx" ON "pos_refunds" USING btree ("pos_order_id");--> statement-breakpoint
CREATE INDEX "unmapped_pos_items_location_idx" ON "unmapped_pos_items" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "unmapped_pos_items_open_idx" ON "unmapped_pos_items" USING btree ("location_id") WHERE resolved_at is null;--> statement-breakpoint
CREATE INDEX "webhook_events_location_idx" ON "webhook_events" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "webhook_events_org_idx" ON "webhook_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "webhook_events_queue_idx" ON "webhook_events" USING btree ("received_at") WHERE status in ('pending', 'failed');--> statement-breakpoint
CREATE INDEX "inventory_count_lines_count_idx" ON "inventory_count_lines" USING btree ("inventory_count_id");--> statement-breakpoint
CREATE INDEX "inventory_count_lines_ingredient_idx" ON "inventory_count_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "inventory_counts_location_idx" ON "inventory_counts" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "inventory_counts_counted_by_idx" ON "inventory_counts" USING btree ("counted_by");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_counts_one_opening_uk" ON "inventory_counts" USING btree ("location_id") WHERE kind = 'opening';--> statement-breakpoint
CREATE INDEX "invoice_lines_invoice_idx" ON "invoice_lines" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_lines_ingredient_idx" ON "invoice_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "invoices_location_idx" ON "invoices" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "invoices_supplier_idx" ON "invoices" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "invoices_receipt_idx" ON "invoices" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "purchase_order_lines_po_idx" ON "purchase_order_lines" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "purchase_order_lines_supplier_item_idx" ON "purchase_order_lines" USING btree ("supplier_item_id");--> statement-breakpoint
CREATE INDEX "purchase_order_lines_ingredient_idx" ON "purchase_order_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_location_idx" ON "purchase_orders" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_supplier_idx" ON "purchase_orders" USING btree ("supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_orders_one_draft_uk" ON "purchase_orders" USING btree ("location_id","supplier_id") WHERE status = 'draft';--> statement-breakpoint
CREATE INDEX "receipt_lines_receipt_idx" ON "receipt_lines" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "receipt_lines_po_line_idx" ON "receipt_lines" USING btree ("purchase_order_line_id");--> statement-breakpoint
CREATE INDEX "receipt_lines_ingredient_idx" ON "receipt_lines" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "receipts_location_idx" ON "receipts" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "receipts_supplier_idx" ON "receipts" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "receipts_po_idx" ON "receipts" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "receipts_received_by_idx" ON "receipts" USING btree ("received_by");--> statement-breakpoint
CREATE INDEX "waste_logs_location_idx" ON "waste_logs" USING btree ("location_id");--> statement-breakpoint
CREATE INDEX "waste_logs_ingredient_idx" ON "waste_logs" USING btree ("ingredient_id");--> statement-breakpoint
CREATE INDEX "waste_logs_variation_idx" ON "waste_logs" USING btree ("menu_item_variation_id");--> statement-breakpoint
CREATE INDEX "waste_logs_logged_by_idx" ON "waste_logs" USING btree ("logged_by");--> statement-breakpoint
CREATE INDEX "stock_movements_created_by_idx" ON "stock_movements" USING btree ("created_by");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_sale_uk" ON "stock_movements" USING btree ("pos_order_line_id","ingredient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_waste_uk" ON "stock_movements" USING btree ("waste_log_id","ingredient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_count_uk" ON "stock_movements" USING btree ("inventory_count_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_delivery_uk" ON "stock_movements" USING btree ("receipt_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_void_uk" ON "stock_movements" USING btree ("voids_movement_id");--> statement-breakpoint
CREATE INDEX "stock_movements_asof_idx" ON "stock_movements" USING btree ("location_id","ingredient_id","occurred_at");--> statement-breakpoint
CREATE INDEX "stock_movements_type_idx" ON "stock_movements" USING btree ("organization_id","movement_type","occurred_at");