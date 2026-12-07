import Link from "next/link";
import { startCountAction } from "@/actions/operations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatDate, formatMoney } from "@/lib/format";
import { requireMember } from "@/lib/session";
import { listCounts } from "@/server/counts";

export default async function CountsPage() {
  const { ctx, location } = await requireMember();
  const counts = await listCounts(db, ctx, location.id);
  const draft = counts.find((c) => c.status === "draft");
  const first = counts.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Physical counts</h1>
          <p className="text-muted-foreground text-sm">
            {first
              ? "Your first count is the opening count: it sets starting balances and has no variance."
              : "Count what's on the shelf. Expected amounts stay hidden until you submit."}
          </p>
        </div>
        <form action={startCountAction}>
          <Button type="submit">{draft ? "Resume count" : first ? "Start opening count" : "Start count"}</Button>
        </form>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
          <CardDescription>Each submitted count adjusts the ledger to match the shelf.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Counted</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {counts.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    {c.status === "draft" ? <Badge variant="secondary">Draft</Badge> : formatDate(c.countedAt, location.timezone)}
                  </TableCell>
                  <TableCell>{c.kind}</TableCell>
                  <TableCell className="text-right">{c.lines}</TableCell>
                  <TableCell className={`text-right tabular-nums ${Number(c.varianceCost) < 0 ? "text-destructive" : ""}`}>
                    {c.kind === "opening" ? "—" : formatMoney(c.varianceCost)}
                  </TableCell>
                  <TableCell className="text-right">
                    {c.status === "draft" ? (
                      <Link href={`/counts/${c.id}`} className="underline">Continue</Link>
                    ) : c.kind === "regular" ? (
                      <Link href={`/counts/${c.id}/report`} className="underline">Variance report</Link>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
              {counts.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground">No counts yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
