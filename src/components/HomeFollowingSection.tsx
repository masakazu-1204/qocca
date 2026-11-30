// 2026/12/01 フォロー中の人の近況 (King「住民同士の交流がほしい・フォローしにくいのは改善が必須」)
//   ログイン中の住民にだけ出る。トップの上のほう (今週のお題の下)。
//   1. フォロー中の人が最近置いたもの (写真・ブログ・うちの子・作品) を新しい順に 6 件
//   2. フォローが 5 人未満なら「街の住民に、会いに行く」: 最近うちの子を登録した人を 6 人、その場でフォローできる
//   フォローしても届く先が無いと、フォローする理由が無い。ここがその届く先。
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QC, QC_FONT_JP, QC_FONT_EN, QC_FONT_DISPLAY } from "../constants/theme";
import { supabase } from "../supabaseClient";
import { useAuth } from "../contexts/AuthContext";
import { useFollowing } from "../hooks/useFollowing";
import { FollowButton } from "./FollowButton";

type Item = { key: string; kind: "photo" | "blog" | "pet" | "listing"; ownerId: string; image: string | null; text: string; at: string; to: string };
type Person = { id: string; name: string; petId: string; petName: string; petImage: string | null };

const KIND_LABEL: Record<Item["kind"], string> = { photo: "写真", blog: "ブログ", pet: "うちの子", listing: "作品" };
const DAYS = 60;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const ago = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "今日" : d === 1 ? "きのう" : d < 30 ? `${d} 日前` : `${Math.floor(d / 30)} か月前`;
};

