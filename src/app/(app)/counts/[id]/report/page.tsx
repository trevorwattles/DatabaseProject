import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatDate, formatMoney, formatPercent, formatQty } from "@/lib/format";
import { requireMember } from "@/lib/session";
import { DomainError } from "@/server/context";
import { varianceReport } from "@/server/counts";

export default async function VariancePage(props: PageProps<"/counts/[id]/report">) {
  const { id } = await props.params;
  const { ctx, location } = await requireMember();
  let report;
  try {
    report = await varianceReport(db, ctx, id);
  } catch (err) {
    if (err instanceof DomainError) notFound();
    throw err;
  }
  const tz = location.timezone;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/counts" className="text-muted-foreground text-sm underline">Counts</Link>
        <h1 className="page-title">Variance report</h1>
        <p className="text-muted-foreground text-sm">
          {report.count.periodStart ? formatDate(report.count.periodStart, tz) : "Start"} →{" "}
          {formatDate(report.count.countedAt, tz)}. Expected = start + deliveries − sales − waste (± voids).
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardDescription>Net variance</CardDescription>
            <CardTitle className={`text-2xl ${Number(report.totals.varianceCost) < 0 ? "text-destructive" : ""}`}>
              {formatMoney(report.totals.varianceCost)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Unexplained loss (shrink)</CardDescription>
            <CardTitle className="text-destructive text-2xl">{formatMoney(report.totals.shrinkCost)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>By ingredient</CardTitle>
          <CardDescription>Sorted by dollar impact. Rate = variance ÷ recorded usage (sales + waste).</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ingredient</TableHead>
                <TableHead className="text-right">Start</TableHead>
                <TableHead className="text-right">+ Delivered</TableHead>
                <TableHead className="text-right">− Sold</TableHead>
                <TableHead className="text-right">− Wasted</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead className="text-right">Counted</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">$</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.map((r) => {
                const loss = Number(r.varianceCost) < 0;
                return (
                  <TableRow key={r.ingredientId}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.startQty, r.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.deliveries, r.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.sales, r.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.waste, r.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.expectedQty, r.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(r.countedQty, r.baseUnit)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${loss ? "text-destructive" : ""}`}>{formatQty(r.varianceQty, r.baseUnit)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${loss ? "text-destructive" : ""}`}>{formatPercent(r.varianceRate)}</TableCell>
                    <TableCell className={`text-right font-medium tabular-nums ${loss ? "text-destructive" : ""}`}>{formatMoney(r.varianceCost)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
