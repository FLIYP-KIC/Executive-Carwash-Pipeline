"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { addTag, removeTag } from "@/app/(dashboard)/parcels/[catastro]/actions";

const SHORTLIST = "shortlist";

export function TagChips({ catastro, tags }: { catastro: string; tags: string[] }) {
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const isShortlisted = tags.includes(SHORTLIST);
  const otherTags = tags.filter((t) => t !== SHORTLIST);

  async function toggleShortlist() {
    setPending(true);
    if (isShortlisted) await removeTag(catastro, SHORTLIST);
    else await addTag(catastro, SHORTLIST);
    router.refresh();
    setPending(false);
  }

  async function submitTag() {
    const v = inputRef.current?.value ?? "";
    if (!v.trim()) return;
    setPending(true);
    await addTag(catastro, v);
    if (inputRef.current) inputRef.current.value = "";
    router.refresh();
    setPending(false);
  }

  async function deleteTag(tag: string) {
    await removeTag(catastro, tag);
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Tags</h2>
        <Button
          size="sm"
          variant={isShortlisted ? "default" : "secondary"}
          disabled={pending}
          onClick={toggleShortlist}
        >
          {isShortlisted ? "★ Shortlisted" : "☆ Shortlist"}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {otherTags.length === 0 && <span className="text-sm text-muted-foreground">No tags.</span>}
        {otherTags.map((t) => (
          <Badge
            key={t}
            variant="secondary"
            className="cursor-pointer"
            onClick={() => deleteTag(t)}
          >
            {t} ✕
          </Badge>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Input
          ref={inputRef}
          placeholder="Add tag…"
          className="h-8 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitTag();
            }
          }}
        />
        <Button size="sm" variant="outline" disabled={pending} onClick={submitTag}>
          Add
        </Button>
      </div>
    </Card>
  );
}
