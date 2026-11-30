// ============================================
// stripe-connect-dashboard-link
// 出品者の Stripe Express ダッシュボードへのログインリンクを発行
//
// v30 (2026/12/01): 本人確認。Authorization: Bearer <ログイン中の access_token> を必須にし、
//   トークンの user.id で処理する (body の user_id が違えば 403)。
//   v29 までは body の user_id を信じていたため、他人のダッシュボードのログインリンクを発行できた。
// ============================================
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-client-info, apikey",
};
const jsonHeaders = { "Content-Type": "application/json", ...corsHeaders };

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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const resolved = await resolveUser(req, supabase, body?.user_id);
    if (resolved instanceof Response) return resolved;
    const user_id = resolved;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("stripe_account_id, stripe_onboarded")
      .eq("id", user_id)
      .single();

    if (profileError) {
      console.error("Profile fetch error:", profileError);
      return new Response(JSON.stringify({ error: "Profile not found" }), { status: 404, headers: jsonHeaders });
    }

    if (!profile?.stripe_account_id) {
      return new Response(JSON.stringify({ error: "Stripe account not set up yet" }), { status: 400, headers: jsonHeaders });
    }

    if (!profile.stripe_onboarded) {
      return new Response(JSON.stringify({ error: "Onboarding not completed" }), { status: 400, headers: jsonHeaders });
    }

    const stripeSecretKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeSecretKey) {
      return new Response(JSON.stringify({ error: "Stripe secret key not configured" }), { status: 500, headers: jsonHeaders });
    }

    const stripe = new Stripe(stripeSecretKey, {
      apiVersion: "2024-06-20",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const loginLink = await stripe.accounts.createLoginLink(profile.stripe_account_id);

    console.log("Login link created for account:", profile.stripe_account_id);

    return new Response(JSON.stringify({ url: loginLink.url }), { status: 200, headers: jsonHeaders });
  } catch (err) {
    console.error("Error creating login link:", err);
    return new Response(
      JSON.stringify({
        error: "Failed to create dashboard link",
        details: err instanceof Error ? err.message : String(err),
      }),
      { status: 500, headers: jsonHeaders }
    );
  }
});
