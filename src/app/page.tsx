import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <div className="space-y-2">
        <h1 className="text-4xl font-semibold tracking-tight">ParLevel</h1>
        <p className="text-muted-foreground text-lg">
          POS-driven inventory tracking and auto-reordering for small
          restaurants.
        </p>
      </div>
      <p className="text-muted-foreground text-sm">
        Under construction. Sign-in, Square connection, and the inventory
        dashboard are coming next.
      </p>
      <div>
        <Button disabled>Sign in with Google</Button>
      </div>
    </main>
  );
}
