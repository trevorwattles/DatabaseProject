import Link from "next/link";
import { addModifierAction } from "@/actions/catalog";
import { saveModifierAction } from "@/actions/recipes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { RecipeRows } from "@/components/recipe-rows";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/db";
import { formatQty } from "@/lib/format";
import { ingredientOptions } from "@/lib/options";
import { atLeast, requireMember } from "@/lib/session";
import { listMenu, listModifiers } from "@/server/catalog";

export default async function ModifiersPage() {
  const { ctx, location, role } = await requireMember();
  const [mods, options, menu] = await Promise.all([
    listModifiers(db, ctx),
    ingredientOptions(ctx, location.id),
    listMenu(db, ctx),
  ]);
  const manager = atLeast(role, "manager");
  const variationName = new Map(menu.map((m) => [m.variationId, `${m.item} (${m.variation})`]));

  return (
    <div className="space-y-6">
      <div>
        <Link href="/recipes" className="text-muted-foreground text-sm underline">Recipes</Link>
        <h1 className="page-title">Modifiers</h1>
        <p className="text-muted-foreground text-sm">
          How a modifier changes usage, per one modifier on one item. Use negative amounts for removals
          (&quot;No onion&quot;). Lines for a specific item override the &quot;all items&quot; lines.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {mods.map((m) => {
          const generic = m.lines.filter((l) => l.variationId === null);
          const scoped = m.lines.filter((l) => l.variationId !== null);
          return (
            <Card key={m.id}>
              <CardHeader>
                <CardTitle>{m.name}</CardTitle>
                <CardDescription>
                  {m.lines.length === 0 ? "Not mapped: sales with this modifier are flagged." : null}
                  {scoped.map((l) => (
                    <span key={`${l.variationId}-${l.ingredientId}`} className="block">
                      {variationName.get(l.variationId!)}: {formatQty(l.qtyDeltaBase, l.baseUnit)} {l.name}
                    </span>
                  ))}
                </CardDescription>
              </CardHeader>
              {manager && (
                <CardContent>
                  <ActionForm action={saveModifierAction} resetOnSuccess={false}>
                    <input type="hidden" name="modifierId" value={m.id} />
                    <div className="space-y-1">
                      <Label>Applies to</Label>
                      <select name="variationId" className="field" defaultValue="">
                        <option value="">All items</option>
                        {menu.map((v) => (
                          <option key={v.variationId} value={v.variationId}>{v.item} ({v.variation})</option>
                        ))}
                      </select>
                    </div>
                    <RecipeRows
                      options={options}
                      allowNegative
                      blanks={2}
                      lines={generic.map((l) => ({ ingredientId: l.ingredientId, qty: String(Number(l.qtyDeltaBase)), unit: l.baseUnit }))}
                    />
                    <SubmitButton size="sm">Save</SubmitButton>
                  </ActionForm>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>

      {manager && (
        <Card className="max-w-sm">
          <CardHeader><CardTitle>Add a modifier</CardTitle></CardHeader>
          <CardContent>
            <ActionForm action={addModifierAction}>
              <Input name="name" placeholder="Extra cheese" required />
              <SubmitButton size="sm">Add</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
