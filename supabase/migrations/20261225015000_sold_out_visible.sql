-- 売り切れた作品が誰からも見えず、買った人の注文が「削除された商品」になっていた (2026/12/25)
-- 戻し方: using (status = 'approved')
alter policy listings_select_approved on public.listings using (status in ('approved', 'sold_out'));
