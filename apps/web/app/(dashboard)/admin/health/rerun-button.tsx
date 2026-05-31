"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rerunTask } from "./actions";

export function RerunButton({
  taskId,
  payload,
}: {
  taskId: string;
  payload?: Record<string, unknown>;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          const r = await rerunTask(taskId, payload ?? {});
          setMsg(r.message);
          setPending(false);
        }}
      >
        {pending ? "Queuing…" : "Re-run"}
      </Button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
