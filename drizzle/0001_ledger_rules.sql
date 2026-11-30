-- Hand-written rules that Drizzle's schema DSL cannot express.
-- See docs/PROPOSAL.md section 4 "Key design decisions" and "Constraints & indexes".

-- 1. Recipe versions may not overlap ---------------------------------------
-- tstzrange with a null upper bound is unbounded, so the current version
-- (effective_to is null) blocks any later version until it is closed.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_variation_no_overlap_ex"
  EXCLUDE USING gist (
    "menu_item_variation_id" WITH =,
    tstzrange("effective_from", "effective_to") WITH &&
  ) WHERE ("menu_item_variation_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_produces_no_overlap_ex"
  EXCLUDE USING gist (
    "produces_ingredient_id" WITH =,
    tstzrange("effective_from", "effective_to") WITH &&
  ) WHERE ("produces_ingredient_id" IS NOT NULL);
--> statement-breakpoint
ALTER TABLE "modifier_recipe_lines" ADD CONSTRAINT "modifier_recipe_lines_no_overlap_ex"
  EXCLUDE USING gist (
    "modifier_id" WITH =,
    coalesce("menu_item_variation_id", '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
    "ingredient_id" WITH =,
    tstzrange("effective_from", "effective_to") WITH &&
  );
--> statement-breakpoint

-- 2. The ledger is append-only --------------------------------------------
-- Mistakes are fixed with a `void` movement plus a new correct entry.
CREATE FUNCTION stock_movements_reject_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: % is not allowed (insert a void movement instead)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER stock_movements_no_update_delete
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION stock_movements_reject_change();
--> statement-breakpoint
CREATE TRIGGER stock_movements_no_truncate
  BEFORE TRUNCATE ON "stock_movements"
  FOR EACH STATEMENT EXECUTE FUNCTION stock_movements_reject_change();
--> statement-breakpoint

-- 3. A void exactly reverses one non-void movement --------------------------
-- Same org, location and ingredient; opposite qty_delta; the target cannot
-- itself be a void. (The unique index on voids_movement_id already stops a
-- row from being voided twice.)
CREATE FUNCTION stock_movements_check_void() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target "stock_movements"%ROWTYPE;
BEGIN
  IF NEW.movement_type <> 'void' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO target FROM "stock_movements" WHERE id = NEW.voids_movement_id;

  IF target.movement_type = 'void' THEN
    RAISE EXCEPTION 'cannot void a void movement (%)', target.id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.organization_id <> target.organization_id
     OR NEW.location_id <> target.location_id
     OR NEW.ingredient_id <> target.ingredient_id
     OR NEW.qty_delta <> -target.qty_delta THEN
    RAISE EXCEPTION 'void must reverse movement % exactly (same location and ingredient, qty_delta %)',
      target.id, -target.qty_delta
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER stock_movements_check_void
  BEFORE INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION stock_movements_check_void();
--> statement-breakpoint

-- 4. Seed the global unit catalog -------------------------------------------
-- Dimension bases: mass -> g, volume -> ml, count -> each.
-- Package units have no generic factor (needs a per-ingredient unit_conversions row).
INSERT INTO "units" ("code", "dimension", "to_dimension_base") VALUES
  ('g',      'mass',    1),
  ('kg',     'mass',    1000),
  ('oz',     'mass',    28.349523125),
  ('lb',     'mass',    453.59237),
  ('ml',     'volume',  1),
  ('l',      'volume',  1000),
  ('tsp',    'volume',  4.92892159375),
  ('tbsp',   'volume',  14.78676478125),
  ('fl_oz',  'volume',  29.5735295625),
  ('cup',    'volume',  236.5882365),
  ('qt',     'volume',  946.352946),
  ('gal',    'volume',  3785.411784),
  ('each',   'count',   1),
  ('dozen',  'count',   12),
  ('case',   'package', NULL),
  ('pack',   'package', NULL),
  ('bag',    'package', NULL),
  ('box',    'package', NULL),
  ('can',    'package', NULL),
  ('bottle', 'package', NULL),
  ('jar',    'package', NULL)
ON CONFLICT ("code") DO NOTHING;
