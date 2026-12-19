import { createBrowserClient } from '@supabase/ssr'

// Returns null when the Supabase keys are not filled in yet,
// so the site still runs in "demo mode" while you set things up.
export function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  return createBrowserClient(url, key)
}
