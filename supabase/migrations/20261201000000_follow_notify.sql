-- ============================================
-- 2026/12/01 フォローを 1 タップに (King「住民同士のフォロー機能があるのにフォローしずらい」)
--   住民 186 人のうち、誰かをフォローしたことがあるのは 4 人 (16 件・うち 3 件は自分で自分)。
--   フォローしても相手に何も届かないので、フォローが返ってこない。
--
--   1. 自分で自分をフォローできないようにする。
--      NOT VALID なので今ある 3 件はそのまま (消すかどうかは King が決める)。これから入る行だけを止める。
--   2. フォローされたら、その人に知らせる (notify-town-activity v3。kind = follow)。
--      今までの いいね/コメント/ひとこと と同じ 1 通にまとまり、1 人 6 時間に 1 通の決まりもそのまま。
--      content には、もうフォローを返しているなら 'mutual' が入る (メールの言い方を変えるため)。
--      post_id にはフォローした人の id、post_image にはその人のアイコンが入る。
--   先に notify-town-activity v3 を出してから、この関数を入れること (v2 は follow を知らない)。
-- ============================================

alter table public.follows drop constraint if exists follows_no_self;
alter table public.follows add constraint follows_no_self check (follower_id <> following_id) not valid;

create or replace function public.town_activity_owner_pending()
 returns table(kind text, ref_id uuid, recipient uuid, email text, display_name text, token uuid, actor_name text, post_id uuid, post_image text, post_caption text, content text, created_at timestamp with time zone)
 language plpgsql
 security definer
 set search_path to 'public', 'auth'
as $function$
#variable_conflict use_column
begin
  insert into town_letter_prefs (user_id)
  select u.id from auth.users u where u.email is not null and u.email_confirmed_at is not null
  on conflict (user_id) do nothing;

  return query
  with items as (
    select 'like'::text kind, l.id ref_id, gp.user_id recipient, l.user_id actor, gp.id post_id,
           gp.image_url img, gp.caption cap, null::text content, l.created_at
      from gallery_likes l join gallery_posts gp on gp.id = l.post_id
     where l.created_at > now() - interval '3 days' and l.user_id <> gp.user_id and not coalesce(gp.is_deleted, false)
    union all
    select 'comment', c.id, gp.user_id, c.user_id, gp.id, gp.image_url, gp.caption, c.content, c.created_at
      from gallery_comments c join gallery_posts gp on gp.id = c.gallery_post_id
     where c.created_at > now() - interval '3 days' and c.user_id <> gp.user_id and not coalesce(gp.is_deleted, false)
    union all
    select 'reply', c.id, pc.user_id, c.user_id, gp.id, gp.image_url, gp.caption, c.content, c.created_at
      from gallery_comments c
      join gallery_comments pc on pc.id = c.parent_comment_id
      join gallery_posts gp on gp.id = c.gallery_post_id
     where c.created_at > now() - interval '3 days' and pc.user_id <> c.user_id and pc.user_id <> gp.user_id
       and not coalesce(gp.is_deleted, false)
    union all
    select 'greeting', g.id, pt.owner_id, g.user_id, pt.id, pt.avatar_url, pt.name, g.message, g.created_at
      from pet_greetings g join pets pt on pt.id = g.pet_id
     where g.created_at > now() - interval '3 days' and g.user_id <> pt.owner_id
    union all
    select distinct on (g.id, prev.user_id)
           'greeting_reply', md5(g.id::text || prev.user_id::text)::uuid, prev.user_id, g.user_id, pt.id,
           pt.avatar_url, pt.name, g.message, g.created_at
      from pet_greetings g
      join pets pt on pt.id = g.pet_id and g.user_id = pt.owner_id
      join pet_greetings prev on prev.pet_id = g.pet_id and prev.user_id <> pt.owner_id
                              and prev.created_at < g.created_at and prev.created_at > g.created_at - interval '30 days'
     where g.created_at > now() - interval '3 days'
    union all
    -- 2026/12/01: フォローされた
    select 'follow', f.id, f.following_id, f.follower_id, f.follower_id, fp.avatar_url, null::text,
           case when exists (select 1 from follows b where b.follower_id = f.following_id and b.following_id = f.follower_id)
                then 'mutual' else null end,
           f.created_at
      from follows f left join profiles fp on fp.id = f.follower_id
     where f.created_at > now() - interval '3 days' and f.follower_id <> f.following_id
       and not coalesce(fp.is_suspended, false)
  )
  select i.kind, i.ref_id, i.recipient, u.email::text, coalesce(rp.display_name, '住民')::text, tp.token,
         coalesce(ap.display_name, '住民')::text, i.post_id, i.img, i.cap, i.content, i.created_at
    from items i
    join auth.users u on u.id = i.recipient
    join town_letter_prefs tp on tp.user_id = i.recipient
    left join profiles rp on rp.id = i.recipient
    left join profiles ap on ap.id = i.actor
   where u.email is not null and u.email_confirmed_at is not null
     and tp.unsubscribed_at is null
     and not coalesce(rp.is_suspended, false)
     and not exists (select 1 from town_activity_notices n where n.kind = i.kind and n.ref_id = i.ref_id)
     and not exists (select 1 from town_activity_emails e where e.user_id = i.recipient and e.kind = 'owner'
                       and e.status = 'sent' and e.created_at > now() - interval '6 hours')
   order by i.recipient, i.created_at;
end;
$function$;

revoke all on function public.town_activity_owner_pending() from public, anon, authenticated;
