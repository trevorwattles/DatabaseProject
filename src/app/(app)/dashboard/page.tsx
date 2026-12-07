import Link from "next/link";
import { backfillAction, reorderCheckAction, simulateSalesAction } from "@/actions/operations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import { atLeast, requireMember } from "@/lib/session";
import { inventorySummary } from "@/server/dashboard";

export default async function Dashboard() {
  const { ctx, location, role } = await requireMember();
  const summary = await inventorySummary(db, ctx, location.id);
  const manager = atLeast(role, "manager");
  const tz = location.timezone;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="page-title">Inventory</h1>
        {manager && (
          <div className="flex flex-wrap gap-2">
            <ActionForm action={reorderCheckAction} className="space-y-1">
              <SubmitButton variant="outline">Run reorder check</SubmitButton>
            </ActionForm>
            <ActionForm action={simulateSalesAction} className="space-y-1">
              <input type="hidden" name="hours" value="3" />
              <SubmitButton variant="outline">Simulate 3 hours of sales</SubmitButton>
            </ActionForm>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Inventory value" value={formatMoney(summary.totals.value)} hint="On hand × average cost" />
        <Stat label="Low stock" value={String(summary.totals.lowCount)} hint="At or below reorder point" warn={summary.totals.lowCount > 0} />
        <Stat label="Unmapped items" value={String(summary.unmapped.length)} hint="Sold with no recipe" warn={summary.unmapped.length > 0} />
        <Stat label="Last count" value={summary.lastCountAt ? formatDate(summary.lastCountAt, tz) : "None yet"} hint={<Link className="underline" href="/counts">Counts</Link>} />
      </div>

      {summary.unmapped.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Sold without a recipe</CardTitle>
            <CardDescription>
              These sales didn&apos;t deplete anything. Map a recipe, then backfill sales since the last count.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead className="text-right">Times sold</TableHead>
                  <TableHead>First seen</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.unmapped.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>{u.name}</TableCell>
                    <TableCell><Badge variant="outline">{u.kind}</Badge></TableCell>
                    <TableCell className="text-right">{u.timesSold}</TableCell>
                    <TableCell>{formatDate(u.firstSeenAt, tz)}</TableCell>
                    <TableCell className="text-right">
                      {manager && (
                        <div className="flex justify-end gap-2">
                          <Link href={u.kind === "variation" ? "/recipes" : "/recipes/modifiers"} className="text-sm underline">
                            Map
                          </Link>
                          <ActionForm action={backfillAction} className="space-y-1">
                            <input type="hidden" name="unmappedId" value={u.id} />
                            <SubmitButton size="sm" variant="outline">
                              {u.kind === "variation" ? "Backfill" : "Resolve"}
                            </SubmitButton>
                          </ActionForm>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {summary.editedOrders.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Orders edited after completion</CardTitle>
            <CardDescription>Stored as received; inventory was not changed. Check them by hand.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {summary.editedOrders.map((o) => (
              <div key={o.id}>{o.squareOrderId} · {formatDate(o.closedAt, tz)}</div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>On hand</CardTitle>
          <CardDescription>From the stock ledger: sales, waste, deliveries and counts.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ingredient</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">Par</TableHead>
                <TableHead className="text-right">Reorder at</TableHead>
                <TableHead className="text-right">On order</TableHead>
                <TableHead className="text-right">Value</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.items.map((i) => (
                <TableRow key={i.ingredientId}>
                  <TableCell>
                    <Link href={`/ingredients/${i.ingredientId}`} className="hover:underline">{i.name}</Link>
                    {i.category && <span className="text-muted-foreground ml-2 text-xs">{i.category}</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(i.onHand, i.baseUnit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(i.parLevel, i.baseUnit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatQty(i.reorderPoint, i.baseUnit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{Number(i.onOrder) > 0 ? formatQty(i.onOrder, i.baseUnit) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(i.value)}</TableCell>
                  <TableCell className="text-right">
                    {i.isNegative ? (
                      <Badge variant="destructive">Negative</Badge>
                    ) : i.isLow ? (
                      <Badge variant="secondary">Low</Badge>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
              {summary.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-muted-foreground">
                    No ingredients yet. <Link href="/ingredients" className="underline">Add some</Link>.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, hint, warn }: { label: string; value: string; hint: React.ReactNode; warn?: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className={warn ? "text-2xl text-amber-600 dark:text-amber-400" : "text-2xl"}>{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-muted-foreground text-xs">{hint}</CardContent>
    </Card>
  );
}
