export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    "";
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(url && anonKey);
}

export function isAutoDemoMode(): boolean {
  const flag = process.env.NEXT_PUBLIC_AUTO_DEMO_MODE?.trim();
  if (flag === "0" && isSupabaseConfigured()) {
    return false;
  }
  return flag === "1" || !isSupabaseConfigured();
}