export const HomeFollowingSection = () => {
  const { user } = useAuth();
  const { ready, followingIds } = useFollowing();
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [isMobile, setIsMobile] = useState(typeof window !== "undefined" && window.innerWidth < 768);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // 最初に読み込んだ時点のフォロー先で近況を集める (押すたびに並びが動くと落ち着かないので、読み直しはしない)
  const idsKey = ready ? [...followingIds].sort().join(",") : "";
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !ready || loadedKey !== null) return;
    const ids = [...followingIds];
    setLoadedKey(idsKey);
    let alive = true;
    (async () => {
      const since = new Date(Date.now() - DAYS * 86400000).toISOString();
      const feed: Item[] = [];
      if (ids.length) {
        const [g, b, p, l] = await Promise.all([
          supabase.from("gallery_posts").select("id, user_id, image_url, caption, created_at").in("user_id", ids).eq("is_deleted", false).gte("created_at", since).order("created_at", { ascending: false }).limit(12),
          supabase.from("blog_posts").select("id, author_id, title, cover_image_url, created_at, post_type").in("author_id", ids).eq("published", true).gte("created_at", since).order("created_at", { ascending: false }).limit(12),
          supabase.from("pets").select("id, owner_id, name, avatar_url, created_at").in("owner_id", ids).eq("status", "active").gte("created_at", since).order("created_at", { ascending: false }).limit(12),
          supabase.from("listings").select("id, seller_id, title, image_urls, created_at").in("seller_id", ids).in("status", ["approved", "sold_out"]).gte("created_at", since).order("created_at", { ascending: false }).limit(12),
        ]);
        for (const r of g.data || []) feed.push({ key: `g${r.id}`, kind: "photo", ownerId: r.user_id, image: r.image_url, text: r.caption || "", at: r.created_at, to: `/gallery/${r.id}` });
        for (const r of b.data || []) if (r.post_type !== "magazine") feed.push({ key: `b${r.id}`, kind: "blog", ownerId: r.author_id, image: r.cover_image_url, text: r.title || "", at: r.created_at, to: `/blog/${r.id}` });
        for (const r of p.data || []) feed.push({ key: `p${r.id}`, kind: "pet", ownerId: r.owner_id, image: r.avatar_url, text: `${r.name} が街に来ました`, at: r.created_at, to: `/pet/${r.id}` });
        for (const r of l.data || []) feed.push({ key: `l${r.id}`, kind: "listing", ownerId: r.seller_id, image: r.image_urls?.[0] || null, text: r.title || "", at: r.created_at, to: `/listing/${r.id}` });
        feed.sort((a, b2) => b2.at.localeCompare(a.at));
      }
      const top = feed.slice(0, 6);

      // 会いに行く人: フォロー 5 人未満のときだけ
      let suggest: Person[] = [];
      if (ids.length < 5) {
        const { data: pets } = await supabase.from("pets").select("id, owner_id, name, avatar_url, created_at")
          .eq("status", "active").not("avatar_url", "is", null).order("created_at", { ascending: false }).limit(60);
        const seen = new Set<string>([user.id, ...ids]);
        const picks: { id: string; owner_id: string; name: string; avatar_url: string | null }[] = [];
        for (const pt of pets || []) {
          if (!pt.owner_id || seen.has(pt.owner_id)) continue;
          seen.add(pt.owner_id);
          picks.push(pt);
          if (picks.length >= 10) break;
        }
        if (picks.length) {
          const { data: profs } = await supabase.from("profiles").select("id, display_name, role, is_suspended").in("id", picks.map((x) => x.owner_id));
          const pm = new Map((profs || []).map((x: { id: string; display_name: string | null; role?: string | null; is_suspended?: boolean | null }) => [x.id, x]));
          suggest = picks
            .filter((x) => { const pr = pm.get(x.owner_id); return pr && pr.role !== "admin" && !pr.is_suspended; })
            .slice(0, 6)
            .map((x) => ({ id: x.owner_id, name: pm.get(x.owner_id)?.display_name || "住民", petId: x.id, petName: x.name, petImage: x.avatar_url }));
        }
      }

      const ownerIds = [...new Set(top.map((i) => i.ownerId))];
      let nm: Record<string, string> = {};
      if (ownerIds.length) {
        const { data: profs } = await supabase.from("profiles").select("id, display_name").in("id", ownerIds);
        nm = Object.fromEntries((profs || []).map((x: { id: string; display_name: string | null }) => [x.id, x.display_name || "住民"]));
      }
      if (!alive) return;
      setNames(nm);
      setItems(top);
      setPeople(suggest);
    })();
    return () => { alive = false; };
  }, [user, ready, loadedKey, idsKey, followingIds]);

  if (!user || items === null) return null;
  const followingCount = followingIds.size;
  if (followingCount === 0 && people.length === 0) return null;

  const cols = isMobile ? 2 : 3;
  return (
    <section style={{ padding: "clamp(80px, 14vw, 160px) 0", position: "relative" }}>
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "0 20px", fontFamily: QC_FONT_JP }}>
        <div style={{ textAlign: "center", marginBottom: "clamp(36px, 7vw, 64px)" }}>
          <p style={{ fontFamily: QC_FONT_EN, fontSize: 13, fontStyle: "italic", color: QC.warmGray, letterSpacing: 0.8, opacity: 0.75, fontWeight: 300, margin: "0 0 12px" }}>Neighbors</p>
          <h2 style={{ fontFamily: QC_FONT_DISPLAY, fontSize: "clamp(22px, 3.6vw, 30px)", fontWeight: 500, color: QC.softBrown, letterSpacing: "0.06em", lineHeight: 1.6, margin: 0 }}>
            フォロー中の人の近況
          </h2>
        </div>

        {followingCount > 0 && items.length === 0 && (
          <p style={{ textAlign: "center", fontSize: 13, color: QC.warmGray, lineHeight: 2, margin: "0 0 48px" }}>
            フォローしている人の新しい便りは、まだありません。<br />写真や日記が置かれたら、ここに並びます。
          </p>
        )}

        {items.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: isMobile ? 12 : 20, marginBottom: people.length ? 72 : 0 }}>
            {items.map((it) => (
              <button key={it.key} type="button" onClick={() => navigate(it.to)}
                style={{ padding: 0, border: "none", background: "transparent", textAlign: "left", cursor: "pointer", fontFamily: QC_FONT_JP, minWidth: 0 }}>
                <div style={{ width: "100%", aspectRatio: "1", overflow: "hidden", background: QC.cream, borderRadius: 4 }}>
                  {it.image && <img src={it.image} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                </div>
                <div style={{ marginTop: 10, fontSize: 11, color: QC.warmGray, letterSpacing: 0.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {names[it.ownerId] || "住民"} さん · {KIND_LABEL[it.kind]} · {ago(it.at)}
                </div>
                {it.text && (
                  <div style={{ marginTop: 4, fontSize: 13, color: QC.charcoal, lineHeight: 1.6, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{it.text}</div>
                )}
              </button>
            ))}
          </div>
        )}

        {people.length > 0 && (
          <div>
            <p style={{ textAlign: "center", fontSize: 15, color: QC.charcoal, fontWeight: 500, letterSpacing: "0.04em", margin: "0 0 8px" }}>街の住民に、会いに行く</p>
            <p style={{ textAlign: "center", fontSize: 12.5, color: QC.warmGray, lineHeight: 2, margin: "0 0 32px" }}>
              気になる子がいたら、飼い主さんをフォローしてみてください。<br />新しい写真や日記が、ここに届くようになります。
            </p>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: isMobile ? 12 : 20 }}>
              {people.map((p) => (
                <div key={p.id} style={{ minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "18px 10px", background: QC.warmWhite, border: `1px solid ${QC.lightSand}`, borderRadius: 4, transition: `border-color 0.8s ${EASE}` }}>
                  <button type="button" onClick={() => navigate(`/pet/${p.petId}`)} aria-label={`${p.petName} のページ`}
                    style={{ width: 72, height: 72, borderRadius: "50%", overflow: "hidden", padding: 0, border: "none", background: QC.cream, cursor: "pointer" }}>
                    {p.petImage && <img src={p.petImage} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                  </button>
                  <div style={{ textAlign: "center", minWidth: 0, width: "100%" }}>
                    <div style={{ fontSize: 13, color: QC.charcoal, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.petName}</div>
                    <button type="button" onClick={() => navigate(`/user/${p.id}`)}
                      style={{ marginTop: 2, fontSize: 11, color: QC.warmGray, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: QC_FONT_JP, maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {p.name} さん
                    </button>
                  </div>
                  <FollowButton userId={p.id} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
