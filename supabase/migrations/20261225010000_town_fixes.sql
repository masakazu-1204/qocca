-- 町側の不具合修正 (2026/12/25 全体点検)
-- 1. ブログ: 住民が選ぶ分類 (diary / review / memorial / other) が制約に無く、公開のたびに保存が失敗していた
alter table public.blog_posts drop constraint if exists blog_posts_category_check;
alter table public.blog_posts add constraint blog_posts_category_check check (category = any (array[
  'general','tips','health','food','training','goods','story','creator','petcare','philosophy','ark','industry',
  'rainbow','medical','anniversary','global','tech','magazine','diary','review','memorial','other']));

-- 2. イベント: 犬・猫・両方しか保存できず、うさぎ等を選ぶと投稿が失敗していた (listings と同じ一覧にそろえる)
alter table public.events drop constraint if exists events_pet_type_check;
alter table public.events add constraint events_pet_type_check check (pet_type = any (array[
  'dog','cat','rabbit','hamster','guinea_pig','ferret','chinchilla','hedgehog','squirrel','bird','reptile',
  'amphibian','fish','crustacean','insect','other','both']));

-- 3. 通報の集計: 通報した本人の権限で動いていたので、他人の投稿の件数を更新できず 0 件のままだった
alter function public.update_message_report_count() security definer set search_path = public;
alter function public.auto_hide_facility_visit_on_reports() security definer set search_path = public;
alter function public.update_facility_review_count() security definer set search_path = public;

-- 4. 施設の一覧: 並びが同点の行の順番が決まっておらず「もっと見る」で同じ施設が重なった → 最後に id で決める
do $$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'search_facilities';
  if d like '%pf.created_at DESC,%pf.id%LIMIT%' then return; end if;
  n := regexp_replace(d, 'pf\.created_at DESC(\s+)LIMIT', E'pf.created_at DESC,\n    pf.id\\1LIMIT');
  if n = d then raise exception 'search_facilities: 並び順の箇所が見つかりません'; end if;
  execute n;
end $$;

-- 5. ブログの閲覧数: 書いた本人しか更新できず、読まれても増えなかった
create or replace function public.increment_blog_view(p_post_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.blog_posts set views_count = coalesce(views_count, 0) + 1 where id = p_post_id and published;
$$;
revoke all on function public.increment_blog_view(uuid) from public;
grant execute on function public.increment_blog_view(uuid) to anon, authenticated;

-- 6. お問い合わせ: 種別・優先度が制約に合わず、ログイン前は user_id も空で、一通も届いていなかった
alter table public.support_tickets alter column user_id drop not null;
alter table public.support_tickets drop constraint if exists support_tickets_category_check;
alter table public.support_tickets add constraint support_tickets_category_check check (category = any (array[
  'refund','listing','order','technical','report','other','general','account','payment','creator','bug','feature','press']));

create or replace function public.submit_contact(p_category text, p_subject text, p_message text, p_email text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_subject text := trim(coalesce(p_subject, ''));
  v_message text := trim(coalesce(p_message, ''));
  v_ticket public.support_tickets;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then
    raise exception 'メールアドレスの形を確認してください';
  end if;
  if v_subject = '' or v_message = '' then raise exception 'すべての項目を入力してください'; end if;
  if length(v_subject) > 100 or length(v_message) > 5000 then raise exception '文字数が多すぎます'; end if;
  -- 連投よけ (誰でも送れる窓口なので、全体と同じ宛先の両方で止める)
  if (select count(*) from support_tickets where created_at > now() - interval '1 hour') >= 30
     or (select count(*) from support_messages where created_at > now() - interval '1 hour'
           and body like '【返信先メールアドレス】' || chr(10) || replace(replace(replace(v_email, '\', '\\'), '%', '\%'), '_', '\_') || chr(10) || '%') >= 5 then
    raise exception '送信が続いています。少し時間をおいてお試しください';
  end if;

  insert into support_tickets (ticket_number, user_id, category, subject, priority, status)
  values ('QC-' || right((extract(epoch from clock_timestamp()) * 1000)::bigint::text, 8), auth.uid(), p_category, v_subject, 'medium', 'open')
  returning * into v_ticket;
  insert into support_messages (ticket_id, sender_type, sender_id, body)
  values (v_ticket.id, 'user', auth.uid(),
          '【返信先メールアドレス】' || chr(10) || v_email || chr(10) || chr(10) || '【お問い合わせ内容】' || chr(10) || v_message);

  perform net.http_post(
    url := 'https://qufrqkuipzuqeqkvuhkx.supabase.co/functions/v1/send-email',
    headers := jsonb_build_object('Content-Type','application/json','x-send-email-key',
      coalesce((select value from private.internal_secrets where name = 'send_email'), '')),
    body := jsonb_build_object('type','new_message','to','support@qocca.pet','data', jsonb_build_object(
      'user_name','運営事務局',
      'sender_name','お問い合わせ ' || v_ticket.ticket_number,
      'message_preview','返信先: ' || v_email || ' ／ 件名: ' || v_subject || ' ／ ' || left(v_message, 3000),
      'messages_url','https://qocca.pet/admin')));
  return v_ticket.ticket_number;
end $$;
revoke all on function public.submit_contact(text, text, text, text) from public;
grant execute on function public.submit_contact(text, text, text, text) to anon, authenticated;
