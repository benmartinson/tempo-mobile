import {
  setClerkSupabaseTokenGetter,
  supabase,
  type ClerkGetToken,
} from "./supabase";

export function withClerkAuth(getToken: ClerkGetToken) {
  // Ensure ALL Supabase HTTP requests always use a fresh Clerk JWT.
  // This avoids creating new Supabase clients (and extra GoTrueClient instances).
  setClerkSupabaseTokenGetter(getToken);

  return supabase;
}

export function clearClerkAuth() {
  setClerkSupabaseTokenGetter(undefined);
  supabase.realtime.setAuth("");
}
