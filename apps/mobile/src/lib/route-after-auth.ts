import { router } from "expo-router";
import { supabase } from "./supabase";
import { TERMS_VERSION } from "./terms";
import { registerPushToken } from "./pushNotifications";

/**
 * Decides where to send a user right after a session is established
 * (login, or completing signup) — based on whether a scouts row exists
 * for their profile, and if so, its verification_status. Two separate
 * signup flows (create-account vs scout-registration) mean this is a
 * reliable, permanent role signal.
 *
 * Terms & Conditions acceptance is checked first, ahead of role
 * routing: any user whose profiles.terms_version doesn't match the
 * app's current TERMS_VERSION (never accepted, or accepted an older
 * version) is sent to /terms-and-conditions with no `next` param —
 * that screen re-runs routeAfterAuth() once they accept, so it always
 * lands them where this function would have sent them anyway.
 *
 * Returns false only when a lookup failed (almost always no connection)
 * and nothing was routed, so the caller can offer a retry instead of
 * sending the user to the wrong screen.
 */
export async function routeAfterAuth(): Promise<boolean> {
  // getSession reads the saved session from the device, so it works the
  // moment the app opens (and offline). Access is still enforced by RLS.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user;

  if (!user) {
    router.replace("/login");
    return true;
  }

  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("terms_version")
    .eq("id", user.id)
    .maybeSingle();

  // A failed lookup must not be mistaken for "terms never accepted".
  if (profileError) return false;

  if (profileRow?.terms_version !== TERMS_VERSION) {
    router.replace("/terms-and-conditions");
    return true;
  }

  const { data: scoutRow, error: scoutError } = await supabase
    .from("scouts")
    .select("profile_id, verification_status")
    .eq("profile_id", user.id)
    .maybeSingle();

  if (scoutError) return false;

  if (!scoutRow) {
    router.replace("/(user)/home");
    return true;
  }

  if (scoutRow.verification_status === "approved") {
    // Refresh the push token whenever an approved scout enters the app —
    // covers reinstalls, token rotations, and the gap between submission
    // and approval where the token may not have been stored yet.
    registerPushToken().catch(() => {});
    router.replace("/(scout)/home");
    return true;
  }

  if (scoutRow.verification_status === "rejected") {
    router.replace("/verification-rejected");
    return true;
  }

  // pending, or any other in-between status
  router.replace("/verification-pending");
  return true;
}
