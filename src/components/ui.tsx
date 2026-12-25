// 葉UI部品集 (App.tsx 分割 Phase 4-b)
// Logo / Stars / Tag / Card / UserMenu / Sidebar / PCNavbar / Navbar /
// OrderStatusBar / SharedFooter / TabBar / PCBanner
// 相互依存 (Navbar→Logo/UserMenu, Card→Tag/Stars 等) は同一ファイル内で完結=循環import無し。
// ロジック・参照名は App.tsx 時点から1文字も改変なし (切り取って移動)。

import { useState, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { C, QC, QC_FONT_DISPLAY } from "../constants/theme";
import { ORDER_STEPS } from "../constants/data";
import { resolveFontFamily } from "../constants/fonts";
import { stepIndex } from "../utils/format";
import { useAuth } from "../contexts/AuthContext";
import { LineIcon } from "./LineIcon";

// 2026/9/26 (King「絵文字ダサい」): ナビ・メニュー・ボタンの絵文字を、ホームの「できること」カードと同じ線画
//   (stroke 1.5・丸端・currentColor) に揃えた。行き先・並び・文言は不変。
const TAB_ICON: Record<string, ReactNode> = {
  home:        <><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></>,
  communities: <><path d="M9 4h9a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-3l-3 3v-3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" /><path d="M6.5 18.5a2 2 0 1 0 0-.01M17.5 18.5a2 2 0 1 0 0-.01" /></>,
  plus:        <><path d="M12 5v14M5 12h14" /></>,
  events:      <><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  petwalker:   <><path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z" /><path d="M9 4v14M15 6v14" /></>,
  person:      <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  gallery:     <><rect x="3" y="7" width="18" height="13" rx="2.5" /><path d="M8 7l1.5-3h5L16 7" /><circle cx="12" cy="13.5" r="3.4" /></>,
  petgallery:  <><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><ellipse cx="12" cy="16" rx="2.2" ry="1.8" /><circle cx="9.3" cy="13" r=".9" /><circle cx="14.7" cy="13" r=".9" /></>,
  facilities:  <><path d="M12 21s-6-5.2-6-10.5a6 6 0 0 1 12 0C18 15.8 12 21 12 21z" /><circle cx="12" cy="10.5" r="2.3" /></>,
  blog:        <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5V5.5M8 7h8M8 10.5h6" /></>,
  sell:        <><path d="M4 20l4-1L19 8a2 2 0 0 0-3-3L5 16z" /><path d="M13 7l4 4" /></>,
  manage:      <><path d="M3 8l9-4 9 4v9l-9 4-9-4z" /><path d="M3 8l9 4 9-4M12 12v9" /></>,
  contact:     <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 8l9 6 9-6" /></>,
  orders:      <><path d="M6 8h12l-1 12H7z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
  settings:    <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></>,
  logout:      <><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M14 8l4 4-4 4M18 12H9" /></>,
  search:      <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.3-4.3" /></>,
  heart:       <><path d="M12 20s-7-4.4-7-9.5A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.5C19 15.6 12 20 12 20z" /></>,
};
export const TabIcon = ({ name, size = 22, filled = false }: { name: string; size?: number; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
    style={{ stroke:"currentColor", fill: filled ? "currentColor" : "none", strokeWidth:1.5, strokeLinecap:"round", strokeLinejoin:"round", display:"block", flexShrink:0 }}>
    {TAB_ICON[name] ?? TAB_ICON.home}
  </svg>
);
import { supabase } from "../supabaseClient";

// 画面間で共通の props 型。setPage は遷移先ごとに異なるペイロードを渡すため d?: any
//   (既存の各ページの注釈と同じ慣例に揃えている)
type SetPage = (p: string, d?: any) => void;

/** Card が実際に参照するフィールドだけを列挙 (出品/ギャラリー等 複数の一覧で共用されるため緩め) */
export type CardItem = {
  id: string;
  title?: string;
  price?: number;
  rating?: number;
  reviews?: number;
  seller?: string;
  sellerAvatar?: string;
  sellerIcon?: string;
  imageUrl?: string;
  emoji?: string;
  tag?: string;
  status?: string | null; bg?: string;
};

// ── Logo ─────────────────────────────────────────────────────────────────
export const Logo = ({ size = 32 }) => (
  <div style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", flexShrink:0 }}>
    <img src="/logo.png" width={size*1.5} height={size*1.5} style={{ objectFit:"contain" }} alt="Qocca"/>
    <span style={{ fontSize:size*0.78, fontWeight:700, color:C.orange, letterSpacing:"0.02em", fontFamily:QC_FONT_DISPLAY }}>Qocca</span>
  </div>
);

export const Stars = ({ rating, size = 12 }: { rating: number; size?: number }) => (
  <span style={{ color:C.orange, fontSize:size }}>{"★".repeat(Math.round(rating))}{"☆".repeat(5-Math.round(rating))}</span>
);

export const Tag = ({ text }: { text: string }) => (
  <span style={{ background:C.orangePale, color:C.orange, border:`1px solid ${C.orange}`, fontSize:10, fontWeight:700, padding:"2px 8px", borderRadius:10, whiteSpace:"nowrap" }}>{text}</span>
);

export const Card = ({ item, onClick, liked, onLike }: {
  item: CardItem; onClick: (item: CardItem) => void; liked?: boolean; onLike: (id: string) => void;
}) => (
  <div onClick={() => onClick(item)} style={{
    background:C.white, borderRadius:16, overflow:"hidden",
    cursor:"pointer", border:`1px solid ${C.border}`,
    boxShadow:"0 2px 8px rgba(0,0,0,0.05)", width:"100%"
  }}>
    <div style={{ height:140, background:item.bg || "#F6ECE6", display:"flex", alignItems:"center", justifyContent:"center", fontSize:60, position:"relative", overflow:"hidden" }}>
      {item.imageUrl
        ? <img src={item.imageUrl} alt={item.title} style={{ width:"100%", height:"100%", objectFit:"cover" }}/>
        : item.emoji
      }
      {item.tag && <div style={{ position:"absolute", top:8, left:8 }}><Tag text={item.tag}/></div>}
      {item.status === "sold_out" && (
        <div style={{ position:"absolute", bottom:8, left:8, background:"rgba(44,41,38,0.72)", color:"#FAF7F2", fontSize:11, fontWeight:500, padding:"4px 10px", borderRadius:999 }}>売り切れ</div>
      )}
      <button onClick={e=>{e.stopPropagation();onLike(item.id);}} style={{
        position:"absolute", top:8, right:8, width:30, height:30, borderRadius:"50%",
        background:"rgba(255,255,255,0.92)", border:"none", cursor:"pointer", fontSize:14,
        display:"flex", alignItems:"center", justifyContent:"center", color: liked ? C.red : C.warmGray
      }} aria-label={liked ? "お気に入りから外す" : "お気に入りに入れる"}><TabIcon name="heart" size={16} filled={liked} /></button>
    </div>
    <div style={{ padding:"10px 12px 12px" }}>
      <div style={{ fontSize:13, fontWeight:700, color:C.dark, lineHeight:1.4, marginBottom:4,
        overflow:"hidden", display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>
        {item.title}
      </div>
      <div style={{ fontSize:11, color:C.warmGray, marginBottom:6, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
        {item.sellerAvatar
          ? <img src={item.sellerAvatar} alt="" style={{ width:14, height:14, borderRadius:"50%", marginRight:4, verticalAlign:"middle" }}/>
          : <span>{item.sellerIcon} </span>
        }
        {item.seller}
      </div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <span style={{ fontSize:15, fontWeight:700, color:C.dark }}>¥{item.price?.toLocaleString()}</span>
        {(item.rating ?? 0) > 0 && (
          <div style={{ display:"flex", alignItems:"center", gap:3 }}>
            <Stars rating={item.rating ?? 0} size={11}/>
            <span style={{ fontSize:10, color:C.warmGray }}>({item.reviews})</span>
          </div>
        )}
      </div>
    </div>
  </div>
);

// ── User Menu (ログイン後のアイコンメニュー) ──────────────────────────────
export const UserMenu = ({ setPage }: { setPage: SetPage }) => {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState<{ display_name?: string; avatar_url?: string; bio?: string; created_at?: string; font_display_name?: string | null } | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name, avatar_url, bio, created_at, font_display_name")
        .eq("id", user.id)
        .single();
      if (data) setProfile(data);
    })();
  }, [user?.id]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const displayName = profile?.display_name || user?.user_metadata?.display_name || user?.email?.split("@")[0] || "ユーザー";
  const initial = displayName.charAt(0).toUpperCase();

  const handleSignOut = async () => {
    await signOut();
    setOpen(false);
    setPage("home");
  };

  return (
    <div ref={ref} style={{ position:"relative" }}>
      <button onClick={()=>setOpen(!open)} style={{
        width:36, height:36, borderRadius:"50%", background: profile?.avatar_url ? `url(${profile.avatar_url}) center/cover` : C.orange,
        border:"none", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
        fontSize:15, fontWeight:800, color:"#fff"
      }}>{!profile?.avatar_url && initial}</button>
      {open && (
        <div style={{
          position:"absolute", top:44, right:0, background:C.white,
          borderRadius:16, border:`1px solid ${C.border}`,
          boxShadow:"0 8px 32px rgba(0,0,0,0.12)", padding:"8px", width:220, zIndex:999
        }}>
          <div style={{ padding:"12px 14px", borderBottom:`1px solid ${C.border}`, marginBottom:4 }}>
            <div style={{ fontSize:14, fontWeight:800, color:C.dark, fontFamily: resolveFontFamily(profile?.font_display_name) }}>{displayName}</div>
            <div style={{ fontSize:11, color:C.warmGray, marginTop:2, overflow:"hidden", textOverflow:"ellipsis" }}>{user?.email}</div>
          </div>
          {[
            // 2026/7/7 設定タブ消失バグ修正: setTimeout+CustomEvent の取りこぼしレースを廃し、
            //   navigate state (setPage 第2引数 {tab}) でマウント時に確実にタブを開く。
            { icon:"person", label:"マイページ", action:()=>{ setPage("mypage"); setOpen(false); }},
            { icon:"orders", label:"注文履歴", action:()=>{ setPage("mypage", { tab: "orders" }); setOpen(false); }},
            { icon:"settings", label:"設定", action:()=>{ setPage("mypage", { tab: "addresses" }); setOpen(false); }},
          ].map(item=>(
            <button key={item.label} onClick={item.action} style={{
              width:"100%", padding:"10px 14px", border:"none", borderRadius:10,
              background:"transparent", cursor:"pointer", display:"flex", alignItems:"center",
              gap:10, fontFamily:"inherit", fontSize:13, fontWeight:600, color:C.dark, textAlign:"left"
            }}>
              <span style={{ color:C.warmGray }}><TabIcon name={item.icon} size={18} /></span>{item.label}
            </button>
          ))}
          <div style={{ borderTop:`1px solid ${C.border}`, marginTop:4, paddingTop:4 }}>
            <button onClick={handleSignOut} style={{
              width:"100%", padding:"10px 14px", border:"none", borderRadius:10,
              background:"transparent", cursor:"pointer", display:"flex", alignItems:"center",
              gap:10, fontFamily:"inherit", fontSize:13, fontWeight:600, color:C.red, textAlign:"left"
            }}>
              <TabIcon name="logout" size={18} />ログアウト
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ── PC用サイドバー (v3.1 準拠 3層構造) ───────────────────────────────────
// 既存呼び出し側との互換性のため activeCat / setActiveCat props は受け取るが未使用
export const Sidebar = ({ setPage, activeCat: _activeCat, setActiveCat: _setActiveCat }: any) => {
  const [hoverKey, setHoverKey] = useState<string | null>(null);

  // MyPage の特定タブを開く (Sidebar 「管理する」用)
  // 2026/7/7 設定タブ消失バグ修正: setTimeout+CustomEvent レースを廃し navigate state で確実に開く。
  const openMyPageTab = (tab: string) => {
    setPage("mypage", { tab });
  };

  const sections: Array<{ heading: string; items: Array<{ key: string; icon: string; label: string; onClick: () => void }> }> = [
    {
      heading: "街を歩く",
      items: [
        { key: "gallery",     icon: "gallery",     label: "ギャラリー",      onClick: () => setPage("gallery") },
        { key: "petgallery",  icon: "petgallery",  label: "うちの子たち",    onClick: () => setPage("petgallery") },
        { key: "communities", icon: "communities", label: "広場",            onClick: () => setPage("communities") },
        { key: "events",      icon: "events",      label: "イベント",        onClick: () => setPage("events") },
        { key: "facilities",  icon: "facilities",  label: "地図",            onClick: () => setPage("facilities") },
        { key: "petwalker",   icon: "petwalker",   label: "おでかけ",        onClick: () => setPage("petwalker") },
        { key: "blog",        icon: "blog",        label: "ブログ",          onClick: () => setPage("blog") },
      ],
    },
    {
      heading: "作品を置く",
      items: [
        { key: "sell",        icon: "sell",        label: "出品する",        onClick: () => setPage("sell") },
        { key: "manage",      icon: "manage",      label: "管理する",        onClick: () => openMyPageTab("sales") },
      ],
    },
    {
      heading: "暮らしの設定",
      items: [
        { key: "mypage",      icon: "person",      label: "マイページ",      onClick: () => setPage("mypage") },
        { key: "contact",     icon: "contact",     label: "お問い合わせ",    onClick: () => setPage("contact") },
      ],
    },
  ];

  return (
    <div style={{ width:260, flexShrink:0, alignSelf:"flex-start", position:"sticky", top:92, paddingTop:24 }}>
      {sections.map((section, sIdx) => (
        <div key={section.heading}>
          <div style={{
            fontSize: 12,
            fontWeight: 400,
            color: C.warmGray,
            padding: "12px 18px 8px",
            letterSpacing: "0.08em",
            opacity: 0.85,
          }}>
            {section.heading}
          </div>
          {section.items.map(item => {
            const isHover = hoverKey === item.key;
            return (
              <button
                key={item.key}
                onClick={item.onClick}
                onMouseEnter={() => setHoverKey(item.key)}
                onMouseLeave={() => setHoverKey(null)}
                style={{
                  width: "100%",
                  padding: "10px 18px",
                  border: "none",
                  borderRadius: 10,
                  background: "transparent",
                  color: isHover ? C.orange : C.dark,
                  fontWeight: 400,
                  fontSize: 14,
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  fontFamily: "inherit",
                  marginBottom: 1,
                  transition: "color 0.4s ease",
                }}
              >
                <span style={{ opacity: 0.85, width: 22, display: "inline-flex", justifyContent: "center" }}><TabIcon name={item.icon} size={19} /></span>
                <span>{item.label}</span>
              </button>
            );
          })}
          {sIdx < sections.length - 1 && (
            <div style={{
              margin: "14px 18px",
              height: 1,
              background: C.border,
              opacity: 0.5,
            }} />
          )}
        </div>
      ))}
    </div>
  );
};

// ── PC用ナビバー ───────────────────────────────────────────────────────────
export const PCNavbar = ({ setPage, search, setSearch }: {
  setPage: SetPage; search: string; setSearch: (v: string) => void;
  /** App.tsx から渡されるが PCNavbar 内では未使用 (受け取りだけ許容) */
  liked?: Record<string, boolean>;
}) => {
  const { user } = useAuth();
  return (
    <nav style={{
      position:"fixed", top:0, left:0, right:0, zIndex:200,
      background:"rgba(250,250,247,0.97)", backdropFilter:"blur(12px)",
      borderBottom:`1px solid ${C.border}`, height:68,
      display:"flex", alignItems:"center", padding:"0 48px", gap:24, width:"100%", boxSizing:"border-box"
    }}>
      <div onClick={()=>setPage("home")} style={{ flexShrink:0 }}><Logo size={32}/></div>
      <div style={{ flex:1, maxWidth:480, position:"relative" }}>
        <span style={{ position:"absolute", left:14, top:"50%", transform:"translateY(-50%)", color:C.warmGray, display:"flex" }}><TabIcon name="search" size={16} /></span>
        <input value={search} onChange={e=>setSearch(e.target.value)} onFocus={()=>setPage("search")}
          placeholder="ペット専門サービスを探す..."
          style={{ width:"100%", padding:"10px 14px 10px 42px", borderRadius:12, border:`1.5px solid ${C.border}`,
            fontSize:14, outline:"none", fontFamily:"inherit", background:C.lightGray, color:C.dark, boxSizing:"border-box" }}
        />
      </div>
      {/* 依頼書 #134 Phase 2 後追い (2026/6/6): 中間幅 (~960px) で折り返す問題を nowrap + clamp gap で解消 */}
      <div style={{ display:"flex", alignItems:"center", gap:"clamp(6px, 1.2vw, 16px)", marginLeft:"auto", flexWrap:"nowrap", minWidth:0 }}>
        {[["home","ホーム"],["search","さがす"],["events","イベント"],["gallery","ギャラリー"],["petwalker","おでかけ"],["liked","お気に入り"]].map(([id,label])=>(
          <button key={id} onClick={()=>setPage(id)} style={{
            background:"none", border:"none", cursor:"pointer", fontFamily:"inherit",
            fontSize:14, fontWeight:700, color:C.dark, padding:"4px clamp(4px, 0.6vw, 8px)",
            whiteSpace:"nowrap", flexShrink:0
          }}>{label}</button>
        ))}
        <button onClick={()=>setPage("sell")} style={{
          padding:"9px clamp(12px, 1.6vw, 20px)", background:QC.terracotta, border:"none", borderRadius:10,
          color:QC.warmWhite, fontWeight:500, fontSize:14, cursor:"pointer", fontFamily:"inherit",
          whiteSpace:"nowrap", flexShrink:0
        }}>出品する</button>
        {user ? (
          <UserMenu setPage={setPage}/>
        ) : (
          <button onClick={()=>setPage("signup")} style={{
            padding:"9px clamp(12px, 1.6vw, 20px)", background:C.white, border:`1.5px solid ${C.border}`, borderRadius:10,
            color:C.dark, fontWeight:700, fontSize:14, cursor:"pointer", fontFamily:"inherit",
            whiteSpace:"nowrap", flexShrink:0
          }}>ログイン</button>
        )}
      </div>
    </nav>
  );
};

// ── Mobile Navbar (v3.1 準拠 3層構造、PC Sidebar と統一) ──────────────────
export const Navbar = ({ setPage, liked: _liked, search, setSearch }: any) => {
  const { user } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", h);
    return () => window.removeEventListener("scroll", h);
  }, []);

  // MyPage の特定タブを開く (「管理する」用、PC Sidebar と共通)
  // 2026/7/7 設定タブ消失バグ修正: setTimeout+CustomEvent レースを廃し navigate state で確実に開く。
  const openMyPageTab = (tab: string) => {
    setPage("mypage", { tab });
    setMenuOpen(false);
  };

  const navigate = (page: string) => {
    setPage(page);
    setMenuOpen(false);
  };

  // PC Sidebar と完全に同じ3階層構造
  const sections: Array<{
    heading: string;
    items: Array<{ key: string; icon: string; label: string; onClick: () => void; requireAuth?: boolean }>;
  }> = [
    {
      heading: "街を歩く",
      items: [
        { key: "gallery",     icon: "gallery",     label: "ギャラリー",      onClick: () => navigate("gallery") },
        { key: "petgallery",  icon: "petgallery",  label: "うちの子たち",    onClick: () => navigate("petgallery") },
        { key: "communities", icon: "communities", label: "広場",            onClick: () => navigate("communities") },
        { key: "events",      icon: "events",      label: "イベント",        onClick: () => navigate("events") },
        { key: "facilities",  icon: "facilities",  label: "地図",            onClick: () => navigate("facilities") },
        { key: "petwalker",   icon: "petwalker",   label: "おでかけ",        onClick: () => navigate("petwalker") },
        { key: "blog",        icon: "blog",        label: "ブログ",          onClick: () => navigate("blog") },
      ],
    },
    {
      heading: "作品を置く",
      items: [
        { key: "sell",        icon: "sell",        label: "出品する",        onClick: () => navigate("sell") },
        { key: "manage",      icon: "manage",      label: "管理する",        onClick: () => openMyPageTab("sales"), requireAuth: true },
      ],
    },
    {
      heading: "暮らしの設定",
      items: [
        { key: "mypage",      icon: "person",      label: "マイページ",      onClick: () => navigate("mypage"), requireAuth: true },
        { key: "contact",     icon: "contact",     label: "お問い合わせ",    onClick: () => navigate("contact") },
      ],
    },
  ];

  return (
    <>
      <nav style={{
        position:"fixed", top:0, left:0, right:0, zIndex:200,
        background: scrolled ? "rgba(250,250,247,0.97)" : C.white,
        backdropFilter:"blur(12px)",
        borderBottom:`1px solid ${scrolled ? C.border : "transparent"}`,
        padding:"0 16px", height:60,
        display:"flex", alignItems:"center", justifyContent:"space-between", gap:10,
        transition:"all 0.3s"
      }}>
        <div onClick={()=>setMenuOpen(!menuOpen)} style={{ cursor:"pointer", fontSize:22, flexShrink:0, width:32, height:44, display:"flex", alignItems:"center", justifyContent:"center" }}>
          {menuOpen ? "✕" : "☰"}
        </div>
        <div onClick={()=>setPage("home")} style={{ flexShrink:0, cursor:"pointer" }}><Logo size={30}/></div>
        <div style={{ flex:1, maxWidth:280, position:"relative" }}>
          <span style={{ position:"absolute", left:10, top:"50%", transform:"translateY(-50%)", color:C.warmGray, display:"flex" }}><TabIcon name="search" size={14} /></span>
          <input value={search} onChange={e=>setSearch(e.target.value)} onFocus={()=>setPage("search")}
            placeholder="サービスを探す..."
            style={{ width:"100%", padding:"8px 10px 8px 30px", borderRadius:10, border:`1.5px solid ${C.border}`,
              fontSize:13, outline:"none", fontFamily:"inherit", background:C.lightGray, color:C.dark, boxSizing:"border-box" }}
          />
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:8, flexShrink:0 }}>
          {user ? (
            <UserMenu setPage={setPage}/>
          ) : (
            <button onClick={()=>setPage("signup")} style={{
              minHeight:44, padding:"8px 14px", background:"transparent",
              border:`1.5px solid ${C.orange}`, borderRadius:10,
              color:C.orange, fontWeight:700, fontSize:12,
              cursor:"pointer", whiteSpace:"nowrap", fontFamily:"inherit",
              display:"flex", alignItems:"center", gap:4,
              transition:"background 0.3s ease, color 0.3s ease",
            }}>ログイン<span style={{ fontSize: 11, opacity: 0.85 }}>→</span></button>
          )}
        </div>
      </nav>

      {/* ハンバーガーメニュー (3 階層) */}
      {menuOpen && (
        <div style={{ position:"fixed", inset:0, zIndex:199 }} onClick={()=>setMenuOpen(false)}>
          <div style={{
            position:"fixed", top:60, left:0, right:0, background:C.white,
            borderBottom:`1px solid ${C.border}`, boxShadow:"0 8px 24px rgba(0,0,0,0.12)",
            padding:"8px 0 12px", maxHeight:"80vh", overflow:"auto"
          }} onClick={e=>e.stopPropagation()}>
            {sections.map((section, sIdx) => {
              // ログイン必要な項目を非ログイン時にフィルタ
              const items = section.items.filter(item => !item.requireAuth || !!user);
              if (items.length === 0) return null;
              return (
                <div key={section.heading}>
                  <div style={{
                    fontSize: 11,
                    fontWeight: 400,
                    color: C.warmGray,
                    padding: "12px 20px 6px",
                    letterSpacing: "0.08em",
                    opacity: 0.85,
                  }}>
                    {section.heading}
                  </div>
                  {items.map(item => (
                    <button
                      key={item.key}
                      onClick={item.onClick}
                      style={{
                        width: "100%",
                        padding: "14px 20px",
                        border: "none",
                        background: "transparent",
                        display: "flex",
                        alignItems: "center",
                        gap: 14,
                        cursor: "pointer",
                        fontFamily: "inherit",
                        fontSize: 15,
                        fontWeight: 400,
                        color: C.dark,
                        textAlign: "left",
                      }}
                    >
                      <span style={{ opacity: 0.85, width: 24, display: "inline-flex", justifyContent: "center" }}><TabIcon name={item.icon} size={20} /></span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                  {sIdx < sections.length - 1 && (
                    <div style={{
                      margin: "10px 20px",
                      height: 1,
                      background: C.border,
                      opacity: 0.5,
                    }} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};

export const OrderStatusBar = ({ status }: { status: string }) => {
  const idx = stepIndex(status);
  if (idx < 0) return (
    <div style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 14px", background:status==="refunded"?"#FFEBEE":"#F6ECE6", borderRadius:12 }}>
      <span style={{ fontSize:18, color:status==="refunded"?C.red:C.orange, display:"inline-flex" }}><LineIcon name={status==="refunded"?"coin":"closeCircle"} size={18} /></span>
      <span style={{ fontSize:13, fontWeight:700, color:status==="refunded"?C.red:C.orange }}>{status==="refunded"?"返金済み":"キャンセル"}</span>
    </div>
  );
  return (
    <div style={{ display:"flex", alignItems:"center", gap:0, padding:"12px 0" }}>
      {ORDER_STEPS.map((step, i) => {
        const isActive = i <= idx;
        const isCurrent = i === idx;
        const isDisputed = status==="disputed" && i===2;
        return (
          <div key={step.key} style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", position:"relative" }}>
            {i > 0 && <div style={{ position:"absolute", top:16, left:"-50%", right:"50%", height:3, background:isActive?C.orange:C.border, borderRadius:2, zIndex:0 }}/>}
            <div style={{
              width:32, height:32, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:14, zIndex:1, position:"relative",
              background:isDisputed?"#FFEBEE":isActive?C.orange:C.lightGray,
              color:isDisputed?C.red:isActive?"#fff":C.warmGray,
              border:isCurrent?`3px solid ${isDisputed?C.red:C.orange}`:"3px solid transparent",
              fontWeight:800
            }}>{isDisputed?<LineIcon name="warning" size={16} />:step.icon}</div>
            <div style={{ fontSize:9, fontWeight:700, color:isDisputed?C.red:isActive?C.orange:C.warmGray, marginTop:4, textAlign:"center", whiteSpace:"nowrap" }}>
              {isDisputed?"異議中":step.label}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const SharedFooter = ({ setPage }: { setPage: SetPage }) => (
  <footer style={{ background:"#0D0A05", padding:"24px 16px" }}>
    <Logo size={24}/>
    <div style={{ display:"flex", flexWrap:"wrap", gap:16, marginTop:16 }}>
      {[["help","ヘルプ"],["faq","FAQ"],["terms","利用規約"],["privacy","プライバシー"],["tokusho","特定商取引法"],["contact","お問い合わせ"]].map(([id,l])=>(
        <span key={id} onClick={()=>setPage(id)} style={{ fontSize:11, color:"rgba(255,255,255,0.3)", cursor:"pointer" }}>{l}</span>
      ))}
    </div>
    <div style={{ fontSize:11, color:"rgba(255,255,255,0.2)", marginTop:12 }}>© 2026 Qocca Inc.</div>
  </footer>
);

// ── Bottom Tab Bar (Mobile) ───────────────────────────────────────────────
export const TabBar = ({ page, setPage }: { page: string; setPage: SetPage }) => {
  const { user } = useAuth();
  const tabs = [
    { id:"home", icon:"home", label:"ホーム" },
    { id:"communities", icon:"communities", label:"コミュニティ" },
    { id:"sell", icon:"plus", label:"" },
    { id:"events", icon:"events", label:"イベント" },
    { id:"petwalker", icon:"petwalker", label:"おでかけ" },
    { id: user ? "mypage" : "signup", icon:"person", label: user ? "マイページ" : "ログイン" },
  ];
  return (
    <div style={{
      position:"fixed", bottom:0, left:0, right:0, zIndex:200,
      background:C.white, borderTop:`1px solid ${C.border}`,
      display:"flex", paddingBottom:"env(safe-area-inset-bottom, 8px)",
      boxShadow:"0 -4px 20px rgba(0,0,0,0.06)"
    }}>
      {tabs.map(t=>(
        <button key={t.id} onClick={()=>setPage(t.id)} style={{
          flex:1, background:"none", border:"none", padding:"10px 0 4px",
          cursor:"pointer", display:"flex", flexDirection:"column", alignItems:"center", gap:2
        }}>
          {t.id==="sell" ? (
            <div aria-label="出品する" style={{
              width:44, height:44, borderRadius:"50%", background:C.white,
              border:`1.5px solid ${QC.terracotta}`, color:QC.terracotta,
              display:"flex", alignItems:"center", justifyContent:"center",
              marginTop:-18, boxShadow:"0 4px 14px rgba(201,123,95,0.22)"
            }}><TabIcon name="plus" size={20} /></div>
          ) : (
            <>
              <span style={{ color: page===t.id ? QC.terracotta : C.warmGray, transition:"color 0.6s ease" }}><TabIcon name={t.icon} /></span>
              <span style={{ fontSize:9, fontWeight:500, letterSpacing:"0.04em", color: page===t.id ? QC.terracotta : C.warmGray, whiteSpace:"nowrap" }}>{t.label}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
};

export const PCBanner = ({ setPage }: { setPage: SetPage }) => (
  <div style={{
    background:`linear-gradient(135deg, ${C.orange}, ${C.orangeLight})`,
    borderRadius:20, padding:"32px 36px", position:"relative", overflow:"hidden",
    display:"flex", alignItems:"center", justifyContent:"space-between",
    marginTop:32, marginBottom:8
  }}>
    <div style={{ position:"absolute", right:-10, top:-10, fontSize:120, opacity:0.1, pointerEvents:"none", color:"#fff" }}><LineIcon name="paw" size={120} strokeWidth={1} /></div>
    <div style={{ position:"relative", zIndex:1 }}>
      <div style={{ fontSize:12, fontWeight:700, color:"rgba(255,255,255,0.8)", marginBottom:4 }}>CREATOR WANTED</div>
      <h3 style={{ fontSize:22, fontWeight:900, color:"#fff", lineHeight:1.3 }}>あなたのスキルをペット好きに届けよう</h3>
      <p style={{ color:"rgba(255,255,255,0.85)", fontSize:13, marginTop:6 }}>初回出品は手数料0%！購入者は表示価格のみ</p>
    </div>
    <button onClick={()=>setPage("sell")} style={{ padding:"12px 28px", background:"#fff", border:"none", borderRadius:12, color:C.orange, fontWeight:800, fontSize:14, cursor:"pointer", flexShrink:0, position:"relative", zIndex:1 }}><LineIcon name="paw" size={14} /> 無料で出品を始める</button>
  </div>
);
