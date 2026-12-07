import { Suspense } from "react";
import { signOutAction } from "@/actions/auth";
import { Nav } from "@/components/nav";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/session";

// The shell (brand + nav) is static; who's signed in streams in.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3">
          <div className="flex items-center justify-between gap-4">
            <span className="font-semibold">ParLevel</span>
            <Suspense fallback={<span className="text-muted-foreground text-sm">…</span>}>
              <Account />
            </Suspense>
          </div>
          <Nav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

async function Account() {
  const { org, location, user, role } = await requireMember();
  return (
    <form action={signOutAction} className="flex min-w-0 items-center gap-3">
      <span className="text-muted-foreground truncate text-sm">
        {org.name} · {location.name}
        <span className="hidden sm:inline"> · {user.email} ({role})</span>
      </span>
      <Button type="submit" variant="ghost" size="sm">Sign out</Button>
    </form>
  );
}
