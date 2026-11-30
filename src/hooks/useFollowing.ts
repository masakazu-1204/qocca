// 2026/12/01 フォローを 1 タップに (King「フォローしにくいのは改善が必須」)
//   ログイン中の人が誰をフォローしているかを、画面全体で 1 つだけ持つ。
//   フォローボタンがいくつ並んでも、follows への問い合わせは 1 回で済む。
//   どこかで押したら、同じ人のボタンは全部いっしょに切り替わる。
import { useEffect, useState, useCallback } from "react";
import { supabase } from "../supabaseClient";
import { useAuth } from "../contexts/AuthContext";

type Store = { userId: string | null; ids: Set<string>; loaded: boolean; loading: Promise<void> | null };
const store: Store = { userId: null, ids: new Set(), loaded: false, loading: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

function load(userId: string) {
  if (store.userId === userId && (store.loaded || store.loading)) return store.loading ?? Promise.resolve();
  store.userId = userId;
  store.ids = new Set();
  store.loaded = false;
  store.loading = (async () => {
    const { data } = await supabase.from("follows").select("following_id").eq("follower_id", userId);
    if (store.userId !== userId) return; // 途中でログインし直した
    store.ids = new Set((data || []).map((r: { following_id: string }) => r.following_id));
    store.loaded = true;
    store.loading = null;
    emit();
  })();
  return store.loading;
}

export function useFollowing() {
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const [, setTick] = useState(0);

  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);

  useEffect(() => {
    if (myId) load(myId);
    else if (store.userId) { store.userId = null; store.ids = new Set(); store.loaded = false; store.loading = null; emit(); }
  }, [myId]);

  const ready = !!myId && store.userId === myId && store.loaded;
  const isFollowing = useCallback((id: string) => store.userId === myId && store.ids.has(id), [myId]);

  // 押したらすぐ切り替える。失敗したら元に戻して false を返す
  const toggle = useCallback(async (targetId: string): Promise<boolean> => {
    if (!myId || targetId === myId) return false;
    const was = store.ids.has(targetId);
    if (was) store.ids.delete(targetId); else store.ids.add(targetId);
    emit();
    const { error } = was
      ? await supabase.from("follows").delete().eq("follower_id", myId).eq("following_id", targetId)
      : await supabase.from("follows").insert({ follower_id: myId, following_id: targetId });
    // 23505 = もう入っている (別の画面で押した)。フォロー中のままでよい
    if (error && !(error as { code?: string }).code?.startsWith("23505")) {
      if (was) store.ids.add(targetId); else store.ids.delete(targetId);
      emit();
      return false;
    }
    return true;
  }, [myId]);

  return { myId, ready, isFollowing, toggle, followingIds: store.userId === myId ? store.ids : new Set<string>() };
}
