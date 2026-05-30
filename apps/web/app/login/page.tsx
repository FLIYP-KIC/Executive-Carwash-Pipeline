"use client";

import { useActionState } from "react";
import { submitPasscode } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";

export default function LoginPage() {
  const [state, action, pending] = useActionState(submitPasscode, { error: undefined });
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-sm p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Executive CarWash PR</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the team passcode to access the dashboard.
        </p>
        <form action={action} className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="passcode">Passcode</Label>
            <Input
              id="passcode"
              name="passcode"
              type="password"
              required
              autoComplete="current-password"
              autoFocus
            />
          </div>
          {state?.error && (
            <p className="text-sm text-destructive">{state.error}</p>
          )}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Checking…" : "Enter"}
          </Button>
        </form>
      </Card>
    </main>
  );
}
