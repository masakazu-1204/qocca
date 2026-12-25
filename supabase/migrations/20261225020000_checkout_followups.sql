-- create-checkout の「注文ごとに住所の写しを作る」「売り切れの作品を見えるように」に合わせた DB 側 (2026/12/25)
-- 戻し方: listings_select_approved を (status = 'approved') に / 関数は 'cancelled' を外す

-- 1. 売り切れた作品が誰からも見えず、買った人の注文が「削除された商品」になっていた
alter policy listings_select_approved on public.listings using (status in ('approved', 'sold_out'));

-- 2. 住所の写しは、注文が取り消されたときも 30 日後に消す (今までは完了・返金だけ)
create or replace function public.set_shipping_delete_at_on_order_complete()
returns trigger language plpgsql as $$
begin
  if new.status in ('completed','refunded','cancelled') and old.status not in ('completed','refunded','cancelled') then
    update shipping_addresses set delete_at = now() + interval '30 days'
     where order_id = new.id and delete_at is null;
  end if;
  return new;
end $$;
