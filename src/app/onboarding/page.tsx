import { redirect } from "next/navigation";
import { onboard } from "@/actions/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { currentUser } from "@/lib/session";

const zones = ["America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Chicago", "America/New_York"];

export default async function Onboarding() {
  if (!(await currentUser())) redirect("/signin");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-24">
      <Card>
        <CardHeader>
          <CardTitle>Set up your restaurant</CardTitle>
          <CardDescription>You&apos;ll be the owner. You can connect Square next.</CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={onboard}>
            <div className="space-y-1">
              <Label htmlFor="name">Business name</Label>
              <Input id="name" name="name" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="locationName">Location name</Label>
              <Input id="locationName" name="locationName" placeholder="Main St" required />
            </div>
            <div className="space-y-1">
              <Label htmlFor="timezone">Time zone</Label>
              <select id="timezone" name="timezone" className="field">
                {zones.map((z) => <option key={z}>{z}</option>)}
              </select>
            </div>
            <SubmitButton>Create</SubmitButton>
          </ActionForm>
        </CardContent>
      </Card>
    </main>
  );
}
