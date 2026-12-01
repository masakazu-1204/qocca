-- ============================================
-- 2026/12/01 掲示板をひらく (King「掲示板はもっと活発に動いてほしい」)
--   12/01 時点: 13 の広場で書き込みは 11 件、すべて 5/9 の最初のあいさつ。30 日間 0 件。
--   原因と見ているもの:
--     - 参加しないと中が読めない (messages_select_member)。のぞいて雰囲気を見ることができない
--     - 新しい書き込みは読み直さないと出ない (Realtime の対象に入っていない)
--     - 話しかけるきっかけが無い
--
--   1. 誰でも読める。ただし創業メンバー限定の部屋 (required_badges あり) は今までどおり参加者だけ。
--      隠された書き込み (is_hidden) は誰にも返さない。書き込める人 (messages_insert_member) は変えない。
--   2. community_messages を supabase_realtime に入れる (画面がその場で受け取る。RLS が届く範囲を決める)
--   3. 運営からの問いかけ: 毎週月曜 9:00 (JST) に、board_prompts のその週の問いを運営事務局として 1 つ書く。
--      問いは 2027/1 末まで 9 週分。足すときは board_prompts に行を足すだけ。
--      最後にこの週の分 (11/30) を 1 回だけ書く。
--   画面 (community.tsx / home.tsx) は PR feat/board-open。画面を先に出しても、この変更までは今までどおり参加者だけが読める。
-- ============================================

-- 1. 読める範囲
drop policy if exists messages_select_member on public.community_messages;
drop policy if exists messages_select_open on public.community_messages;
create policy messages_select_open on public.community_messages
  for select using (
    is_hidden = false and (
      exists (select 1 from public.communities c
               where c.id = community_messages.community_id
                 and (c.required_badges is null or cardinality(c.required_badges) = 0))
      or exists (select 1 from public.community_members m
                  where m.community_id = community_messages.community_id and m.user_id = auth.uid())
    )
  );

-- 2. Realtime
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'community_messages') then
    alter publication supabase_realtime add table public.community_messages;
  end if;
end $$;

-- 3. 運営からの問いかけ
create table if not exists public.board_prompts (
  week_start   date primary key,             -- その週の月曜 (JST)
  community_id uuid not null references public.communities(id) on delete cascade,
  question     text not null,
  message_id   uuid references public.community_messages(id) on delete set null,
  posted_at    timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.board_prompts enable row level security;  -- ポリシー無し = 画面からは読めない・書けない

create or replace function public.post_board_prompt()
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  p public.board_prompts;
  mid uuid;
  admin_id constant uuid := 'dabb2e00-dad0-4639-b50c-543c8d89e246';  -- 運営事務局
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select * into p from public.board_prompts
   where posted_at is null and week_start <= today and week_start > today - 7
   order by week_start desc limit 1;
  if not found then return null; end if;

  insert into public.community_members (community_id, user_id) values (p.community_id, admin_id)
  on conflict do nothing;
  insert into public.community_messages (community_id, sender_id, content, is_system, has_warning)
  values (p.community_id, admin_id, p.question, true, false)
  returning id into mid;
  update public.board_prompts set message_id = mid, posted_at = now() where week_start = p.week_start;
  return mid;
end;
$function$;
revoke all on function public.post_board_prompt() from public, anon, authenticated;

insert into public.board_prompts (week_start, community_id, question) values
  ('2026-11-30', '1be0c4e0-3950-4a8c-9f21-01b2d0a49567', 'うちの子を迎えた日のこと、覚えていますか。最初の夜のことや、名前を決めた理由。よければ、ひとことずつ聞かせてください。'),
  ('2026-12-07', '19ab764b-d189-4565-be96-2e0d2002f8d0', '寒くなってきました。うちの子の冬の過ごし方で、気をつけていることはありますか。'),
  ('2026-12-14', '21a2163a-265b-40b0-91cd-c23ec3831fcd', 'うちの子と行ってよかった場所を、ひとつだけ教えてください。宿でも、近所の公園でも。'),
  ('2026-12-21', '4f39ab49-1d93-4c77-8bf7-b5162de03ee6', '保護っ子さんが、はじめて心をゆるしてくれたと感じた瞬間のことを、聞かせてください。'),
  ('2026-12-28', '1be0c4e0-3950-4a8c-9f21-01b2d0a49567', '今年いちばん、うちの子に助けられたことは何でしたか。'),
  ('2027-01-04', '1be0c4e0-3950-4a8c-9f21-01b2d0a49567', '年のはじめに。うちの子と、今年やってみたいことはありますか。'),
  ('2027-01-11', '35a4d309-9dfe-499b-8f5f-0224931212dc', '迷子札やマイクロチップのこと。うちではこうしている、という工夫があれば教えてください。'),
  ('2027-01-18', '19ab764b-d189-4565-be96-2e0d2002f8d0', 'かかりつけの病院を選んだ決め手は何でしたか。'),
  ('2027-01-25', '4f39ab49-1d93-4c77-8bf7-b5162de03ee6', 'うちの子のお気に入りの寝場所はどこですか。')
on conflict (week_start) do nothing;

-- 毎週月曜 0:00 UTC = 9:00 JST
select cron.schedule('board-prompt-weekly', '0 0 * * 1', $$select public.post_board_prompt()$$);

-- この週の分を 1 回だけ
select public.post_board_prompt();
