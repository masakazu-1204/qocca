-- create-checkout が注文ごとに住所の写しを作るのに合わせた DB 側 (2026/12/25)
-- ⚠️ 必ず create-checkout をデプロイしたあとに適用する。先に入れると、支払いをやめただけで保存した住所が 30 日後に消える
-- 戻し方: 関数から 'cancelled' を外す

-- 住所の写しは、注文が取り消されたときも 30 日後に消す (今までは完了・返金だけ)
create or replace function public.set_shipping_delete_at_on_order_complete()
returns trigger language plpgsql as $$
begin
  if new.status in ('completed','refunded','cancelled') and old.status not in ('completed','refunded','cancelled') then
    update shipping_addresses set delete_at = now() + interval '30 days'
     where order_id = new.id and delete_at is null;
  end if;
  return new;
end $$;
