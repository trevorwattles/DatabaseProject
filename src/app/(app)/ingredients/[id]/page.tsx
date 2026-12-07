import Decimal from "decimal.js";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addConversionAction, saveStockSettingsAction } from "@/actions/catalog";
import { savePrepRecipeAction } from "@/actions/recipes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { RecipeRows } from "@/components/recipe-rows";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/db";
import { formatMoney, formatQty } from "@/lib/format";
import { ingredientOptions } from "@/lib/options";
import { atLeast, requireMember } from "@/lib/session";
import { getIngredient, listIngredients, listUnits, recipeHistory, unitOptions } from "@/server/catalog";
import { findFactor, loadUnits } from "@/server/units";

export default async function IngredientPage(props: PageProps<"/ingredients/[id]">) {
  const { id } = await props.params;
  const { ctx, location, role } = await requireMember();
  const ing = await getIngredient(db, ctx, id);
  if (!ing) notFound();
  const [all, units, myUnits, unitMap, prep, options] = await Promise.all([
    listIngredients(db, ctx, location.id),
    listUnits(db),
    unitOptions(db, ctx),
    loadUnits(db),
    recipeHistory(db, ctx, { producesIngredientId: id }),
    ingredientOptions(ctx, location.id),
  ]);
  const stock = all.find((i) => i.id === id);
  const manager = atLeast(role, "manager");
  const countUnit = stock?.countUnit ?? ing.baseUnit;
  // Show par/reorder in the count unit.
  const factor = findFactor(unitMap, ing.conversions, countUnit, ing.baseUnit) ?? new Decimal(1);
  const inCountUnit = (v: string | null | undefined) => (v ? Number(new Decimal(v).div(factor).toDecimalPlaces(3)) : 0);
  const currentPrep = prep.find((v) => v.to === null);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/ingredients" className="text-muted-foreground text-sm underline">Ingredients</Link>
        <h1 className="page-title">
          {ing.name} {ing.isPrepped && <Badge variant="secondary" className="align-middle">Prepped</Badge>}
        </h1>
        <p className="text-muted-foreground text-sm">
          Base unit: {ing.baseUnit} · On hand {formatQty(stock?.onHand, ing.baseUnit)}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Stock levels</CardTitle>
            <CardDescription>The reorder check orders back up to par when on hand + on order falls to the reorder point.</CardDescription>
          </CardHeader>
          <CardContent>
            {manager ? (
              <ActionForm action={saveStockSettingsAction} resetOnSuccess={false}>
                <input type="hidden" name="ingredientId" value={id} />
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label>Count in</Label>
                    <select name="countUnit" className="field" defaultValue={countUnit}>
                      {(myUnits.get(id) ?? [ing.baseUnit]).map((u) => <option key={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Par</Label>
                    <Input name="parLevel" type="number" step="any" min={0} defaultValue={inCountUnit(stock?.parLevel)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Reorder at</Label>
                    <Input name="reorderPoint" type="number" step="any" min={0} defaultValue={inCountUnit(stock?.reorderPoint)} />
                  </div>
                </div>
                <SubmitButton size="sm">Save</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm">Par {formatQty(stock?.parLevel, ing.baseUnit)} · reorder at {formatQty(stock?.reorderPoint, ing.baseUnit)}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Unit conversions</CardTitle>
            <CardDescription>For packages (1 case = 24 each) or across dimensions (1 cup = 120 g).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="text-sm">
              {ing.conversions.map((c) => (
                <li key={c.id}>1 {c.fromUnit} = {Number(c.factor)} {c.toUnit}</li>
              ))}
              {ing.conversions.length === 0 && <li className="text-muted-foreground">None. Generic units (lb → g) work without one.</li>}
            </ul>
            {manager && (
              <ActionForm action={addConversionAction}>
                <input type="hidden" name="ingredientId" value={id} />
                <div className="grid grid-cols-[4rem_5rem_auto_4.5rem_5rem] items-center gap-2">
                  <Input name="fromQty" type="number" step="any" defaultValue={1} />
                  <select name="fromUnit" className="field">{units.map((u) => <option key={u.code}>{u.code}</option>)}</select>
                  <span className="text-sm">=</span>
                  <Input name="toQty" type="number" step="any" required />
                  <select name="toUnit" className="field" defaultValue={ing.baseUnit}>{units.map((u) => <option key={u.code}>{u.code}</option>)}</select>
                </div>
                <SubmitButton size="sm">Add conversion</SubmitButton>
              </ActionForm>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Supplier packs</CardTitle>
            <CardDescription><Link href="/suppliers" className="underline">Manage on Suppliers</Link></CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {ing.packs.map((p) => (
              <div key={p.id}>
                {p.supplier}: {p.packLabel} ({formatQty(p.packQtyBase, ing.baseUnit)}) for {formatMoney(p.packPrice)}
                {p.isPreferred && <Badge variant="outline" className="ml-2">Preferred</Badge>}
              </div>
            ))}
            {ing.packs.length === 0 && <p className="text-muted-foreground">No supplier sells this yet, so it can&apos;t be auto-ordered.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Prep recipe</CardTitle>
            <CardDescription>
              For things you make in-house (sauce, dough). Sales of dishes that use it deplete these raw ingredients instead.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {manager ? (
              <ActionForm action={savePrepRecipeAction} resetOnSuccess={false}>
                <input type="hidden" name="ingredientId" value={id} />
                <div className="grid grid-cols-[1fr_6rem_6rem] items-center gap-2">
                  <Label>One batch makes</Label>
                  <Input name="yieldQty" type="number" step="any" min={0} defaultValue={currentPrep?.yieldQtyBase ? Number(currentPrep.yieldQtyBase) : undefined} />
                  <select name="yieldUnit" className="field" defaultValue={ing.baseUnit}>
                    {(myUnits.get(id) ?? [ing.baseUnit]).map((u) => <option key={u}>{u}</option>)}
                  </select>
                </div>
                <RecipeRows
                  options={options.filter((o) => o.id !== id)}
                  blanks={currentPrep ? 2 : 3}
                  lines={(currentPrep?.lines ?? []).map((l) => ({ ingredientId: l.ingredientId, qty: String(Number(l.qtyBase)), unit: l.baseUnit }))}
                />
                <SubmitButton size="sm">Save prep recipe</SubmitButton>
              </ActionForm>
            ) : currentPrep ? (
              <ul className="text-sm">{currentPrep.lines.map((l) => <li key={l.ingredientId}>{formatQty(l.qtyBase, l.baseUnit)} {l.name}</li>)}</ul>
            ) : (
              <p className="text-muted-foreground text-sm">None.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
