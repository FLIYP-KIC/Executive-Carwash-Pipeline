import { cookies } from "next/headers";
import { AppSidebar } from "@/components/app-sidebar";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";
import { createClient } from "@/lib/supabase";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const userName = resolveUserName(jar.get(USER_COOKIE)?.value);

  const supabase = createClient();
  const { data } = await supabase
    .from("team_members")
    .select("display_name")
    .eq("is_active", true)
    .order("display_name");
  const rosterNames = (data ?? []).map((m) => m.display_name);

  return (
    <div className="flex min-h-screen">
      <AppSidebar userName={userName} rosterNames={rosterNames} />
      <main className="flex-1 overflow-auto p-8">{children}</main>
    </div>
  );
}
