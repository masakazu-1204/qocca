// コミュニティ/イベント ページ群 (App.tsx 分割 Phase5 ③community)
// PCHeroSection / EventsPage / CreateCommunityModal / CommunitiesPage / CommunityDetailPage / ReportMessageModal
// ⚠️ ロジック・参照名は App.tsx 時点から1文字も改変なし (切り取って移動)。
// ⚠️ detectContacts/detectNGWords(決済防御+SNS安全の心臓部) は utils/moderation を参照のみ。CommentModal(SNS防御) は外部モジュール。
// ⚠️ PCHeroSection は現状デッドコード(使用箇所ゼロ)だが温存のため module-private で保持 (King 判断)。

import { useState, useEffect, useRef, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { C, QC, QC_FONT_JP } from "../constants/theme";
import { supabase } from "../supabaseClient";
import { useAuth } from "../contexts/AuthContext";
import { PET_CATEGORIES, evPetLabel, evPetColor, evPetBg } from "../constants/pets";
import { EVENT_CATS, EVENT_CATEGORY_LABEL, PREFS_47_ORDER, COMMUNITY_CATEGORIES } from "../constants/data";
import { detectContacts, detectNGWords } from "../utils/moderation";
import CommentModal from "../components/CommentModal";
import { LineIcon } from "../components/LineIcon";
import type { ReactNode } from "react";
import type { CommentTargetType } from "../types";
import type { SetPage } from "../types";

/** events 行を一覧カード表示用に変換した形 (fetch 時の map で生成される) */
type EventCard = {
  id: string; title: string; date: string; time: string; place: string;
  pref: string; pet: string; fee: string; image: string;
  organizer: string; url: string; desc: string;
  likes: number; joins: number; comments: number;
  category: string; bg: string; organizer_id?: string;
};
/** イベント投稿フォーム (image_url は投稿時のみ使うため任意) */
type EventForm = {
  title: string; event_date: string; event_time: string; place: string;
  prefecture: string; pet_type: string; fee: string; category: string;
  description: string; image_url?: string;
};


// ── EVENTS PAGE ───────────────────────────────────────────────────────────
export const EventsPage = ({ isPC, setPage }: { isPC?: boolean; setPage: SetPage }) => {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [pref, setPref] = useState("すべて");
  const [cat, setCat] = useState("すべて");
  const [pet, setPet] = useState("すべて");
  const [evLiked, setEvLiked] = useState<Record<string, boolean>>({});
  const [joined, setJoined] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<EventCard | null>(null);
  const [showPost, setShowPost] = useState(false);

  // 2026/6/28 軽傷UX: イベント詳細モーダル表示中の右スワイプ/戻る で別ページに飛ばずモーダルだけ閉じる。
  //   pushState で履歴に印を積み popstate で印を見て selected=null。petwalker PR#60 と同パターン。
  const EVENT_MODAL_MARK = "community_event_modal";
  const openEvent = (ev: EventCard) => {
    setSelected(ev);
    window.history.pushState({ [EVENT_MODAL_MARK]: ev?.id || true }, "");
  };
  const closeEvent = () => {
    const marker = (window.history.state as { [k: string]: unknown } | null)?.[EVENT_MODAL_MARK];
    if (marker) window.history.back(); else setSelected(null);
  };
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const marker = (e.state as { [k: string]: unknown } | null)?.[EVENT_MODAL_MARK];
      if (!marker) setSelected(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [form, setForm] = useState<EventForm>({ title:"", event_date:"", event_time:"", place:"", prefecture:"東京都", pet_type:"both", fee:"", category:"フェスタ", description:"" });
  const [submitting, setSubmitting] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentTarget, setCommentTarget] = useState<{ type: CommentTargetType; id: string; ownerId: string } | null>(null);

  // DB からイベントを取得
  const fetchEvents = async () => {
    setLoading(true);
    // 2026/6/28: 日付フィルタ追加 — 開催日が過ぎたイベントを自動で非表示に
    // 2026/10/22: 日付は JST で判定 (UTC だと朝 9 時まで前日扱いだった)。複数日のイベントは end_date まで出す。
    //   終わったイベントは毎日 0:30 に cron (events-mark-ended-daily) が消す (住民の投稿は ended で残る)
    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from("events")
      .select("*")
      .in("status", ["approved", "sold_out"])
      .or(`event_date.gte.${today},end_date.gte.${today}`)
      .order("event_date", { ascending: true });
    if (!error && data) {
      // モックデータの形式に合わせて変換
      const converted = data.map(e => ({
        id: e.id,
        title: e.title,
        date: e.end_date && e.end_date !== e.event_date ? `${e.event_date} 〜 ${e.end_date}` : e.event_date,
        time: e.event_time || "",
        place: e.place,
        pref: e.prefecture,
        pet: e.pet_type,
        fee: e.fee || "無料",
        image: e.image_url || "🐾",
        organizer: "",
        url: [e.official_url, e.url, e.source_url].find((u: string | null) => /^https?:\/\//.test(u || "")) || "",
        desc: e.description,
        likes: e.like_count || 0,
        joins: 0,
        comments: 0,
        category: EVENT_CATEGORY_LABEL[e.event_category || ""] || e.category || "フェスタ",
        bg: e.pet_type === "dog" ? "#F6ECE6" : e.pet_type === "cat" ? "#F3E5F5" : "#E8F5E9",
        organizer_id: e.organizer_id,
      }));
      setEvents(converted);
    }
    setLoading(false);
  };

  useEffect(() => { fetchEvents(); }, []);

  // イベント投稿
  const handleSubmitEvent = async () => {
    if (!user || !form.title || !form.event_date) return;
    setSubmitting(true);
    const { error } = await supabase.from("events").insert({
      organizer_id: user.id,
      title: form.title,
      description: form.description,
      event_date: form.event_date,
      event_time: form.event_time,
      place: form.place,
      prefecture: form.prefecture,
      pet_type: form.pet_type,
      fee: form.fee,
      category: form.category,
      image_url: form.image_url || "",
      // 2026/10/22 King「承認が面倒やからそのまま載せてほしい」: 審査なしで公開。困った投稿は管理画面から消す
      status: "approved",
    });
    setSubmitting(false);
    if (!error) {
      setShowPost(false);
      setForm({ title:"", event_date:"", event_time:"", place:"", prefecture:"東京都", pet_type:"both", fee:"", category:"フェスタ", description:"", image_url:"" });
      alert("投稿しました。イベント一覧に公開されています。");
      fetchEvents();
    } else {
      alert("投稿に失敗しました: " + error.message);
    }
  };

  // 依頼書 #122 (2026/6/5): 旧 EVENT_PREFS 5 件固定 → 実データから動的生成
  //   - approved events の prefecture を unique 抽出
  //   - PREFS_47_ORDER (北→南順) でソート、未収録の表記揺れは末尾に
  //   - "すべて" 先頭 + 該当 0 件のフィルタ pill を並べない (UX 維持)
  const dynamicPrefs = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) {
      const p = (e as any).pref;
      if (typeof p === "string" && p.trim() !== "") set.add(p.trim());
    }
    const inOrder = PREFS_47_ORDER.filter(p => set.has(p));
    const extras = Array.from(set).filter(p => !PREFS_47_ORDER.includes(p)).sort();
    return ["すべて", ...inOrder, ...extras];
  }, [events]);

  // 押しても 0 件になる札は出さない
  const catChips = useMemo(() => ["すべて", ...Array.from(new Set(events.map(e => e.category)))], [events]);
  const petChips = useMemo(() => {
    const has = new Set(events.map(e => e.pet));
    return PET_CATEGORIES.filter(c => has.has(c.id) || (has.has("both") && (c.id === "dog" || c.id === "cat")));
  }, [events]);

  const filtered = events.filter(e => {
    if (pref !== "すべて" && e.pref !== pref) return false;
    if (cat !== "すべて" && e.category !== cat) return false;
    // 「両方」は犬の人にも猫の人にも関係があるので、犬・猫どちらで絞っても出す
    if (pet !== "すべて" && e.pet !== pet && !(e.pet === "both" && (pet === "dog" || pet === "cat"))) return false;
    return true;
  });

  return (
    <div style={{ paddingTop: isPC ? 0 : 60, minHeight:"100vh", background:C.cream }}>
      <div style={{ background:`linear-gradient(135deg, ${C.dark}, ${C.darkBrown})`, padding: isPC ? "24px 0 0" : "20px 16px 0", borderRadius: isPC ? 16 : 0, marginBottom:16, overflow:"hidden" }}>
        <div>
          <div style={{ fontSize:22, fontWeight:900, color:C.white, marginBottom:4 }}><LineIcon name="paw" size={20} /> ペットイベント</div>
          <div style={{ fontSize:13, color:"rgba(255,255,255,0.6)", marginBottom:16 }}>全国のペットイベントを探そう・投稿しよう</div>
        </div>
        <div style={{ display:"flex", gap:4 }}>
          <button style={{ padding:"10px 16px", border:"none", borderRadius:"10px 10px 0 0", background:C.cream, color:C.orange, fontWeight:800, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}><LineIcon name="clipboard" size={13} /> 一覧</button>
          <button onClick={()=>{ if(!user){ setPage&&setPage("login"); return; } setShowPost(true); }} style={{ padding:"10px 16px", border:"none", borderRadius:"10px 10px 0 0", background:"rgba(255,255,255,0.1)", color:"rgba(255,255,255,0.7)", fontWeight:800, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}><LineIcon name="pencil" size={13} /> 投稿する</button>
        </div>
      </div>
      <div style={{ marginBottom:16, padding: isPC ? 0 : "0 16px" }}>
        <div style={{ fontSize:12, fontWeight:700, color:C.warmGray, marginBottom:8 }}>都道府県</div>
        <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:4 }}>
          {/* 依頼書 #122 (2026/6/5): 旧固定 EVENT_PREFS (5件のみ) → dynamicPrefs (events から useMemo で抽出) */}
          {dynamicPrefs.map(p=>(
            <button key={p} onClick={()=>setPref(p)} style={{ flexShrink:0, padding:"6px 14px", border:`1.5px solid ${pref===p?C.orange:C.border}`, borderRadius:20, background:pref===p?C.orangePale:C.white, color:pref===p?C.orange:C.warmGray, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>{p}</button>
          ))}
        </div>
        <div style={{ fontSize:12, fontWeight:700, color:C.warmGray, margin:"10px 0 8px" }}>カテゴリ</div>
        <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:4 }}>
          {catChips.map(c2=>(
            <button key={c2} onClick={()=>setCat(c2)} style={{ flexShrink:0, padding:"6px 14px", border:`1.5px solid ${cat===c2?C.orange:C.border}`, borderRadius:20, background:cat===c2?C.orangePale:C.white, color:cat===c2?C.orange:C.warmGray, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>{c2}</button>
          ))}
        </div>
        <div style={{ fontSize:12, fontWeight:700, color:C.warmGray, margin:"10px 0 8px" }}>対象ペット</div>
        <div style={{ display:"flex", gap:6 }}>
          {/* 依頼書 #19 (5/27): 動物カテゴリ 17種フィルター (横スクロール) */}
          {[["すべて",<><LineIcon name="paw" size={12} /> すべて</>] as [string,ReactNode],...petChips.map(c=>[c.id, `${c.icon} ${c.label}`] as [string,ReactNode])].map(([v,l])=>(
            <button key={v} onClick={()=>setPet(v)} style={{ flexShrink:0, padding:"6px 14px", border:`1.5px solid ${pet===v?C.orange:C.border}`, borderRadius:20, background:pet===v?C.orangePale:C.white, color:pet===v?C.orange:C.warmGray, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>{l}</button>
          ))}
        </div>
      </div>
      <div style={{ fontSize:13, color:C.warmGray, marginBottom:12, padding: isPC ? 0 : "0 16px" }}>
        {loading ? "読み込み中..." : `${filtered.length}件のイベント`}
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:14, padding: isPC ? "0 0 24px" : "0 16px 24px" }}>
        {filtered.map(ev=>(
          <div key={ev.id} onClick={()=>openEvent(ev)} style={{ background:C.white, borderRadius:18, overflow:"hidden", border:`1px solid ${C.border}`, cursor:"pointer", boxShadow:"0 2px 10px rgba(0,0,0,0.05)", display: isPC ? "flex" : "block" }}>
            <div style={{ height: isPC ? "auto" : 120, width: isPC ? 200 : "auto", flexShrink:0, background:ev.bg, display:"flex", alignItems:"center", justifyContent:"center", fontSize: isPC ? 48 : 60, position:"relative", minHeight: isPC ? 160 : "auto" }}>
              {ev.image && ev.image.startsWith("http") 
  ? <img src={ev.image} style={{ width:"100%", height:"100%", objectFit:"cover" }}/> 
  : ev.image === "🐾" ? <LineIcon name="paw" size={isPC ? 48 : 60} strokeWidth={1} color={C.orange} /> : ev.image}
              <div style={{ position:"absolute", top:10, left:10 }}><span style={{ background:C.orange, color:"#fff", fontSize:11, fontWeight:800, padding:"3px 10px", borderRadius:10 }}>{ev.category}</span></div>
              <div style={{ position:"absolute", top:10, right:10 }}><span style={{ background:evPetBg(ev.pet), color:evPetColor(ev.pet), fontSize:11, fontWeight:800, padding:"3px 10px", borderRadius:10 }}>{evPetLabel(ev.pet)}</span></div>
            </div>
            <div style={{ padding:"14px", flex:1 }}>
              <div style={{ fontSize:15, fontWeight:800, color:C.dark, marginBottom:8, lineHeight:1.4 }}>{ev.title}</div>
              <div style={{ display:"flex", flexDirection:"column", gap:4, marginBottom:10 }}>
                <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:C.warmGray }}><LineIcon name="calendar" size={12} /><span>{ev.date} {ev.time}</span></div>
                <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:C.warmGray }}><LineIcon name="pin" size={12} /><span>{ev.pref} {ev.place}</span></div>
                <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:12, color:C.warmGray }}><LineIcon name="coin" size={12} /><span>参加費:{ev.fee}</span></div>
              </div>
              <div style={{ fontSize:12, color:"#555", lineHeight:1.6, marginBottom:12, overflow:"hidden", display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>{ev.desc}</div>
              <div style={{ display:"flex", gap:8, borderTop:`1px solid ${C.border}`, paddingTop:10 }}>
                <button onClick={e2=>{e2.stopPropagation();setEvLiked(p=>({...p,[ev.id]:!p[ev.id]}));}} style={{ flex:1, padding:"8px", border:`1.5px solid ${evLiked[ev.id]?C.orange:C.border}`, borderRadius:10, background:evLiked[ev.id]?C.orangePale:C.white, color:evLiked[ev.id]?C.orange:C.warmGray, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}><LineIcon name="heart" size={12} filled={!!evLiked[ev.id]} /> {ev.likes+(evLiked[ev.id]?1:0)}</button>
                <button onClick={e2=>{e2.stopPropagation();setJoined(p=>({...p,[ev.id]:!p[ev.id]}));}} style={{ flex:2, padding:"8px", border:"none", borderRadius:10, background:joined[ev.id]?C.green:C.orange, color:"#fff", fontSize:12, fontWeight:800, cursor:"pointer", fontFamily:"inherit" }}>{joined[ev.id]?<><LineIcon name="checkCircle" size={12} /> 参加予定</>:<><LineIcon name="paw" size={12} /> 参加する</>}</button>
                <button onClick={e2=>{ e2.stopPropagation(); setCommentTarget({ type:"event", id: ev.id, ownerId: ev.organizer_id || "" }); setCommentOpen(true); }} style={{ padding:"8px 12px", border:`1.5px solid ${C.border}`, borderRadius:10, background:C.white, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit", color:C.warmGray }}><LineIcon name="bubble" size={12} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {selected && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:300, overflowY:"auto" }} onClick={closeEvent}>
          <div style={{ background:C.white, margin: isPC ? "60px auto" : "40px 16px", maxWidth:600, borderRadius:24, overflow:"hidden" }} onClick={e=>e.stopPropagation()}>
            <div style={{ height:180, background:selected.bg, display:"flex", alignItems:"center", justifyContent:"center", fontSize:80, position:"relative" }}>
              {selected.image && selected.image.startsWith("http")
  ? <img src={selected.image} style={{ width:"100%", height:"100%", objectFit:"cover" }}/>
  : selected.image === "🐾" ? <LineIcon name="paw" size={80} strokeWidth={1} color={C.orange} /> : selected.image}
              <button onClick={closeEvent} style={{ position:"absolute", top:12, right:12, width:36, height:36, borderRadius:"50%", background:"rgba(255,255,255,0.9)", border:"none", cursor:"pointer", fontSize:18 }}>✕</button>
            </div>
            <div style={{ padding:"20px 16px" }}>
              <div style={{ display:"flex", gap:6, marginBottom:10 }}>
                <span style={{ background:C.orangePale, color:C.orange, fontSize:11, fontWeight:800, padding:"3px 10px", borderRadius:10 }}>{selected.category}</span>
                <span style={{ background:evPetBg(selected.pet), color:evPetColor(selected.pet), fontSize:11, fontWeight:800, padding:"3px 10px", borderRadius:10 }}>{evPetLabel(selected.pet)}</span>
              </div>
              <div style={{ fontSize:20, fontWeight:900, color:C.dark, marginBottom:14, lineHeight:1.4 }}>{selected.title}</div>
              {[["calendar","日時",`${selected.date} ${selected.time}`],["pin","場所",`${selected.pref} ${selected.place}`],["coin","参加費",selected.fee]].map(([ic,k,v])=>(
                <div key={k} style={{ display:"flex", gap:10, padding:"10px 0", borderBottom:`1px solid ${C.border}` }}>
                  <span style={{ fontSize:13, color:C.warmGray, minWidth:80 }}><LineIcon name={ic} size={13} /> {k}</span>
                  <span style={{ fontSize:13, fontWeight:700, color:C.dark }}>{v}</span>
                </div>
              ))}
              <div style={{ margin:"14px 0", fontSize:14, color:"#555", lineHeight:1.8 }}>{selected.desc}</div>
              {selected.url && (
  <a href={selected.url} target="_blank" rel="noopener noreferrer" style={{ display:"block", marginTop:12, padding:"10px 16px", background:"#C97B5F", borderRadius:10, color:"#fff", fontWeight:700, fontSize:13, textAlign:"center", textDecoration:"none" }}><LineIcon name="link" size={13} /> 公式サイトで詳細を見る</a>
)}
              <div style={{ display:"flex", gap:10 }}>
                <button onClick={()=>setEvLiked(p=>({...p,[selected.id]:!p[selected.id]}))} style={{ flex:1, padding:"12px", border:`1.5px solid ${evLiked[selected.id]?C.orange:C.border}`, borderRadius:12, background:evLiked[selected.id]?C.orangePale:C.white, color:evLiked[selected.id]?C.orange:C.warmGray, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}><LineIcon name="heart" size={14} filled={!!evLiked[selected.id]} /> {selected.likes+(evLiked[selected.id]?1:0)}</button>
                <button onClick={()=>setJoined(p=>({...p,[selected.id]:!p[selected.id]}))} style={{ flex:2, padding:"12px", border:"none", borderRadius:12, background:joined[selected.id]?C.green:C.orange, color:"#fff", fontWeight:800, fontSize:15, cursor:"pointer", fontFamily:"inherit" }}>{joined[selected.id]?<><LineIcon name="checkCircle" size={15} /> 参加予定!</>:<><LineIcon name="paw" size={15} /> 参加する</>}</button>
                <button onClick={()=>{ setCommentTarget({ type:"event", id: selected.id, ownerId: selected.organizer_id || "" }); setCommentOpen(true); }} style={{ padding:"12px", border:`1.5px solid ${C.border}`, borderRadius:12, background:"#fff", color:C.dark, fontWeight:700, fontSize:15, cursor:"pointer", fontFamily:"inherit" }}><LineIcon name="bubble" size={15} /> コメント</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showPost && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:300, overflowY:"auto" }}>
          <div style={{ background:C.white, margin: isPC ? "60px auto" : "40px 16px", maxWidth:500, borderRadius:24, padding:"24px 16px" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
              <div style={{ fontSize:18, fontWeight:900, color:C.dark }}><LineIcon name="pencil" size={18} /> イベントを投稿</div>
              <button onClick={()=>setShowPost(false)} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:C.warmGray }}>✕</button>
            </div>
            {[["イベント名","title","例:わんわんフェスタ in 東京"],["日付","event_date","例:2026-05-01"],["時間","event_time","例:10:00〜17:00"],["会場名","place","例:代々木公園"],["都道府県","prefecture","例:東京都"],["参加費","fee","例:無料 / 500円"]].map(([label,key,ph])=>(
              <div key={key} style={{ marginBottom:12 }}>
                <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>{label}</label>
                <input value={form[key as keyof typeof form]} onChange={e=>setForm(p=>({...p,[key]:e.target.value}))} placeholder={ph}
                  style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", outline:"none", boxSizing:"border-box" }}/>
              </div>
            ))}
            <div style={{ marginBottom:12 }}>
              <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>対象ペット</label>
              <div style={{ display:"flex", gap:8 }}>
                {/* 依頼書 #19 (5/27): イベント投稿フォーム 動物カテゴリ 17種 */}
                {[["both",<><LineIcon name="paw" size={13} /> 両方</>] as [string,ReactNode],...PET_CATEGORIES.map(c=>[c.id, `${c.icon} ${c.label}`] as [string,ReactNode])].map(([v,l])=>(
                  <button key={v} onClick={()=>setForm(p=>({...p,pet_type:v}))} style={{ flex:1, padding:"10px", border:`2px solid ${form.pet_type===v?C.orange:C.border}`, borderRadius:10, background:form.pet_type===v?C.orangePale:C.white, color:form.pet_type===v?C.orange:C.warmGray, fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>{l}</button>
                ))}
              </div>
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>カテゴリ</label>
              <select value={form.category} onChange={e=>setForm(p=>({...p,category:e.target.value}))}
                style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", outline:"none", background:C.white, boxSizing:"border-box" }}>
                {EVENT_CATS.filter(c=>c!=="すべて").map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div style={{ marginBottom:20 }}>
              <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>イベント詳細</label>
              <textarea value={form.description} onChange={e=>setForm(p=>({...p,description:e.target.value}))} rows={4} placeholder="イベントの詳細・見どころ..."
                style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", outline:"none", resize:"vertical", boxSizing:"border-box" }}/>
            </div>
            <div style={{ marginBottom:12 }}>
  <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>イベント画像</label>
  <input type="file" accept="image/*" onChange={async(e)=>{
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop();
    const path = `events/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("event-images").upload(path, file, { upsert:true });
    if (!error) {
      const { data } = supabase.storage.from("event-images").getPublicUrl(path);
      setForm(p=>({...p, image_url: data.publicUrl}));
    }
  }} style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", cursor:"pointer" }}/>
  {form.image_url && (
    <img src={form.image_url} style={{ width:"100%", height:120, objectFit:"cover", borderRadius:10, marginTop:8 }}/>
  )}
</div>
            <div style={{ marginBottom:12 }}>
  <label style={{ fontSize:12, fontWeight:700, color:C.dark, display:"block", marginBottom:5 }}>イベント画像</label>
  <input type="file" accept="image/*" onChange={async(e)=>{
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop();
    const path = `events/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("event-images").upload(path, file, { upsert:true });
    if (!error) {
      const { data } = supabase.storage.from("event-images").getPublicUrl(path);
      setForm(p=>({...p, image_url: data.publicUrl}));
    }
  }} style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", cursor:"pointer" }}/>
  {form.image_url && form.image_url !== "🐾" && (
    <img src={form.image_url} style={{ width:"100%", height:120, objectFit:"cover", borderRadius:10, marginTop:8 }}/>
  )}
</div>
            <div style={{ background:C.orangePale, borderRadius:12, padding:"12px", fontSize:12, color:C.orange, marginBottom:16 }}><LineIcon name="paw" size={12} /> 投稿すると、すぐにイベント一覧に公開されます。開催日が過ぎると一覧から消えます。</div>
            <button disabled={submitting||!form.title||!form.event_date} onClick={handleSubmitEvent} style={{ width:"100%", padding:"14px", background:(submitting||!form.title||!form.event_date)?C.warmGray:C.orange, border:"none", borderRadius:12, color:"#fff", fontWeight:800, fontSize:15, cursor:(submitting||!form.title||!form.event_date)?"not-allowed":"pointer", fontFamily:"inherit" }}>
              {submitting ? "送信中..." : <><LineIcon name="paw" size={15} /> 投稿する</>}
            </button>
          </div>
        </div>
      )}

      {commentTarget && (
        <CommentModal
          open={commentOpen}
          onClose={()=>setCommentOpen(false)}
          targetType={commentTarget.type}
          targetId={commentTarget.id}
          postOwnerId={commentTarget.ownerId}
          currentUserId={user?.id}
          onRequireLogin={()=>{ setCommentOpen(false); setPage && setPage("login"); }}
          title="コメント"
        />
      )}
    </div>
  );
};


// ── コミュニティカテゴリ ──────────────────────────────────────────────────
// COMMUNITY_CATEGORIES は constants/data.ts へ移動 (Phase 1 ②)

// ── コミュニティ作成モーダル ──────────────────────────────────────────────
const CreateCommunityModal = ({ onClose, onCreated }: { onClose: () => void; onCreated: (id:string) => void }) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("犬種別");
  const [icon, setIcon] = useState("🐶");
  const [submitting, setSubmitting] = useState(false);
  const ICON_CHOICES = ["🐶","🐕","🐩","🐕‍🦺","🐈","🐈‍⬛","🐾","🦴","🏠","🌸","💕","✨","🎀","🎂","🎉","📷","🎨","🍖","🐦","🐰","🦜","🐢"];

  const handleCreate = async () => {
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { alert("ログインが必要です"); setSubmitting(false); return; }
    const { data, error } = await supabase.from("communities").insert({
      name: name.trim(), description: description.trim(), category, icon, creator_id: user.id,
    }).select().single();
    setSubmitting(false);
    if (error) { alert("作成に失敗しました: " + error.message); return; }
    if (data) onCreated(data.id);
  };

  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <div onClick={e=>e.stopPropagation()} style={{ background:C.white, borderRadius:20, padding:"24px 20px", width:"100%", maxWidth:480, maxHeight:"85vh", overflowY:"auto" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
          <div style={{ fontSize:17, fontWeight:900, color:C.dark }}><LineIcon name="bubble" size={17} /> コミュニティを作成</div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:C.warmGray }}>×</button>
        </div>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:6 }}>アイコン</div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginBottom:16 }}>
          {ICON_CHOICES.map(ic => (
            <button key={ic} onClick={()=>setIcon(ic)} style={{ width:36, height:36, borderRadius:8, background: icon === ic ? C.orangePale : C.lightGray, border: icon === ic ? `2px solid ${C.orange}` : "2px solid transparent", fontSize:18, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}>{ic}</button>
          ))}
        </div>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:6 }}>コミュニティ名 <span style={{ color:C.orange }}>*</span></div>
        <input value={name} onChange={e=>setName(e.target.value)} maxLength={40} placeholder="例: シーズー大好き集まれ！" style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:14, fontFamily:"inherit", boxSizing:"border-box", marginBottom:14, outline:"none" }}/>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:6 }}>カテゴリ</div>
        <select value={category} onChange={e=>setCategory(e.target.value)} style={{ width:"100%", padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:14, fontFamily:"inherit", boxSizing:"border-box", marginBottom:14, outline:"none", background:C.white }}>
          {COMMUNITY_CATEGORIES.filter(c=>c!=="すべて").map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:6 }}>説明（任意）</div>
        <textarea value={description} onChange={e=>setDescription(e.target.value)} maxLength={200} placeholder="どんなコミュニティか紹介してください" style={{ width:"100%", minHeight:80, padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", boxSizing:"border-box", marginBottom:6, outline:"none", resize:"vertical" }}/>
        <div style={{ fontSize:11, color:C.warmGray, textAlign:"right", marginBottom:16 }}>{description.length}/200</div>
        <div style={{ fontSize:12, color:C.warmGray, lineHeight:1.8, marginBottom:12 }}>
          コミュニティをひらくと、プロフィールに「広場をひらいた人」の称号が残ります。
        </div>
        <div style={{ background:C.orangePale, borderRadius:10, padding:"10px 12px", marginBottom:16, fontSize:11, color:C.dark, lineHeight:1.5 }}>
          <LineIcon name="pin" size={11} /> ルール: Qocca内の商品紹介はOK。外部サイト誘導や個人連絡先交換は禁止です。
        </div>
        <button onClick={handleCreate} disabled={!name.trim() || submitting} style={{ width:"100%", padding:"14px", background: !name.trim() || submitting ? "#ccc" : C.orange, border:"none", borderRadius:12, color:"#fff", fontWeight:800, fontSize:15, cursor: !name.trim() || submitting ? "not-allowed" : "pointer", fontFamily:"inherit" }}>
          {submitting ? "作成中..." : "コミュニティを作成"}
        </button>
      </div>
    </div>
  );
};

