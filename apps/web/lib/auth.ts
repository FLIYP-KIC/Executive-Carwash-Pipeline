export function isValidPasscode(input: string | null): boolean {
  const code = process.env.DASHBOARD_PASSCODE;
  if (!code || !input) return false;
  return input === code;
}
