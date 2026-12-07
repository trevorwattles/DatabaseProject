import { logWasteAction, voidWasteAction } from "@/actions/operations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { IngredientPicker } from "@/components/ingredient-picker";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/db";
import { formatDate, formatMoney } from "@/lib/format";
import { dishOptions, ingredientOptions } from "@/lib/options";
import { atLeast, requireMember } from "@/lib/session";
import { recentWaste } from "@/server/waste";

const reasons = ["dropped", "expired", "burnt", "spoiled", "overproduced", "other"];

export default async function WastePage() {
  const { ctx, location, role } = await requireMember();
  const [ingredients, dishes, recent] = await Promise.all([
    ingredientOptions(ctx, location.id, { includePrepped: false }),
    dishOptions(ctx),
    recentWaste(db, ctx, location.id),
  ]);
  const manager = atLeast(role, "manager");

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Log waste</CardTitle>
          <CardDescription>A single ingredient, or a whole dish (uses its recipe).</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={logWasteAction}>
            <div className="space-y-1">
              <Label>What</Label>
              <IngredientPicker
                options={ingredients}
                names={{ ingredient: "target", qty: "qty", unit: "unit" }}
                extra={{ label: "Whole dishes", options: dishes }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="reason">Reason</Label>
              <select id="reason" name="reason" className="field" required>
                {reasons.map((r) => <option key={r}>{r}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="notes">Notes</Label>
              <Input id="notes" name="notes" placeholder="Optional" />
            </div>
            <SubmitButton className="w-full">Log waste</SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent waste</CardTitle>
          <CardDescription>Voiding writes reversing movements; nothing is deleted.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {recent.length === 0 && <p className="text-muted-foreground text-sm">Nothing logged yet.</p>}
          {recent.map((w) => (
            <div key={w.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className={w.voidedAt ? "text-muted-foreground line-through" : ""}>
                <div className="font-medium">
                  {Number(w.enteredQty)} {w.enteredUnit} {w.ingredient ?? w.dish}
                </div>
                <div className="text-muted-foreground text-xs">
                  {w.reason} · {formatDate(w.loggedAt, location.timezone)} · {w.loggedBy}
                  {w.notes ? ` · ${w.notes}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="tabular-nums">{formatMoney(w.cost)}</span>
                {w.voidedAt ? (
                  <Badge variant="outline">Voided</Badge>
                ) : (
                  manager && (
                    <ActionForm action={voidWasteAction} className="space-y-0">
                      <input type="hidden" name="wasteLogId" value={w.id} />
                      <SubmitButton size="sm" variant="ghost">Void</SubmitButton>
                    </ActionForm>
                  )
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
