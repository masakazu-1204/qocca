-- 2026/12/25 お金の穴を 3 つふさぐ (全体バグチェックで発見。悪用の跡は無し)
--
-- ① orders: ログインした人が注文を直接 INSERT でき、「支払い済みに見える注文」を作って complete-order で送金させられた
--    → INSERT 権限を外す。注文を作るのは create-checkout (service_role) だけ。src に orders の INSERT は無い
-- ② profiles: 自分の行なら founding_creator_fee_rate / trust_level / stripe_* / is_suspended など全列を書き換えられた
--    → 本人が変えてよい列だけを通すトリガー。管理者 (is_admin) と service_role / postgres は対象外
-- ③ orders: 返金済み・取消済みの注文を当事者が delivered に戻す、auto_complete_at を過去にする、で再び送金に進めた
--    → 当事者が進められる向きを限定: 出品者 working→delivered / 購入者 working・delivered→disputed
--
-- 戻し方:
--   grant insert on public.orders to authenticated;
--   drop trigger trg_guard_profile_protected on public.profiles;
--   drop trigger trg_guard_order_transition on public.orders;

revoke insert on public.orders from anon, authenticated;

create or replace function public.guard_profile_protected_columns()
returns trigger language plpgsql set search_path = public as $$
declare
  allowed constant text[] := array[
    'display_name','bio','avatar_url','location','home_atmosphere','creator_intro',
    'font_display_name','font_bio','font_one_word','font_pet_name','font_blog_title',
    'founding_display_name','founding_display_consent','updated_at'];
begin
  if current_user in ('anon','authenticated') and not public.is_admin()
     and (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'この項目は変更できません' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_profile_protected on public.profiles;
create trigger trg_guard_profile_protected before update on public.profiles
  for each row execute function public.guard_profile_protected_columns();

-- 名前順で trg_orders_delivery_timestamps より先に動く (納品時刻と自動完了時刻は、そちらが必ず上書きする)
create or replace function public.guard_order_transition()
returns trigger language plpgsql set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if current_user not in ('anon','authenticated') or public.is_admin() then
    return new;
  end if;
  if uid = old.seller_id and old.status = 'working'
     and new.status = 'delivered' and new.fulfillment_status = 'delivered' then
    return new;
  end if;
  if uid = old.buyer_id and old.status in ('working','delivered')
     and new.status = 'disputed' and new.fulfillment_status = 'disputed'
     and new.auto_complete_at is not distinct from old.auto_complete_at
     and new.delivered_at is not distinct from old.delivered_at then
    return new;
  end if;
  raise exception 'この注文の状態は変更できません' using errcode = '42501';
end $$;

drop trigger if exists trg_guard_order_transition on public.orders;
create trigger trg_guard_order_transition before update on public.orders
  for each row execute function public.guard_order_transition();
