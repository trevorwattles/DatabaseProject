import { redirect } from "next/navigation";
import { signInWithGoogle } from "@/actions/auth";
import { devLoginEnabled, googleEnabled } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { currentUser } from "@/lib/session";

export default async function SignIn() {
  if (await currentUser()) redirect("/dashboard");
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 py-24">
      <Card>
        <CardHeader>
          <CardTitle>Sign in to ParLevel</CardTitle>
          <CardDescription>Use the Google account your restaurant uses.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {googleEnabled ? (
            <form action={signInWithGoogle}>
              <Button type="submit" className="w-full">Continue with Google</Button>
            </form>
          ) : (
            <p className="text-muted-foreground text-sm">
              Google sign-in isn&apos;t configured yet (set AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET).
            </p>
          )}
          {devLoginEnabled && (
            <form action="/api/dev-login" method="post" className="space-y-2 border-t pt-4">
              <Label htmlFor="email">Dev sign-in (local only)</Label>
              <Input id="email" name="email" type="email" defaultValue={process.env.SEED_OWNER_EMAIL ?? ""} required />
              <Button type="submit" variant="outline" className="w-full">Sign in as this email</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
