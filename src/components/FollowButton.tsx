// 2026/12/01 フォローを 1 タップに (King「住民同士のフォロー機能があるのにフォローしずらい」)
//   これまでフォローできるのは相手のプロフィールの中だけで、未ログインで押しても何も起きなかった。
//   住民の名前が出る所 (写真・ブログの作者・コメント・うちの子・フォロワー一覧) に同じボタンを置く。
//
//   variant="pill" … 小さな丸いボタン。「フォローする」/「フォロー中」
//   variant="text" … コメント欄などの小さな文字。フォロー済みの人には出さない (押した直後だけ「フォロー中」を出して取り消せる)
//   back           … 相手が自分をフォローしている時の言い方「フォローを返す」
//   自分自身には出さない。未ログインで押したら、ログインへの案内を出す (ログイン後はこのページに戻る)。
import { useState } from "react";
import type { MouseEvent } from "react";
import { useLocation } from "react-router-dom";
import { QC, QC_FONT_JP } from "../constants/theme";
import { useFollowing } from "../hooks/useFollowing";
import { LoginPromptToast } from "./LoginPromptToast";

export const FollowButton = ({ userId, variant = "pill", back = false, onChange }: {
  userId: string | null | undefined;
  variant?: "pill" | "text";
  back?: boolean;
  onChange?: (following: boolean) => void;
}) => {
  const { myId, ready, isFollowing, toggle } = useFollowing();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [askLogin, setAskLogin] = useState(false);

  if (!userId || userId === myId) return null;
  const following = isFollowing(userId);
  if (myId && !ready) return variant === "pill" ? <span aria-hidden style={{ display: "inline-block", width: 96, height: 30 }} /> : null;
  if (variant === "text" && following && !touched) return null;

  const onClick = async (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!myId) { setAskLogin(true); return; }
    if (busy) return;
    setBusy(true);
    setTouched(true);
    const ok = await toggle(userId);
    setBusy(false);
    if (ok) onChange?.(!following);
  };

  const label = following ? "フォロー中" : back ? "フォローを返す" : "フォローする";
  const toast = (
    <LoginPromptToast show={askLogin} onDone={() => setAskLogin(false)}
      message="フォローするには、ログインを。" returnTo={location.pathname + location.search} />
  );

  if (variant === "text") {
    return (
      <>
        <button type="button" onClick={onClick} disabled={busy} aria-pressed={following}
          style={{
            background: "none", border: "none", padding: "2px 0", cursor: "pointer", fontFamily: QC_FONT_JP,
            fontSize: 11, fontWeight: 400, letterSpacing: 0.3,
            color: following ? QC.warmGray : QC.softBrown,
            textDecoration: following ? "none" : "underline", textUnderlineOffset: 3,
            transition: "color 0.8s cubic-bezier(0.22, 1, 0.36, 1)",
          }}>
          {label}
        </button>
        {toast}
      </>
    );
  }

  return (
    <>
      <button type="button" onClick={onClick} disabled={busy} aria-pressed={following}
        style={{
          flexShrink: 0, padding: "6px 14px", minHeight: 30, borderRadius: 999, cursor: "pointer",
          fontFamily: QC_FONT_JP, fontSize: 12, fontWeight: 500, letterSpacing: 0.4, whiteSpace: "nowrap",
          background: following ? "transparent" : QC.warmWhite,
          border: `1px solid ${following ? QC.lightSand : QC.terracotta}`,
          color: following ? QC.warmGray : QC.terracotta,
          opacity: busy ? 0.6 : 1,
          transition: "background 0.8s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.8s cubic-bezier(0.22, 1, 0.36, 1), color 0.8s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.8s ease-out",
        }}>
        {label}
      </button>
      {toast}
    </>
  );
};
