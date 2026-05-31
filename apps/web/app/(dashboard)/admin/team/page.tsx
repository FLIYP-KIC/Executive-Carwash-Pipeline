import { createClient } from "@/lib/supabase";
import { TeamAdmin, type Member } from "./team-admin";

export default async function TeamPage() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("email, display_name, is_active")
    .order("display_name");
  if (error) throw new Error(error.message);

  return (
    <section aria-labelledby="team-h">
      <h1 id="team-h" className="text-2xl font-semibold tracking-tight">
        Team
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">Manage the name roster for attribution.</p>
      <TeamAdmin members={(data ?? []) as Member[]} />
    </section>
  );
}
