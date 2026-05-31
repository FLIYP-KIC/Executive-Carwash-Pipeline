import { cookies } from "next/headers";
import { AppSidebar } from "@/components/app-sidebar";
import { resolveUserName, USER_COOKIE } from "@/lib/identity";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const userName = resolveUserName(jar.get(USER_COOKIE)?.value);
  return (
    <div className="flex min-h-screen">
      <AppSidebar userName={userName} />
      <main className="flex-1 overflow-auto p-8">{children}</main>
    </div>
  );
}
