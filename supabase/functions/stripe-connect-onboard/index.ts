// ============================================
// stripe-connect-onboard
// 出品者用 Stripe Connect Express アカウント作成 + Onboarding URL生成
//
// v30 (2026/12/01): 本人確認。Authorization: Bearer <ログイン中の access_token> を必須にし、
//   トークンの user.id で処理する (body の user_id が違えば 403)。
//   v29 までは body の user_id を信じていたため、他人のアカウントの登録用リンクを発行できた。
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

const SITE_URL = "https://qocca.pet";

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

    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("id, display_name, stripe_account_id, stripe_connect_status")
      .eq("id", user_id)
      .single();

    if (profileErr || !profile) {
      return new Response(JSON.stringify({ error: "Profile not found" }), { status: 404, headers: jsonHeaders });
    }

    const { data: userData } = await supabase.auth.admin.getUserById(user_id);
    const email = userData?.user?.email;

    let accountId = profile.stripe_account_id;

    if (!accountId) {
      const accountParams = new URLSearchParams();
      accountParams.append("type", "express");
      accountParams.append("country", "JP");
      if (email) accountParams.append("email", email);
      accountParams.append("capabilities[card_payments][requested]", "true");
      accountParams.append("capabilities[transfers][requested]", "true");
      accountParams.append("business_type", "individual");
      accountParams.append("metadata[qocca_user_id]", user_id);

      const accountRes = await fetch("https://api.stripe.com/v1/accounts", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: accountParams,
      });

      const accountData = await accountRes.json();

      if (!accountRes.ok) {
        console.error("Stripe account creation failed:", accountData);
        return new Response(JSON.stringify({ error: "Failed to create Stripe account", detail: accountData }), {
          status: 500, headers: jsonHeaders,
        });
      }

      accountId = accountData.id;

      await supabase
        .from("profiles")
        .update({
          stripe_account_id: accountId,
          stripe_connect_status: "pending",
        })
        .eq("id", user_id);
    }

    const linkParams = new URLSearchParams();
    linkParams.append("account", accountId);
    linkParams.append("refresh_url", `${SITE_URL}/mypage?stripe_connect=refresh`);
    linkParams.append("return_url", `${SITE_URL}/mypage?stripe_connect=success`);
    linkParams.append("type", "account_onboarding");

    const linkRes = await fetch("https://api.stripe.com/v1/account_links", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: linkParams,
    });

    const linkData = await linkRes.json();

    if (!linkRes.ok) {
      console.error("Account link failed:", linkData);
      return new Response(JSON.stringify({ error: "Failed to create account link", detail: linkData }), {
        status: 500, headers: jsonHeaders,
      });
    }

    return new Response(JSON.stringify({
      url: linkData.url,
      account_id: accountId,
      expires_at: linkData.expires_at,
    }), { headers: jsonHeaders });

  } catch (err) {
    console.error("Onboard error:", err);
    return new Response(JSON.stringify({
      error: "Caught error",
      message: (err as any)?.message || String(err),
    }), { status: 500, headers: jsonHeaders });
  }
});
