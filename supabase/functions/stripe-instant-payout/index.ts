// ============================================
// stripe-instant-payout
// 出品者の即時受け取り(手数料あり)
// 【新方式】一律¥250(税抜)を出品者が負担
//
// v31 (2026/12/01):
//   - 本人確認: Authorization: Bearer <ログイン中の access_token> を必須にし、
//     トークンの user.id で処理する。body の user_id は使わない (違えば 403)。
//     (v30 までは body の user_id を信じていたため、他人の残高で即時受け取りを起こせた)
//   - 最低額: 即時受け取りは ¥3,000 から (platform_settings.instant_payout_min・既定 3000)。King 2026/12/01。
//   - 本番 v30 の中身をリポジトリに取り込んだうえでの変更。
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

async function getSettings(supabase: any, keys: string[]): Promise<Record<string, string>> {
  const { data } = await supabase
    .from("platform_settings")
    .select("key, value")
    .in("key", keys);
  const result: Record<string, string> = {};
  for (const row of data || []) result[row.key] = row.value;
  return result;
}

// ログイン中の本人を確かめる。だめなら Response を返す。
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
    const amount = Number(body?.amount);

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const resolved = await resolveUser(req, supabase, body?.user_id);
    if (resolved instanceof Response) return resolved;
    const user_id = resolved;

    if (!Number.isInteger(amount) || amount <= 0) {
      return new Response(JSON.stringify({ error: "amount required" }), { status: 400, headers: jsonHeaders });
    }

    const settings = await getSettings(supabase, ["instant_payout_fee_min", "instant_payout_min"]);
    const fee = parseInt(settings.instant_payout_fee_min || "250"); // 一律手数料
    const minAmount = parseInt(settings.instant_payout_min || "3000");

    if (amount < minAmount) {
      return new Response(JSON.stringify({
        error: "Amount below minimum",
        min: minAmount,
        message: `即時受け取りは ¥${minAmount.toLocaleString()} から利用できます`,
      }), { status: 400, headers: jsonHeaders });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, stripe_account_id, stripe_payouts_enabled, display_name")
      .eq("id", user_id)
      .single();

    if (!profile?.stripe_account_id || !profile.stripe_payouts_enabled) {
      return new Response(JSON.stringify({
        error: "Stripe Connect not set up",
        message: "銀行口座を設定してから即時受け取りを利用できます",
      }), { status: 400, headers: jsonHeaders });
    }

    const balanceRes = await fetch(`https://api.stripe.com/v1/balance`, {
      headers: {
        "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
        "Stripe-Account": profile.stripe_account_id,
      },
    });

    const balanceData = await balanceRes.json();
    const availableJpy = balanceData.available?.find((b: any) => b.currency === "jpy")?.amount || 0;

    if (amount > availableJpy) {
      return new Response(JSON.stringify({
        error: "Insufficient balance",
        message: "受取可能な残高を超えています",
        available: availableJpy,
        requested: amount,
      }), { status: 400, headers: jsonHeaders });
    }

    const netAmount = amount - fee;

    if (netAmount <= 0) {
      return new Response(JSON.stringify({
        error: "Amount too small after fee",
        fee, netAmount,
      }), { status: 400, headers: jsonHeaders });
    }

    const payoutParams = new URLSearchParams();
    payoutParams.append("amount", netAmount.toString());
    payoutParams.append("currency", "jpy");
    payoutParams.append("method", "instant");
    payoutParams.append("metadata[qocca_user_id]", user_id);
    payoutParams.append("metadata[fee_charged]", fee.toString());
    payoutParams.append("metadata[gross_amount]", amount.toString());

    const payoutRes = await fetch("https://api.stripe.com/v1/payouts", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${STRIPE_SECRET_KEY}`,
        "Stripe-Account": profile.stripe_account_id,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: payoutParams,
    });

    const payoutData = await payoutRes.json();

    if (!payoutRes.ok) {
      console.error("Instant payout failed:", payoutData);
      return new Response(JSON.stringify({
        error: "Instant payout failed",
        detail: payoutData,
      }), { status: 500, headers: jsonHeaders });
    }

    await supabase.from("payouts").insert({
      user_id,
      amount,
      fee,
      net_amount: netAmount,
      payout_type: "instant",
      status: "in_transit",
      stripe_payout_id: payoutData.id,
      notes: `Instant payout (fee: ¥${fee})`,
    });

    return new Response(JSON.stringify({
      success: true,
      payout_id: payoutData.id,
      breakdown: {
        gross: amount,
        fee,
        net: netAmount,
      },
      arrival_estimate: payoutData.arrival_date,
    }), { headers: jsonHeaders });

  } catch (err) {
    console.error("Instant payout error:", err);
    return new Response(JSON.stringify({
      error: "Caught error",
      message: (err as any)?.message || String(err),
    }), { status: 500, headers: jsonHeaders });
  }
});