// ── クラファン特典: 限定セクション (2026/8/17) ─────────────────────────
// communities.required_badges (text[]) が設定されたコミュニティは、
// user_badges にそのいずれかを持つ人だけが参加できる (RLS が本体の門番)。
// フロントは「限定」ラベル表示と、参加前の分かりやすい案内を担当する。
const lockLabel = (badges?: string[] | null): string | null => {
  if (!badges || badges.length === 0) return null;
  return badges.length === 1 && badges[0] === "crowdfund-creator"
    ? "創業クリエイター限定" : "創業メンバー限定";
};
const canEnter = (badges: string[] | null | undefined, myBadges: Set<string>): boolean =>
  !badges || badges.length === 0 || badges.some(b => myBadges.has(b));
const boardAgo = (iso: string) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "今日" : d === 1 ? "きのう" : d < 30 ? `${d} 日前` : d < 365 ? `${Math.floor(d / 30)} か月前` : "1 年以上前";
};

// ── コミュニティ一覧ページ ──────────────────────────────────────────────
export const CommunitiesPage = ({ isPC, setPage }: { isPC?: boolean; setPage:(p:string,d?:any)=>void }) => {
  const { user } = useAuth();
  const [communities, setCommunities] = useState<any[]>([]);
  const [myBadges, setMyBadges] = useState<Set<string>>(new Set());
  const [myCommunityIds, setMyCommunityIds] = useState<Set<string>>(new Set());
  const [activeCategory, setActiveCategory] = useState("すべて");
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);

  const fetchCommunities = async () => {
    setLoading(true);
    const { data: comms } = await supabase
      .from("communities")
      .select("*")
      .eq("is_archived", false)
      .order("member_count", { ascending: false });
    // 2026/12/01: 誰でも読めるようになったので、各広場の最新の書き込みを添え、動いている広場を上に出す
    //   (創業メンバー限定の部屋の書き込みは、RLS で参加者にしか返らない)
    const { data: recent } = await supabase.from("community_messages")
      .select("community_id, content, created_at").order("created_at", { ascending: false }).limit(200);
    const latest: Record<string, { content: string; created_at: string }> = {};
    for (const r of (recent || []) as { community_id: string; content: string; created_at: string }[]) {
      if (!latest[r.community_id]) latest[r.community_id] = r;
    }
    const withLatest = (comms || []).map((c: any) => ({ ...c, latest: latest[c.id] || null }));
    withLatest.sort((a: any, b: any) => (b.latest?.created_at || "").localeCompare(a.latest?.created_at || "") || (b.member_count || 0) - (a.member_count || 0));
    setCommunities(withLatest);
    if (user) {
      const { data: mems } = await supabase.from("community_members").select("community_id").eq("user_id", user.id);
      setMyCommunityIds(new Set((mems||[]).map((m:any)=>m.community_id)));
      const { data: badges } = await supabase.from("user_badges").select("badge_id").eq("user_id", user.id);
      setMyBadges(new Set((badges||[]).map((b:any)=>b.badge_id)));
    }
    setLoading(false);
  };

  useEffect(() => { fetchCommunities(); }, [user?.id]);

  const filtered = activeCategory === "すべて" ? communities : communities.filter(c => c.category === activeCategory);

  const handleJoin = async (e:React.MouseEvent, communityId:string) => {
    e.stopPropagation();
    if (!user) { setPage("signup"); return; }
    if (myCommunityIds.has(communityId)) {
      // 退出
      await supabase.from("community_members").delete().eq("community_id", communityId).eq("user_id", user.id);
      setMyCommunityIds(prev => { const next = new Set(prev); next.delete(communityId); return next; });
      setCommunities(prev => prev.map(c => c.id === communityId ? {...c, member_count: Math.max((c.member_count||1)-1, 0)} : c));
    } else {
      // 参加 (限定コミュニティはバッジ必須。RLS が最終防衛線・ここは案内のみ)
      const target = communities.find(c => c.id === communityId);
      if (target && !canEnter(target.required_badges, myBadges)) {
        alert(`「${target.name}」は ${lockLabel(target.required_badges)} のコミュニティです。\nクラウドファンディングの特典コードをお持ちの方は /redeem からご登録ください。`);
        return;
      }
      const { error } = await supabase.from("community_members").insert({ community_id: communityId, user_id: user.id });
      if (error) return; // RLS拒否など。UIを進めない
      setMyCommunityIds(prev => new Set(prev).add(communityId));
      setCommunities(prev => prev.map(c => c.id === communityId ? {...c, member_count: (c.member_count||0)+1} : c));
    }
  };

  return (
    <div style={{ paddingTop: isPC ? 0 : 60, padding: isPC ? 0 : "60px 16px 80px", maxWidth: 800, margin:"0 auto" }}>
      <div style={{ background:`linear-gradient(135deg, ${C.dark}, ${C.darkBrown})`, padding: isPC ? "24px 28px" : "20px 16px", borderRadius: isPC ? 16 : 14, marginBottom:16, color:C.white }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:10 }}>
          <div>
            <div style={{ fontSize:22, fontWeight:900, marginBottom:4 }}><LineIcon name="bubble" size={20} /> コミュニティ</div>
            <div style={{ fontSize:12, color:"rgba(255,255,255,0.7)" }}>同じペット・趣味のなかまとつながろう</div>
          </div>
          <button onClick={()=>{ if(!user){setPage("signup"); return;} setShowCreate(true); }} style={{ padding:"10px 18px", background:C.orange, border:"none", borderRadius:10, color:C.white, fontSize:13, fontWeight:800, cursor:"pointer", fontFamily:"inherit" }}>+ 作成</button>
        </div>
      </div>
      <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:6, marginBottom:16 }}>
        {COMMUNITY_CATEGORIES.map(cat => (
          <button key={cat} onClick={()=>setActiveCategory(cat)} style={{ flexShrink:0, padding:"6px 14px", border:`1.5px solid ${activeCategory===cat?C.orange:C.border}`, borderRadius:20, background:activeCategory===cat?C.orangePale:C.white, color:activeCategory===cat?C.orange:C.warmGray, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>{cat}</button>
        ))}
      </div>
      {loading ? (
        <div style={{ padding:40, textAlign:"center", color:C.warmGray, fontSize:13 }}>読み込み中...</div>
      ) : filtered.length === 0 ? (
        <div style={{ padding:40, textAlign:"center", color:C.warmGray, fontSize:13 }}>
          <div style={{ fontSize:36, marginBottom:12 }}><LineIcon name="bubble" size={36} strokeWidth={1} /></div>
          <div>このカテゴリのコミュニティはまだありません</div>
          <div style={{ fontSize:11, marginTop:6 }}>最初のコミュニティを作成してみましょう！</div>
        </div>
      ) : (
        <div style={{ display:"grid", gridTemplateColumns: isPC ? "repeat(2, 1fr)" : "1fr", gap:12 }}>
          {filtered.map(c => {
            const isMember = myCommunityIds.has(c.id);
            return (
              <div key={c.id} onClick={()=>setPage(`community/${c.id}`)} style={{ background:C.white, borderRadius:14, padding:"14px", border:`1px solid ${C.border}`, cursor:"pointer", display:"flex", gap:12, alignItems:"flex-start" }}>
                <div style={{ width:48, height:48, borderRadius:12, background:C.orangePale, display:"flex", alignItems:"center", justifyContent:"center", fontSize:24, flexShrink:0 }}>{c.icon || <LineIcon name="paw" size={24} />}</div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                    <div style={{ fontSize:14, fontWeight:800, color:C.dark, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{c.name}</div>
                    {c.is_official && <span style={{ fontSize:9, padding:"1px 6px", borderRadius:4, background:C.orange, color:"#fff", fontWeight:800 }}>公式</span>}
                    {lockLabel(c.required_badges) && <span style={{ fontSize:9, padding:"1px 6px", borderRadius:4, background:"#F3E5F5", color:"#AB47BC", fontWeight:800, flexShrink:0 }}><LineIcon name="lock" size={9} /> {lockLabel(c.required_badges)}</span>}
                  </div>
                  <div style={{ fontSize:11, color:C.warmGray, marginBottom:6 }}>{c.category} · <LineIcon name="people" size={11} /> {c.member_count || 0}人</div>
                  {c.description && <div style={{ fontSize:12, color:"#555", marginBottom:8, lineHeight:1.5, overflow:"hidden", textOverflow:"ellipsis", display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>{c.description}</div>}
                  {c.latest && (
                    <div style={{ fontSize:11.5, color:QC.warmGray, marginBottom:8, lineHeight:1.6, padding:"6px 10px", background:QC.warmWhite, borderLeft:`2px solid ${QC.lightSand}`, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                      {boardAgo(c.latest.created_at)} · {c.latest.content}
                    </div>
                  )}
                  <button onClick={(e)=>handleJoin(e, c.id)} style={{ padding:"6px 14px", background: isMember ? C.white : (canEnter(c.required_badges, myBadges) ? C.orange : "#EEE6D9"), border: isMember ? `1.5px solid ${C.orange}` : "none", borderRadius:16, color: isMember ? C.orange : (canEnter(c.required_badges, myBadges) ? "#fff" : C.warmGray), fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"inherit" }}>
                    {isMember ? "参加中" : canEnter(c.required_badges, myBadges) ? "+ 参加する" : <><LineIcon name="lock" size={12} /> 特典限定</>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {showCreate && <CreateCommunityModal onClose={()=>setShowCreate(false)} onCreated={(id)=>{ setShowCreate(false); fetchCommunities(); setPage(`community/${id}`); }} />}
    </div>
  );
};

// ── コミュニティ詳細・掲示板ページ ─────────────────────────────────────
// 2026/12/01 掲示板をひらく (King「掲示板はもっと活発に動いてほしい」)
//   これまで: 参加しないと中が読めない / 新しい書き込みは読み直さないと出ない / 古い順に 100 件で切れて、新しい書き込みが見えなくなる
//   これから: 誰でも読める (創業メンバー限定の部屋だけは今までどおり参加者だけ) / 書き込みはその場で届く (Supabase Realtime) /
//            新しい 100 件を出す / 参加していなくても、書き込むとそのまま参加になる
//   読める範囲は RLS (20261201010000_board_open.sql) が決める。画面の判定は案内のためだけ。
type BoardMsg = {
  id: string; community_id: string; sender_id: string; content: string; created_at: string;
  is_system?: boolean | null; is_hidden?: boolean | null; has_warning?: boolean | null;
  sender_name?: string; sender_avatar?: string | null;
};
const BOARD_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const boardTime = (iso: string) => {
  const d = new Date(iso);
  const sameDay = new Date().toDateString() === d.toDateString();
  return sameDay
    ? d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const CommunityDetailPage = ({ isPC, setPage }: { isPC?: boolean; setPage:(p:string,d?:any)=>void }) => {
  const { communityId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [community, setCommunity] = useState<any>(null);
  const [isMember, setIsMember] = useState(false);
  const [myBadges, setMyBadges] = useState<Set<string>>(new Set());
  const [founderName, setFounderName] = useState<string | null>(null);
  const [messages, setMessages] = useState<BoardMsg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [warning, setWarning] = useState<{ types: string[]; original: string; masked: string } | null>(null);
  const [ngError, setNgError] = useState<string[] | null>(null);
  const [reportTarget, setReportTarget] = useState<any>(null);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const profCache = useRef<Record<string, { display_name: string | null; avatar_url: string | null }>>({});

  const locked = !!(community?.required_badges && community.required_badges.length);
  const readable = !!community && (!locked || isMember);
  const canWrite = !!user && !!community && (isMember || canEnter(community.required_badges, myBadges));

  const ensureProfiles = async (ids: string[]) => {
    const need = [...new Set(ids)].filter((id) => id && !profCache.current[id]);
    if (!need.length) return;
    const { data } = await supabase.from("profiles").select("id, display_name, avatar_url").in("id", need);
    for (const p of (data || []) as { id: string; display_name: string | null; avatar_url: string | null }[]) profCache.current[p.id] = p;
  };
  const decorate = (m: BoardMsg): BoardMsg => ({
    ...m,
    sender_name: profCache.current[m.sender_id]?.display_name || "住民",
    sender_avatar: profCache.current[m.sender_id]?.avatar_url || null,
  });

  const loadMessages = async (id: string) => {
    // 新しい 100 件を取って、古い順に並べ直す (以前は古い順の 100 件で、101 件目からが見えなかった)
    const { data } = await supabase.from("community_messages").select("*")
      .eq("community_id", id).order("created_at", { ascending: false }).limit(100);
    const rows = ((data || []) as BoardMsg[]).reverse();
    await ensureProfiles(rows.map((m) => m.sender_id));
    setMessages(rows.map(decorate));
  };

  const fetchCommunity = async () => {
    if (!communityId) return;
    setLoading(true);
    const { data: comm } = await supabase.from("communities").select("*").eq("id", communityId).maybeSingle();
    setCommunity(comm);
    // 2026/11/4: 住民がひらいた掲示板には、ひらいた人の名前を出す (運営の掲示板には出さない)
    setFounderName(null);
    if (comm?.creator_id) {
      const { data: founder } = await supabase.from("profiles").select("display_name, role").eq("id", comm.creator_id).maybeSingle();
      if (founder?.display_name && founder.role !== "admin") setFounderName(founder.display_name);
    }
    let member = false;
    if (user) {
      const { data: mem } = await supabase.from("community_members").select("id").eq("community_id", communityId).eq("user_id", user.id).maybeSingle();
      member = !!mem;
      const { data: badges } = await supabase.from("user_badges").select("badge_id").eq("user_id", user.id);
      setMyBadges(new Set((badges||[]).map((b:any)=>b.badge_id)));
    }
    setIsMember(member);
    const isLocked = !!(comm?.required_badges && comm.required_badges.length);
    if (comm && (!isLocked || member)) await loadMessages(communityId);
    else setMessages([]);
    setLoading(false);
  };

  useEffect(() => { fetchCommunity(); }, [communityId, user?.id]);

  // 新しい書き込みを、その場で受け取る (読める人だけ。RLS が届く範囲を決める)
  useEffect(() => {
    if (!communityId || !readable) return;
    const ch = supabase.channel(`board:${communityId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "community_messages", filter: `community_id=eq.${communityId}` },
        async (payload) => {
          const m = payload.new as BoardMsg;
          if (!m?.id || m.is_hidden) return;
          await ensureProfiles([m.sender_id]);
          setMessages((prev) => prev.some((x) => x.id === m.id) ? prev : [...prev, decorate(m)]);
        })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [communityId, readable]);

  // いちばん下 (新しい書き込み) を見せる。ページ全体は動かさず、一覧の中だけを送る
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleJoin = async () => {
    if (!user || !communityId) { navigate(`/login?returnTo=${encodeURIComponent(`/community/${communityId}`)}`); return; }
    // 限定コミュニティはバッジ必須 (RLS が最終防衛線・ここは案内のみ)
    if (community && !canEnter(community.required_badges, myBadges)) return;
    const { error } = await supabase.from("community_members").insert({ community_id: communityId, user_id: user.id });
    if (error && error.code !== "23505") return;
    setIsMember(true);
    if (locked) await loadMessages(communityId);
  };

  const handleLeave = async () => {
    if (!user || !communityId) return;
    if (!confirm("この広場から抜けますか。書き込みはそのまま残ります。")) return;
    await supabase.from("community_members").delete().eq("community_id", communityId).eq("user_id", user.id);
    setIsMember(false);
    if (locked) setMessages([]);
  };

  const handleReport = async (reason:string, detail:string) => {
    if (!user || !reportTarget) return;
    const { error } = await supabase.from("community_message_reports").insert({
      message_id: reportTarget.id, reporter_id: user.id, reason, detail,
    });
    if (error) {
      if (error.code === "23505") {
        alert("このメッセージは既に通報済みです");
      } else {
        alert("通報に失敗しました: " + error.message);
      }
    } else {
      alert("通報を受け付けました。運営が確認します。");
      setReportedIds(prev => new Set(prev).add(reportTarget.id));
    }
    setReportTarget(null);
  };

  // 書き込む。まだ参加していなければ、そのまま参加になる (入口の「参加する」を押さなくても話せるように)
  const post = async (content: string, hasWarning: boolean): Promise<boolean> => {
    if (!user || !communityId) return false;
    if (!isMember) {
      const { error: je } = await supabase.from("community_members").insert({ community_id: communityId, user_id: user.id });
      if (je && je.code !== "23505") { setSendError("書き込めませんでした。少し時間をおいて、もう一度お試しください。"); return false; }
      setIsMember(true);
    }
    const { data, error } = await supabase.from("community_messages")
      .insert({ community_id: communityId, sender_id: user.id, content, has_warning: hasWarning })
      .select("*").single();
    if (error || !data) { setSendError("書き込めませんでした。少し時間をおいて、もう一度お試しください。"); return false; }
    await ensureProfiles([user.id]);
    const m = decorate(data as BoardMsg);
    setMessages((prev) => prev.some((x) => x.id === m.id) ? prev : [...prev, m]);
    return true;
  };

  // 2026/7/27 二重送信バグ修正: sending は React state のため、setSending(true) が反映される前に
  //   2回目のイベント(日本語IMEの変換確定Enter→送信Enter 等)が入ると素通りしてしまう。
  //   同期的に立つ ref で確実にブロックする。
  const sendingRef = useRef(false);
  const handleSend = async () => {
    if (!input.trim() || !user || !communityId || sending) return;
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSendError(null);
    try {
      // NGワード検出（暴言・誹謗中傷など）
      const ng = detectNGWords(input);
      if (ng.found) { setNgError(ng.words); return; }

      const detection = detectContacts(input);
      if (detection.found) {
        if (warning && warning.original === input) {
          setSending(true);
          if (await post(warning.masked, true)) { setInput(""); setWarning(null); }
          setSending(false);
          return;
        }
        setWarning({ types: detection.types, original: input, masked: detection.masked });
        return;
      }
      setSending(true);
      if (await post(input, false)) { setInput(""); setWarning(null); }
      setSending(false);
    } finally { sendingRef.current = false; }
  };

  if (loading) return <div style={{ padding:"120px 20px", textAlign:"center", color:QC.warmGray, fontSize:13, fontFamily:QC_FONT_JP }}>読み込んでいます。</div>;
  if (!community) return <div style={{ padding:"120px 20px", textAlign:"center", color:QC.warmGray, fontSize:13, fontFamily:QC_FONT_JP }}>この広場は見つかりませんでした。</div>;

  const returnHere = `/login?returnTo=${encodeURIComponent(`/community/${community.id}`)}`;
  const quietBtn = (primary: boolean): React.CSSProperties => ({
    padding: "10px 26px", borderRadius: 999, cursor: "pointer", fontFamily: QC_FONT_JP, fontSize: 13, fontWeight: 500, letterSpacing: 0.4,
    background: primary ? QC.terracotta : "transparent", color: primary ? QC.warmWhite : QC.softBrown,
    border: `1px solid ${primary ? QC.terracotta : QC.softBrown}`, transition: `opacity 0.8s ${BOARD_EASE}`,
  });

  return (
    <div style={{ padding: isPC ? "24px 0 80px" : "72px 0 96px", maxWidth: 760, margin:"0 auto", fontFamily: QC_FONT_JP }}>
      {/* ヘッダー */}
      <div style={{ padding: isPC ? "8px 8px 20px" : "8px 16px 18px", display:"flex", alignItems:"flex-start", gap:14, borderBottom:`1px solid ${QC.lightSand}` }}>
        <button onClick={()=>navigate("/communities")} aria-label="広場の一覧へ" style={{ background:"transparent", border:`1px solid ${QC.lightSand}`, borderRadius:999, width:34, height:34, color:QC.warmGray, fontSize:14, cursor:"pointer", flexShrink:0 }}>←</button>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <h1 style={{ margin:0, fontSize:18, fontWeight:500, color:QC.charcoal, letterSpacing:"0.04em", lineHeight:1.5 }}>{community.name}</h1>
            {community.is_official && <span style={{ fontSize:10, padding:"1px 8px", borderRadius:999, border:`1px solid ${QC.sage}`, color:QC.mutedGreen }}>運営</span>}
            {lockLabel(community.required_badges) && <span style={{ fontSize:10, padding:"1px 8px", borderRadius:999, border:`1px solid ${QC.lightSand}`, color:QC.warmGray }}><LineIcon name="lock" size={9} /> {lockLabel(community.required_badges)}</span>}
          </div>
          <div style={{ fontSize:11.5, color:QC.warmGray, marginTop:4, letterSpacing:0.3 }}>{community.category} · {community.member_count || 0} 人が参加</div>
          {founderName && (
            <div style={{ fontSize:12, color:QC.warmGray, marginTop:6, lineHeight:1.7 }}>
              {community.creator_id === user?.id ? "あなたがひらいた広場です。" : (
                <><span onClick={()=>navigate(`/user/${community.creator_id}`)} style={{ color:QC.softBrown, cursor:"pointer", textDecoration:"underline", textUnderlineOffset:3 }}>{founderName}</span> さんがひらいた広場です。</>
              )}
            </div>
          )}
          {community.description && <p style={{ fontSize:12.5, color:QC.warmGray, lineHeight:1.9, margin:"8px 0 0" }}>{community.description}</p>}
        </div>
        {isMember && (
          <button onClick={handleLeave} style={{ padding:"5px 12px", background:"transparent", border:`1px solid ${QC.lightSand}`, borderRadius:999, color:QC.warmGray, fontSize:11, cursor:"pointer", fontFamily:QC_FONT_JP, flexShrink:0 }}>抜ける</button>
        )}
      </div>

      {!readable ? (
        <div style={{ padding:"64px 20px", textAlign:"center" }}>
          {canEnter(community.required_badges, myBadges) ? (
            <>
              <p style={{ fontSize:13, color:QC.warmGray, lineHeight:2, margin:"0 0 20px" }}>この広場は、参加した方だけが読めます。</p>
              <button onClick={handleJoin} style={quietBtn(true)}>参加する</button>
            </>
          ) : (
            <>
              <div style={{ marginBottom:12, color:QC.warmGray }}><LineIcon name="lock" size={28} strokeWidth={1} /></div>
              <p style={{ fontSize:14, fontWeight:500, color:QC.charcoal, margin:"0 0 10px" }}>{lockLabel(community.required_badges)}の広場です</p>
              <p style={{ fontSize:12, color:QC.warmGray, lineHeight:2, margin:"0 0 20px" }}>
                クラウドファンディングで Qocca の創業を支えてくださった方だけが入れる部屋です。<br/>
                特典コードをお持ちの方は、引き換え後にご参加いただけます。
              </p>
              <button onClick={()=>{ if (!user) { navigate(returnHere); return; } setPage("redeem"); navigate("/redeem"); }} style={quietBtn(false)}>特典コードを引き換える</button>
            </>
          )}
        </div>
      ) : (
        <>
          {/* 広場の決まり */}
          <p style={{ margin:0, padding:"12px 16px", fontSize:11.5, color:QC.warmGray, lineHeight:1.9, background:QC.cream, borderBottom:`1px solid ${QC.lightSand}` }}>
            うちの子のこと、気軽に話してください。Qocca の作品の紹介は大丈夫です。外のサイトへの誘いや、連絡先の交換はご遠慮ください。イベントのお知らせは「イベント」から。
          </p>

          {/* 書き込み */}
          <div ref={listRef} style={{ padding:"20px 16px", minHeight:280, maxHeight: isPC ? 520 : "58vh", overflowY:"auto", display:"flex", flexDirection:"column", gap:16, background:QC.warmWhite }}>
            {messages.length === 0 ? (
              <div style={{ textAlign:"center", color:QC.warmGray, fontSize:12.5, lineHeight:2, padding:"40px 0" }}>まだ誰も話していません。<br/>最初のひとことから、この広場がはじまります。</div>
            ) : messages.map(m => {
              const mine = m.sender_id === user?.id;
              return (
                <div key={m.id} style={{ display:"flex", justifyContent: mine ? "flex-end" : "flex-start", gap:10 }}>
                  {!mine && (
                    <div onClick={()=>setPage(`user/${m.sender_id}`)} style={{ width:32, height:32, borderRadius:"50%", background: m.sender_avatar ? `url(${m.sender_avatar}) center/cover` : QC.cream, border:`1px solid ${QC.lightSand}`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, color:QC.softBrown, flexShrink:0, cursor:"pointer" }}>{!m.sender_avatar && (m.sender_name||"?").charAt(0)}</div>
                  )}
                  <div style={{ maxWidth:"78%", minWidth:0 }}>
                    {!mine && (
                      <div style={{ fontSize:11, color:QC.warmGray, marginBottom:4, marginLeft:2, display:"flex", alignItems:"center", gap:8 }}>
                        <span onClick={()=>setPage(`user/${m.sender_id}`)} style={{ cursor:"pointer" }}>{m.sender_name}</span>
                        {m.is_system && <span style={{ fontSize:10, color:QC.mutedGreen }}>運営からの問いかけ</span>}
                      </div>
                    )}
                    <div style={{
                      padding:"10px 14px", borderRadius:14,
                      background: mine ? QC.cream : m.is_system ? "rgba(168, 181, 158, 0.14)" : QC.warmWhite,
                      color: QC.charcoal,
                      border: `1px solid ${mine ? QC.lightSand : m.is_system ? QC.sage : QC.lightSand}`,
                      borderBottomRightRadius: mine ? 4 : 14,
                      borderBottomLeftRadius: mine ? 14 : 4,
                    }}>
                      <div style={{ fontSize:13.5, lineHeight:1.8, whiteSpace:"pre-wrap", wordBreak:"break-word" }}>{m.content}</div>
                      <div style={{ fontSize:10, marginTop:4, color:QC.warmGray, opacity:0.8, textAlign:"right" }}>{boardTime(m.created_at)}</div>
                    </div>
                    {!mine && user && !m.is_system && (
                      <div style={{ marginTop:3, marginLeft:2 }}>
                        {reportedIds.has(m.id) ? (
                          <span style={{ fontSize:10, color:QC.warmGray }}>通報しました</span>
                        ) : (
                          <button onClick={()=>setReportTarget(m)} style={{ background:"none", border:"none", color:QC.warmGray, fontSize:10, cursor:"pointer", padding:"2px 0", fontFamily:QC_FONT_JP, textDecoration:"underline", textUnderlineOffset:3, opacity:0.7 }}>通報</button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* NGワード警告（送信ブロック） */}
          {ngError && (
            <div style={{ padding:"12px 16px", background:QC.cream, borderTop:`1px solid ${QC.terracotta}` }}>
              <div style={{ fontSize:12, fontWeight:500, color:QC.terracotta, marginBottom:6 }}>このままでは書き込めない言葉が含まれています。</div>
              <div style={{ fontSize:11.5, color:QC.warmGray, marginBottom:8, lineHeight:1.8 }}>暴言・誹謗中傷・差別的な言葉は、広場の決まりで書き込めません。言い方を変えてみてください。</div>
              <button onClick={()=>setNgError(null)} style={{ ...quietBtn(false), width:"100%", padding:"8px" }}>書き直す</button>
            </div>
          )}

          {/* 連絡先の警告 */}
          {warning && (
            <div style={{ padding:"12px 16px", background:QC.cream, borderTop:`1px solid ${QC.terracotta}` }}>
              <div style={{ fontSize:12, fontWeight:500, color:QC.terracotta, marginBottom:6 }}>連絡先や外のサイトへの誘いが含まれています ({warning.types.join(", ")})</div>
              <div style={{ fontSize:11.5, color:QC.warmGray, marginBottom:8, lineHeight:1.8 }}>広場での連絡先の交換はご遠慮ください。取引は Qocca の中で。</div>
              <div style={{ display:"flex", gap:8 }}>
                <button onClick={()=>setWarning(null)} style={{ ...quietBtn(false), flex:1, padding:"8px" }}>書き直す</button>
                <button onClick={handleSend} style={{ ...quietBtn(true), flex:1, padding:"8px" }}>伏せ字にして書き込む</button>
              </div>
            </div>
          )}

          {sendError && <p style={{ margin:0, padding:"8px 16px", fontSize:11.5, color:QC.terracotta, background:QC.warmWhite }}>{sendError}</p>}

          {/* 入力欄 */}
          {!user ? (
            <div style={{ padding:"18px 16px", borderTop:`1px solid ${QC.lightSand}`, background:QC.warmWhite, display:"flex", alignItems:"center", justifyContent:"space-between", gap:12, flexWrap:"wrap" }}>
              <span style={{ fontSize:12.5, color:QC.warmGray }}>書き込むには、ログインを。</span>
              <button onClick={()=>navigate(returnHere)} style={quietBtn(true)}>ログインする</button>
            </div>
          ) : canWrite ? (
            <div style={{ padding:"12px 16px", borderTop:`1px solid ${QC.lightSand}`, background:QC.warmWhite }}>
              <div style={{ display:"flex", gap:8 }}>
                <input
                  value={input}
                  onChange={e=>{setInput(e.target.value); if (warning) setWarning(null); if (ngError) setNgError(null); if (sendError) setSendError(null);}}
                  onKeyDown={e=>{ /* 日本語IMEの変換確定Enterで送信されないよう isComposing を見る */ if (e.key === "Enter" && !e.shiftKey && !sending && !e.nativeEvent.isComposing) { e.preventDefault(); handleSend(); } }}
                  placeholder={isMember ? "ひとこと書く" : "ひとこと書く (書き込むと、この広場に参加します)"}
                  disabled={sending}
                  style={{ flex:1, minWidth:0, padding:"10px 14px", borderRadius:999, border:`1px solid ${QC.lightSand}`, background:QC.warmWhite, color:QC.charcoal, fontSize:13.5, fontFamily:QC_FONT_JP, outline:"none", boxSizing:"border-box" }}/>
                <button onClick={handleSend} disabled={!input.trim() || sending} style={{ ...quietBtn(true), padding:"10px 18px", opacity: !input.trim() || sending ? 0.45 : 1, cursor: !input.trim() || sending ? "default" : "pointer" }}>{sending ? "送っています" : "送る"}</button>
              </div>
            </div>
          ) : null}
        </>
      )}
      {reportTarget && <ReportMessageModal target={reportTarget} onClose={()=>setReportTarget(null)} onReport={handleReport}/>}
    </div>
  );
};

// ── 通報モーダル ──────────────────────────────────────────────────────────
const ReportMessageModal = ({ target, onClose, onReport }: { target:any; onClose:()=>void; onReport:(reason:string, detail:string)=>void }) => {
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const REASONS = [
    { id: "harassment", label: "暴言・誹謗中傷" },
    { id: "spam", label: "スパム・宣伝" },
    { id: "external", label: "外部誘導・連絡先交換" },
    { id: "inappropriate", label: "不適切な内容" },
    { id: "fraud", label: "詐欺・なりすまし" },
    { id: "other", label: "その他" },
  ];
  const handleSubmit = () => {
    if (!reason) return;
    onReport(reason, detail);
  };
  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <div onClick={e=>e.stopPropagation()} style={{ background:C.white, borderRadius:20, padding:"24px 20px", width:"100%", maxWidth:440, maxHeight:"85vh", overflowY:"auto" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:16 }}>
          <div style={{ fontSize:17, fontWeight:900, color:C.dark }}><LineIcon name="warning" size={17} /> メッセージを通報</div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:C.warmGray }}>×</button>
        </div>
        <div style={{ background:C.lightGray, borderRadius:10, padding:"10px 12px", marginBottom:16, fontSize:12, color:"#555", lineHeight:1.5, maxHeight:120, overflowY:"auto" }}>
          {target.content}
        </div>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:8 }}>通報の理由 <span style={{ color:C.orange }}>*</span></div>
        <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:14 }}>
          {REASONS.map(r => (
            <button key={r.id} onClick={()=>setReason(r.id)} style={{ padding:"10px 12px", background: reason === r.id ? C.orangePale : C.white, border: reason === r.id ? `1.5px solid ${C.orange}` : `1.5px solid ${C.border}`, borderRadius:10, fontSize:13, fontWeight:700, color: reason === r.id ? C.orange : C.dark, cursor:"pointer", fontFamily:"inherit", textAlign:"left" }}>{r.label}</button>
          ))}
        </div>
        <div style={{ fontSize:12, color:C.warmGray, marginBottom:6 }}>詳細（任意）</div>
        <textarea value={detail} onChange={e=>setDetail(e.target.value)} maxLength={300} placeholder="状況を詳しく教えてください" style={{ width:"100%", minHeight:70, padding:"10px 12px", borderRadius:10, border:`1.5px solid ${C.border}`, fontSize:13, fontFamily:"inherit", boxSizing:"border-box", marginBottom:6, outline:"none", resize:"vertical" }}/>
        <div style={{ fontSize:11, color:C.warmGray, textAlign:"right", marginBottom:14 }}>{detail.length}/300</div>
        <div style={{ background:"#FFF8E1", borderRadius:8, padding:"10px 12px", marginBottom:14, fontSize:11, color:"#996200", lineHeight:1.5 }}>
          <LineIcon name="pin" size={11} /> 通報内容は運営が確認します。同じメッセージが3人以上から通報されると自動的に非表示になります。虚偽の通報は禁止です。
        </div>
        <button onClick={handleSubmit} disabled={!reason} style={{ width:"100%", padding:"14px", background: !reason ? "#ccc" : "#E57373", border:"none", borderRadius:12, color:"#fff", fontWeight:800, fontSize:15, cursor: !reason ? "not-allowed" : "pointer", fontFamily:"inherit" }}>
          通報する
        </button>
      </div>
    </div>
  );
};
