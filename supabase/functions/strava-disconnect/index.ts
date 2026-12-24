// supabase/functions/strava-disconnect/index.ts
//
// Disconnects the signed-in user from Strava: revokes our access at Strava,
// deletes everything we stored from it, then deletes the saved tokens.
//
// Returns { ok: true, revoked }. revoked is false when Strava did not confirm;
// our copy is still deleted, and the client tells the user how to finish.
// If deletion fails the token row is kept, so the user can simply retry.
//
// Deploy AFTER migration 20261224150000_strava_data_removal.sql:
//   supabase functions deploy strava-disconnect --no-verify-jwt
// (Same --no-verify-jwt requirement as the other Strava functions. The JWT is
// verified manually below.)
//
// Requires secrets: STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET

// deno-lint-ignore-file no-explicit-any
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL         = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY     = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const STRAVA_CLIENT_ID     = Deno.env.get("STRAVA_CLIENT_ID") || "";
const STRAVA_CLIENT_SECRET = Deno.env.get("STRAVA_CLIENT_SECRET") || "";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(obj: any, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET) {
    return jsonResponse({ error: "server_misconfigured" }, 500);
  }

  const auth = req.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  // The user id comes from the verified token, never from the request body.
  const { data: userInfo } = await admin.auth.getUser(auth.slice(7).trim());
  const userId = userInfo?.user?.id;
  if (!userId) return jsonResponse({ error: "unauthorized" }, 401);

  const { data: tokenRow, error: tokenErr } = await admin
    .from("strava_tokens")
    .select("refresh_token")
    .eq("user_id", userId)
    .maybeSingle();
  if (tokenErr) return jsonResponse({ error: "token_lookup_failed" }, 500);

  // Nothing to revoke when there is no token row. Revoking the refresh token
  // also revokes its access tokens. Safe to repeat.
  let revoked = !tokenRow;
  if (tokenRow) {
    try {
      const resp = await fetch("https://www.strava.com/oauth/revoke", {
        method: "POST",
        headers: {
          "Authorization": "Basic " + btoa(`${STRAVA_CLIENT_ID}:${STRAVA_CLIENT_SECRET}`),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ token: tokenRow.refresh_token, token_type_hint: "refresh_token" }),
      });
      revoked = resp.ok;
      if (!resp.ok) console.warn("[strava-disconnect] revoke status", resp.status);
    } catch (e: any) {
      console.warn("[strava-disconnect] revoke failed:", e.message);
    }
  }

  const { error: purgeErr } = await admin.rpc("purge_user_strava_data", { p_user_id: userId });
  if (purgeErr) return jsonResponse({ error: "purge_failed" }, 500);

  const { error: deleteErr } = await admin.from("strava_tokens").delete().eq("user_id", userId);
  if (deleteErr) return jsonResponse({ error: "token_delete_failed" }, 500);

  return jsonResponse({ ok: true, revoked });
});
