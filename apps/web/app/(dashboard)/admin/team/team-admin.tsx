"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { addMember, setActive, removeMember } from "./actions";

export interface Member {
  email: string;
  display_name: string;
  is_active: boolean;
}

export function TeamAdmin({ members }: { members: Member[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  return (
    <Card className="mt-6 p-5">
      <h2 className="text-sm font-semibold">Roster</h2>
      <p className="text-xs text-muted-foreground">
        These names populate the &ldquo;Your name&rdquo; picker in the sidebar.
      </p>

      <form
        ref={formRef}
        action={async (fd) => {
          await addMember(fd);
          formRef.current?.reset();
          router.refresh();
        }}
        className="mt-4 flex gap-2"
      >
        <Input name="display_name" placeholder="Name" required className="h-8 text-sm" />
        <Input name="email" placeholder="email (optional)" className="h-8 text-sm" />
        <Button type="submit" size="sm">
          Add
        </Button>
      </form>

      <ul className="mt-4 divide-y">
        {members.length === 0 && (
          <li className="py-3 text-sm text-muted-foreground">No members yet.</li>
        )}
        {members.map((m) => (
          <li key={m.email} className="flex items-center justify-between py-2 text-sm">
            <span>
              {m.display_name} <span className="text-xs text-muted-foreground">{m.email}</span>
              {!m.is_active && (
                <Badge variant="secondary" className="ml-2">
                  inactive
                </Badge>
              )}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await setActive(m.email, !m.is_active);
                  router.refresh();
                }}
              >
                {m.is_active ? "Deactivate" : "Activate"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await removeMember(m.email);
                  router.refresh();
                }}
              >
                Remove
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
