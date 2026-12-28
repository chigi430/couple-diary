import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

// 시간 잠금 편지. 상대가 쓴 편지는 unlock_at 이 지나야 서버(RLS)에서 내려온다.
// 그래서 공개 시각을 미리 알 수 없으니, 앱이 보이는 동안 1분마다 + 포그라운드 복귀 때 다시 가져온다.
export function useLetters(coupleId, userId) {
  const [letters, setLetters] = useState([]);

  const fetchAll = useCallback(async () => {
    if (!coupleId) return;
    const { data, error } = await supabase
      .from("letters")
      .select("*")
      .eq("couple_id", coupleId)
      .order("unlock_at", { ascending: false });
    if (!error && data) setLetters(data);
  }, [coupleId]);

  useEffect(() => {
    if (!coupleId) return;
    fetchAll();
    const t = setInterval(() => document.visibilityState === "visible" && fetchAll(), 60000);
    const onVisible = () => document.visibilityState === "visible" && fetchAll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [coupleId, fetchAll]);

  const saveLetter = async ({ id, title, body, unlockAt }) => {
    const row = { title: title || "", body, unlock_at: unlockAt };
    const q = id
      ? supabase.from("letters").update(row).eq("id", id)
      : supabase.from("letters").insert({ ...row, couple_id: coupleId, author_id: userId });
    const { error } = await q;
    if (!error) await fetchAll();
    return { error };
  };

  const deleteLetter = async (id) => {
    const { error } = await supabase.from("letters").delete().eq("id", id);
    if (!error) await fetchAll();
    return { error };
  };

  const markOpened = async (letter) => {
    if (!letter || letter.author_id === userId || letter.opened_at) return;
    setLetters((ls) => ls.map((l) => (l.id === letter.id ? { ...l, opened_at: new Date().toISOString() } : l)));
    const { error } = await supabase.rpc("mark_letter_opened", { p_id: letter.id });
    if (error) console.error("편지 읽음 표시 실패:", error);
  };

  return { letters, saveLetter, deleteLetter, markOpened, refresh: fetchAll };
}
