import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { currentUser } from "@/lib/session";

export default async function Home() {
  if (await currentUser()) redirect("/dashboard");
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <div className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight">ParLevel</h1>
        <p className="text-muted-foreground text-lg">
          Inventory that keeps itself up to date. Every Square sale depletes
          ingredients through your recipes, so you can see what&apos;s on the
          shelf, where food cost is leaking, and what to order next.
        </p>
      </div>
      <div>
        <Link href="/signin" className={buttonVariants({ size: "lg" })}>
          Sign in
        </Link>
      </div>
    </main>
  );
}
