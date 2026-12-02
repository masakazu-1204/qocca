-- ============================================
-- 2026/12/02 運営事務局から住民の投稿に自動で いいね (King「新しい投稿があったら いいね してあげて。一々ログインするのも手間」)
--
--   1. admin_auto_like(): 住民の新しい写真 (gallery_posts) とブログ (blog_posts) に、運営事務局のアカウントで いいね を付ける。
--      - 投稿から 20 分たったもの (すぐ過ぎない)・3 日以内のもの
--      - 公式の写真・運営の投稿・AI 生成ブログ・下書き・削除済み・停止中の住民の投稿は除く
--      - もう いいね しているものは何もしない (unique (user_id, post_id))
--      写真の いいね は今まで通り notify-town-activity が投稿した本人にメールで知らせる (1 人 6 時間に 1 通)。
--   2. likes_count を いいね の行数と合わせるトリガー。
--      今までは画面の中だけで数を足していて、DB の likes_count は増えていなかった (再読み込みで 0 に戻る)。
--   3. cron admin-auto-like: 10 分ごとに 1 を呼ぶ。
--
--   止め方: select cron.unschedule('admin-auto-like');
-- ============================================

-- 2. likes_count を行数に合わせる
create or replace function public.sync_likes_count()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare pid uuid := coalesce(new.post_id, old.post_id);
begin
  if tg_table_name = 'gallery_likes' then
    update gallery_posts set likes_count = (select count(*) from gallery_likes where post_id = pid) where id = pid;
  else
    update blog_posts set likes_count = (select count(*) from blog_likes where post_id = pid) where id = pid;
  end if;
  return null;
end;
$function$;

drop trigger if exists gallery_likes_sync_count on public.gallery_likes;
create trigger gallery_likes_sync_count after insert or delete on public.gallery_likes
  for each row execute function public.sync_likes_count();
drop trigger if exists blog_likes_sync_count on public.blog_likes;
create trigger blog_likes_sync_count after insert or delete on public.blog_likes
  for each row execute function public.sync_likes_count();

revoke all on function public.sync_likes_count() from public, anon, authenticated;

-- いまずれている数を合わせる
update gallery_posts gp set likes_count = c.n
  from (select gp2.id, (select count(*) from gallery_likes l where l.post_id = gp2.id) n from gallery_posts gp2) c
 where c.id = gp.id and gp.likes_count is distinct from c.n;
update blog_posts b set likes_count = c.n
  from (select b2.id, (select count(*) from blog_likes l where l.post_id = b2.id) n from blog_posts b2) c
 where c.id = b.id and b.likes_count is distinct from c.n;

-- 1. 運営事務局から いいね
create or replace function public.admin_auto_like(p_window interval default interval '3 days')
 returns table(gallery_liked int, blog_liked int)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  admin_id uuid;
  g int; b int;
begin
  select id into admin_id from profiles where role = 'admin' and display_name = '運営事務局' limit 1;
  if admin_id is null then
    gallery_liked := 0; blog_liked := 0; return next; return;
  end if;

  insert into gallery_likes (user_id, post_id)
  select admin_id, gp.id
    from gallery_posts gp left join profiles p on p.id = gp.user_id
   where gp.created_at > now() - p_window and gp.created_at < now() - interval '20 minutes'
     and gp.user_id <> admin_id
     and not coalesce(gp.is_official, false) and not coalesce(gp.is_deleted, false)
     and coalesce(p.role, '') <> 'admin' and not coalesce(p.is_suspended, false)
  on conflict (user_id, post_id) do nothing;
  get diagnostics g = row_count;

  insert into blog_likes (user_id, post_id)
  select admin_id, bp.id
    from blog_posts bp left join profiles p on p.id = bp.author_id
   where bp.created_at > now() - p_window and bp.created_at < now() - interval '20 minutes'
     and bp.author_id <> admin_id and bp.published
     and not coalesce(bp.ai_generated, false) and not coalesce(bp.is_deleted, false)
     and coalesce(p.role, '') <> 'admin' and not coalesce(p.is_suspended, false)
  on conflict (user_id, post_id) do nothing;
  get diagnostics b = row_count;

  gallery_liked := g; blog_liked := b; return next;
end;
$function$;

revoke all on function public.admin_auto_like(interval) from public, anon, authenticated;

-- 3. 10 分ごと
select cron.unschedule('admin-auto-like') where exists (select 1 from cron.job where jobname = 'admin-auto-like');
select cron.schedule('admin-auto-like', '*/10 * * * *', $$select public.admin_auto_like()$$);
