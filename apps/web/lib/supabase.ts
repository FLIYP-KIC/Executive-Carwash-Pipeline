import { createClient as create } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export function createClient() {
  return create<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
