import React, { useState } from "react";
import { S } from "./styles";
import { IconX } from "./Icons";
import MoreMenu from "./MoreMenu";
import ConfirmSheet from "./ConfirmSheet";
import { useSheetDrag } from "./useSheetDrag";
import { useScrollLock } from "./scrollLock";
import { toast } from "./toast";

const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const prettyWhen = (iso) =>
  new Date(iso).toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });

function defaultUnlock() {
  const d = new Date();
  d.setHours(20, 30, 0, 0);
  if (d <= new Date()) d.setTime(Date.now() + 5 * 60000);
  return toLocalInput(d);
}

export default function LetterSheet({ letters, me, people, saveLetter, deleteLetter, onRead, onClose }) {
  const { handleProps, handleStyle, sheetStyle, overlayStyle, sheetRef, overlayRef } = useSheetDrag(onClose);
  useScrollLock();
  const [editing, setEditing] = useState(null); // null | {id?, title, body, unlock}
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(null);
  const now = Date.now();
  const partner = Object.values(people || {}).find((p) => p.id !== me);
  const partnerName = partner?.display_name || "상대";

  const submit = async () => {
    setErr("");
    if (!editing.body.trim()) return setErr("편지 내용을 적어주세요.");
    const when = new Date(editing.unlock);
    if (isNaN(when)) return setErr("열리는 시각을 확인해주세요.");
    setBusy(true);
    const { error } = await saveLetter({ id: editing.id, title: editing.title.trim(), body: editing.body, unlockAt: when.toISOString() });
    setBusy(false);
    if (error) {
      console.error("편지 저장 실패:", error);
      return setErr("저장하지 못했어요. 잠시 후 다시 시도해주세요.");
    }
    toast(when.getTime() > Date.now() ? `${prettyWhen(when.toISOString())}에 ${partnerName}님에게 열려요 💌` : "편지를 보냈어요 💌");
    setEditing(null);
  };

  const status = (l) => {
    const locked = new Date(l.unlock_at).getTime() > now;
    if (l.author_id !== me) return l.opened_at ? "읽음" : "새 편지";
    if (locked) return `${prettyWhen(l.unlock_at)}에 열려요`;
    return l.opened_at ? `${partnerName}님이 읽었어요` : "열렸어요 · 아직 안 읽었어요";
  };

  const headItems = editing
    ? [{ label: busy ? "저장 중…" : "저장", onClick: submit }, { label: "취소", onClick: () => setEditing(null) }]
    : [{ label: "새 편지 쓰기", onClick: () => setEditing({ title: "", body: "", unlock: defaultUnlock() }) }];

  return (
    <>
    <div ref={overlayRef} style={{ ...S.overlay, ...overlayStyle }} onClick={onClose}>
      <div ref={sheetRef} style={{ ...S.sheetCompact, ...sheetStyle }} onClick={(ev) => ev.stopPropagation()}>
        <div style={{ ...S.sheetHandleZone, ...handleStyle }} {...handleProps}>
          <div style={S.sheetHandle} />
        </div>
        <div style={{ ...S.sheetHead, ...handleStyle }} {...handleProps}>
          <div style={S.sheetDate}>{editing ? (editing.id ? "편지 고치기" : `${partnerName}님에게 편지`) : "편지함"}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <MoreMenu items={headItems} />
            <button style={S.closeBtn} onClick={onClose}><IconX size={14} /></button>
          </div>
        </div>

        {err && <div style={S.authError}>{err}</div>}

        {editing ? (
          <div style={{ opacity: busy ? 0.7 : 1 }}>
            <div style={S.authField}>
              <label style={S.authLabel}>제목 (선택)</label>
              <input style={S.input} value={editing.title} maxLength={60} onChange={(e) => setEditing({ ...editing, title: e.target.value })} disabled={busy} />
            </div>
            <div style={S.authField}>
              <label style={S.authLabel}>내용</label>
              <textarea
                style={{ ...S.textarea, minHeight: 260 }}
                value={editing.body}
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                placeholder="하고 싶은 말을 적어주세요"
                disabled={busy}
              />
            </div>
            <div style={S.authField}>
              <label style={S.authLabel}>열리는 시각</label>
              <input
                style={S.input}
                type="datetime-local"
                value={editing.unlock}
                onChange={(e) => setEditing({ ...editing, unlock: e.target.value })}
                disabled={busy}
              />
            </div>
            <div style={st.note}>
              이 시각 전에는 {partnerName}님 화면에 편지가 전혀 보이지 않아요. 시각이 되면 알림이 가고, 앱을 열면 바로 편지가 펼쳐져요.
              저장은 오른쪽 위 ••• 에서 할 수 있어요.
            </div>
          </div>
        ) : letters.length === 0 ? (
          <div style={st.empty}>
            아직 편지가 없어요.<br />오른쪽 위 ••• 에서 새 편지를 써보세요.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {letters.map((l) => {
              const mine = l.author_id === me;
              const locked = new Date(l.unlock_at).getTime() > now;
              const items = mine
                ? [
                    { label: "미리보기", onClick: () => onRead(l) },
                    { label: "고치기", onClick: () => setEditing({ id: l.id, title: l.title, body: l.body, unlock: toLocalInput(new Date(l.unlock_at)) }) },
                    { label: "삭제", danger: true, onClick: () => setConfirmDel(l) },
                  ]
                : [{ label: "읽기", onClick: () => onRead(l) }];
              return (
                <div key={l.id} style={st.row} onClick={() => onRead(l)}>
                  <div style={st.rowIcon}>{locked ? "🔒" : "💌"}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={st.rowTitle}>{l.title || (mine ? `${partnerName}님에게` : `${people?.[l.author_id]?.display_name || "상대"}님의 편지`)}</div>
                    <div style={st.rowSub}>{mine ? "보낸 편지" : "받은 편지"} · {status(l)}</div>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <MoreMenu items={items} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>

      {confirmDel && (
        <ConfirmSheet
          title="편지를 삭제할까요?"
          confirmLabel="삭제"
          danger
          onConfirm={async () => {
            const l = confirmDel;
            setConfirmDel(null);
            const { error } = await deleteLetter(l.id);
            if (error) toast("삭제하지 못했어요");
          }}
          onClose={() => setConfirmDel(null)}
        >
          삭제하면 되돌릴 수 없어요.
        </ConfirmSheet>
      )}
    </>
  );
}

const st = {
  note: { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.6, marginTop: 4 },
  empty: { textAlign: "center", color: "var(--text-muted)", fontSize: 13, lineHeight: 1.7, padding: "28px 0" },
  row: { display: "flex", alignItems: "center", gap: 11, padding: "11px 12px", borderRadius: 14, background: "var(--soft)", border: "1px solid var(--border)", cursor: "pointer" },
  rowIcon: { fontSize: 22 },
  rowTitle: { fontSize: 14, fontWeight: 700, color: "var(--text-strong)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  rowSub: { fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 },
};
