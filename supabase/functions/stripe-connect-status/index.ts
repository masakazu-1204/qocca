// ============================================
// stripe-connect-status
// 出品者の Stripe Connect 状態を確認 + DBを同期
//
// v30 (2026/12/01): 本人確認。Authorization: Bearer <ログイン中の access_token> を必須にし、
//   トークンの user.id で処理する (body の user_id が違えば 403)。
//   v29 までは body の user_id を信じていたため、他人の Stripe アカウント ID や登録状況が読めた。
// ============================================
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

async function resolveUser(req: Request, supabase: any, bodyUserId?: string): Promise<string | Response> {
  const authHeader = req.headers.get("authorization") || "";
  const jwt = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  if (!jwt) {
    return new Response(JSON.stringify({ error: "Login required", message: "ログインが必要です" }), { status: 401, headers: jsonHeaders });
  }
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user) {
    return new Response(JSON.stringify({ error: "Invalid session", message: "ログインし直してください" }), { status: 401, headers: jsonHeaders });
  }
  if (bodyUserId && bodyUserId !== data.user.id) {
    return new Response(JSON.stringify({ error: "user_id mismatch" }), { status: 403, headers: jsonHeaders });
  }
  return data.user.id;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const resolved = await resolveUser(req, supabase, body?.user_id);
    if (resolved instanceof Response) return resolved;
    const user_id = resolved;

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, stripe_account_id, stripe_connect_status, stripe_payouts_enabled, stripe_charges_enabled")
      .eq("id", user_id)
      .single();

    if (!profile) {
      return new Response(JSON.stringify({ error: "Profile not found" }), { status: 404, headers: jsonHeaders });
    }

    if (!profile.stripe_account_id) {
      return new Response(JSON.stringify({
        connected: false,
        status: "not_started",
        payouts_enabled: false,
        charges_enabled: false,
      }), { headers: jsonHeaders });
    }

    const accountRes = await fetch(`https://api.stripe.com/v1/accounts/${profile.stripe_account_id}`, {
      headers: { "Authorization": `Bearer ${STRIPE_SECRET_KEY}` },
    });

    const accountData = await accountRes.json();

    if (!accountRes.ok) {
      console.error("Stripe account fetch failed:", accountData);
      return new Response(JSON.stringify({ error: "Failed to fetch Stripe account", detail: accountData }), {
        status: 500, headers: jsonHeaders,
      });
    }

    const payoutsEnabled = accountData.payouts_enabled === true;
    const chargesEnabled = accountData.charges_enabled === true;
    const detailsSubmitted = accountData.details_submitted === true;

    let status = "not_started";
    if (detailsSubmitted && payoutsEnabled) status = "active";
    else if (detailsSubmitted && !payoutsEnabled) status = "restricted";
    else if (accountData.id) status = "pending";

    await supabase
      .from("profiles")
      .update({
        stripe_connect_status: status,
        stripe_payouts_enabled: payoutsEnabled,
        stripe_charges_enabled: chargesEnabled,
        stripe_onboarded: detailsSubmitted,
      })
      .eq("id", user_id);

    return new Response(JSON.stringify({
      connected: true,
      status,
      payouts_enabled: payoutsEnabled,
      charges_enabled: chargesEnabled,
      details_submitted: detailsSubmitted,
      stripe_account_id: profile.stripe_account_id,
      requirements: accountData.requirements || null,
    }), { headers: jsonHeaders });

  } catch (err) {
    console.error("Status error:", err);
    return new Response(JSON.stringify({
      error: "Caught error",
      message: (err as any)?.message || String(err),
    }), { status: 500, headers: jsonHeaders });
  }
});
