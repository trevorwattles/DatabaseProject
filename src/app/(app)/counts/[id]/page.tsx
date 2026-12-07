import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { saveCountAction } from "@/actions/operations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { db } from "@/db";
import { requireMember } from "@/lib/session";
import { unitOptions } from "@/server/catalog";
import { countSheet } from "@/server/counts";

export default async function CountSheetPage(props: PageProps<"/counts/[id]">) {
  const { id } = await props.params;
  const { ctx } = await requireMember();
  const sheet = await countSheet(db, ctx, id);
  if (!sheet) notFound();
  if (sheet.count.status === "submitted") {
    redirect(sheet.count.kind === "regular" ? `/counts/${id}/report` : "/counts");
  }
  const units = await unitOptions(db, ctx);

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <Link href="/counts" className="text-muted-foreground text-sm underline">Counts</Link>
        <h1 className="page-title">{sheet.count.kind === "opening" ? "Opening count" : "Count"}</h1>
        <p className="text-muted-foreground text-sm">
          Enter what you see. Leave an item blank to skip it. Save as you go; submit when done.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Shelf</CardTitle>
          <CardDescription>{sheet.rows.length} items</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={saveCountAction} resetOnSuccess={false}>
            <input type="hidden" name="countId" value={id} />
            <div className="divide-y">
              {sheet.rows.map((r, n) => {
                const header = n === 0 || r.category !== sheet.rows[n - 1].category ? r.category ?? "Other" : null;
                return (
                  <div key={r.ingredientId}>
                    {header && <div className="text-muted-foreground pt-3 pb-1 text-xs font-medium uppercase">{header}</div>}
                    <div className="grid grid-cols-[1fr_6rem_5.5rem] items-center gap-2 py-2">
                      <label htmlFor={`qty_${r.ingredientId}`} className="text-sm">{r.name}</label>
                      <Input
                        id={`qty_${r.ingredientId}`}
                        name={`qty_${r.ingredientId}`}
                        type="number"
                        step="any"
                        min={0}
                        inputMode="decimal"
                        defaultValue={r.enteredQty ? Number(r.enteredQty) : undefined}
                      />
                      <select name={`unit_${r.ingredientId}`} className="field" defaultValue={r.enteredUnit ?? r.countUnit}>
                        {(units.get(r.ingredientId) ?? [r.countUnit]).map((u) => <option key={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="bg-background sticky bottom-0 flex gap-2 border-t py-3">
              <SubmitButton variant="outline" name="intent" value="save">Save</SubmitButton>
              <SubmitButton name="intent" value="submit">Submit count</SubmitButton>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
