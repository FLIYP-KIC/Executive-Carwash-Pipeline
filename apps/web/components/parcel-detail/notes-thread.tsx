"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { addNote } from "@/app/(dashboard)/parcels/[catastro]/actions";

export interface Note {
  id: number;
  author: string;
  body: string;
  created_at: string;
}

export function NotesThread({ catastro, notes }: { catastro: string; notes: Note[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  return (
    <Card className="p-5">
      <h2 className="text-lg font-medium">Notes</h2>
      <form
        ref={formRef}
        action={async (fd) => {
          await addNote(catastro, fd);
          formRef.current?.reset();
          router.refresh();
        }}
        className="mt-3 flex gap-2"
      >
        <textarea
          name="body"
          required
          rows={2}
          placeholder="Add a note…"
          className="flex-1 rounded-md border bg-background px-3 py-2 text-sm"
        />
        <Button type="submit" size="sm" className="self-end">
          Add
        </Button>
      </form>
      <ul className="mt-4 space-y-3">
        {notes.length === 0 && <li className="text-sm text-muted-foreground">No notes yet.</li>}
        {notes.map((n) => (
          <li key={n.id} className="rounded-md border p-3">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{n.author}</span>
              <time>{new Date(n.created_at).toLocaleString()}</time>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm">{n.body}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
