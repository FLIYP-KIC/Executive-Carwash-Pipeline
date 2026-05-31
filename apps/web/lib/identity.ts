export const DEFAULT_USER = "Team";
export const USER_COOKIE = "dashboard_user";

export function resolveUserName(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return DEFAULT_USER;
  return trimmed.slice(0, 40);
}
