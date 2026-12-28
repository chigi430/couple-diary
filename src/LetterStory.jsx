import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import SignedImage from "./SignedImage";
import { IconX } from "./Icons";
import { STAMPS } from "./constants";
import { useBackClose } from "./backStack";
import { useScrollLock } from "./scrollLock";
import { diffDays, hasAny, parseDate, placesOf, prettyDate } from "./utils";

const localKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// 편지가 열리는 날이 100일 단위 / 주년이면 그동안의 기록 요약을 편지 앞에 붙인다.
function milestoneOf(anniversary, dayKey) {
  if (!anniversary) return null;
  const days = diffDays(dayKey, anniversary) + 1;
  if (days <= 1) return null;
  const a = parseDate(anniversary);
  const d = parseDate(dayKey);
  if (a.getMonth() === d.getMonth() && a.getDate() === d.getDate()) {
    return { days, label: `${d.getFullYear() - a.getFullYear()}주년` };
  }
  if (days % 100 === 0) return { days, label: `${days}일` };
  return null;
}

function computeStats(byDate, from, to) {
  const keys = Object.keys(byDate)
    .filter((k) => k >= from && k <= to && hasAny(byDate[k]))
    .sort();
  const photos = [];
  const placeNames = new Set();
  const stampCounts = {};
  keys.forEach((k) => {
    const e = byDate[k];
    (e.photos || []).forEach((p) => photos.push(p));
    placesOf(e).forEach((p) => placeNames.add(p.name || `${p.lat},${p.lng}`));
    (e.stamps || []).forEach((s) => (stampCounts[s] = (stampCounts[s] || 0) + 1));
  });
  const firstKey = keys[0] || null;
  const first = firstKey ? byDate[firstKey] : null;
  const topStamp = Object.entries(stampCounts).sort((a, b) => b[1] - a[1])[0] || null;
  // 사진 모자이크: 기간 전체에서 고르게 6장
  const picks = [];
  if (photos.length) {
    const n = Math.min(6, photos.length);
    for (let i = 0; i < n; i++) picks.push(photos[Math.floor((i * photos.length) / n)]);
  }
  return {
    days: keys.length,
    photoCount: photos.length,
    placeCount: placeNames.size,
    topStamp: topStamp ? { info: STAMPS.find((s) => s.k === topStamp[0]), n: topStamp[1] } : null,
    firstKey,
    firstPhoto: first?.photos?.[0] || null,
    firstNote: (first?.note || "").trim(),
    picks,
  };
}

const HEARTS = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i * 0.53) % 4,
  dur: 5 + ((i * 7) % 4),
  size: 14 + ((i * 5) % 16),
}));

export default function LetterStory({ letter, people, me, anniversary, byDate, onOpened, onClose }) {
  useScrollLock();
  useBackClose(onClose);
  const [idx, setIdx] = useState(0);
  const [opened, setOpened] = useState(false);
  const paperRef = useRef(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const checkMore = () => {
    const p = paperRef.current;
    if (p) setMoreBelow(p.scrollHeight - p.scrollTop - p.clientHeight > 8);
  };
  useEffect(() => {
    if (!opened) return;
    checkMore();
    window.addEventListener("resize", checkMore);
    return () => window.removeEventListener("resize", checkMore);
  }, [opened]);

  const author = people?.[letter.author_id] || {};
  const authorName = author.display_name || "상대";
  const isMine = letter.author_id === me;
  const dayKey = localKey(letter.unlock_at);
  const ms = useMemo(() => milestoneOf(anniversary, dayKey), [anniversary, dayKey]);
  const stats = useMemo(() => (ms ? computeStats(byDate || {}, anniversary, dayKey) : null), [ms, byDate, anniversary, dayKey]);
  const names = Object.values(people || {}).map((p) => p.display_name).filter(Boolean);

  const slides = [];
  if (ms && stats) {
    slides.push({
      bg: "linear-gradient(165deg,#F2A27E 0%,#D9679A 55%,#8E3F6B 100%)",
      hearts: true,
      content: (
        <>
          <div style={st.small}>{names.length === 2 ? `${names[0]} ♥ ${names[1]}` : "우리"}</div>
          <div style={st.title}>오늘은 우리가 함께한 지</div>
          <div style={st.huge}>
            {ms.label === `${ms.days}일` ? ms.days : ms.label.replace("주년", "")}
            <span style={st.unit}>{ms.label === `${ms.days}일` ? "일" : "주년"}</span>
          </div>
          <div style={st.sub}>{prettyDate(dayKey)}</div>
        </>
      ),
    });
    if (stats.firstKey) {
      slides.push({
        bg: "linear-gradient(165deg,#E0906C 0%,#B0553B 100%)",
        content: (
          <>
            <div style={st.small}>우리의 첫 기록</div>
            <div style={st.title}>{prettyDate(stats.firstKey)}</div>
            {stats.firstPhoto && <SignedImage path={stats.firstPhoto.storage_path} style={st.photo} loading="eager" />}
            {stats.firstNote && <div style={st.quote}>“{stats.firstNote.length > 80 ? stats.firstNote.slice(0, 80) + "…" : stats.firstNote}”</div>}
            <div style={st.sub}>여기서부터 시작됐어요</div>
          </>
        ),
      });
    }
    slides.push({
      bg: "linear-gradient(165deg,#B06AD9 0%,#5A3A8E 100%)",
      content: (
        <>
          <div style={st.small}>숫자로 보는 우리의 {ms.label}</div>
          <div style={st.grid}>
            <Stat n={stats.days} unit="일" label="함께 남긴 기록" />
            <Stat n={stats.photoCount} unit="장" label="함께 남긴 사진" />
            <Stat n={stats.placeCount} unit="곳" label="함께 간 곳" />
            {stats.topStamp?.info ? (
              <Stat n={stats.topStamp.info.emoji} unit="" label={`가장 많았던 ${stats.topStamp.info.label} · ${stats.topStamp.n}번`} />
            ) : (
              <Stat n="♥" unit="" label="매일매일 사랑" />
            )}
          </div>
        </>
      ),
    });
    if (stats.picks.length >= 2) {
      slides.push({
        bg: "linear-gradient(165deg,#4C7BD9 0%,#2E4680 100%)",
        content: (
          <>
            <div style={st.title}>{ms.label} 동안 남긴 순간들</div>
            <div style={st.mosaic}>
              {stats.picks.map((p, i) => (
                <SignedImage key={p.id || i} path={p.storage_path} style={{ ...st.mosaicImg, animationDelay: `${i * 120}ms` }} loading="eager" />
              ))}
            </div>
            <div style={st.sub}>앞으로도 계속 채워가요</div>
          </>
        ),
      });
    }
  }
  const letterIdx = slides.length;
  slides.push({ bg: "linear-gradient(165deg,#3A2430 0%,#1E1418 100%)", letter: true });

  const cur = slides[idx];
  const go = (d) => setIdx((i) => Math.max(0, Math.min(slides.length - 1, i + d)));
  const onTap = (e) => {
    if (cur.letter) return;
    const x = e.clientX / window.innerWidth;
    go(x < 0.3 ? -1 : 1);
  };
  const openEnvelope = () => {
    if (opened) return;
    setOpened(true);
    if (!isMine) onOpened?.(letter);
  };

  return createPortal(
    <div style={{ ...st.root, background: cur.bg }} onClick={onTap}>
      <style>{keyframes}</style>
      {cur.hearts &&
        HEARTS.map((h, i) => (
          <span key={i} style={{ ...st.heart, left: `${h.left}%`, fontSize: h.size, animationDelay: `${h.delay}s`, animationDuration: `${h.dur}s` }}>♥</span>
        ))}

      <div style={st.bars}>
        {slides.map((_, i) => (
          <div key={i} style={st.barTrack}>
            <div style={{ ...st.barFill, width: i <= idx ? "100%" : "0%" }} />
          </div>
        ))}
      </div>
      <button style={st.close} onClick={(e) => { e.stopPropagation(); onClose(); }} aria-label="닫기">
        <IconX size={16} />
      </button>

      {!cur.letter ? (
        <div key={idx} style={st.slide}>
          {cur.content}
          <div style={st.hint}>화면을 눌러 넘겨보세요</div>
        </div>
      ) : (
        <div key="letter" style={st.slide}>
          {!opened ? (
            <div style={st.envWrap} onClick={(e) => { e.stopPropagation(); openEnvelope(); }}>
              <div style={st.small}>{isMine ? "내가 보낸 편지" : `${authorName}님이 보낸 편지`}</div>
              <div style={st.envelope}>
                <div style={st.envFlap} />
                <div style={st.envSeal}>♥</div>
              </div>
              <div style={st.sub}>눌러서 열어보세요</div>
            </div>
          ) : (
            <div style={st.paperWrap} onClick={(e) => e.stopPropagation()}>
            <div ref={paperRef} style={st.paper} className="no-scrollbar" onScroll={checkMore}>
              {letter.title && <div style={st.paperTitle}>{letter.title}</div>}
              <div style={st.paperBody}>{letter.body}</div>
              <div style={st.paperFrom}>
                {prettyDate(dayKey)}
                <br />
                {authorName} 씀
              </div>
            </div>
            {moreBelow && (
              <div style={st.moreFade}>
                <span style={st.moreHint}>아래로 내려서 계속 읽기 ↓</span>
              </div>
            )}
            </div>
          )}
          {letterIdx > 0 && (
            <button style={st.prevBtn} onClick={(e) => { e.stopPropagation(); go(-1); }}>‹ 이전</button>
          )}
        </div>
      )}
    </div>,
    document.body
  );
}

function Stat({ n, unit, label }) {
  return (
    <div style={st.statBox}>
      <div style={st.statN}>
        {n}
        {unit && <span style={st.statUnit}>{unit}</span>}
      </div>
      <div style={st.statLabel}>{label}</div>
    </div>
  );
}

const keyframes = `
@keyframes lsRise { 0% { transform: translateY(0) scale(.8); opacity: 0 } 15% { opacity: .85 } 100% { transform: translateY(-110vh) scale(1.15); opacity: 0 } }
@keyframes lsIn { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
@keyframes lsPop { from { opacity: 0; transform: scale(.85) } to { opacity: 1; transform: none } }
@keyframes lsFloat { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-8px) } }
@keyframes lsPaper { from { opacity: 0; transform: translateY(60px) scale(.96) } to { opacity: 1; transform: none } }
`;

const st = {
  root: { position: "fixed", inset: 0, zIndex: 300, color: "#fff", overflow: "hidden", transition: "background .5s ease", userSelect: "none", WebkitTapHighlightColor: "transparent" },
  heart: { position: "absolute", bottom: -40, color: "rgba(255,255,255,0.55)", animationName: "lsRise", animationTimingFunction: "ease-in", animationIterationCount: "infinite", pointerEvents: "none" },
  bars: { position: "absolute", top: "max(12px, env(safe-area-inset-top))", left: 12, right: 12, display: "flex", gap: 4, zIndex: 3 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, background: "rgba(255,255,255,0.3)", overflow: "hidden" },
  barFill: { height: "100%", background: "#fff", transition: "width .3s ease" },
  close: { position: "absolute", top: "calc(max(12px, env(safe-area-inset-top)) + 12px)", right: 12, zIndex: 3, width: 34, height: 34, borderRadius: 17, border: "none", background: "rgba(0,0,0,0.25)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" },
  slide: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "70px 26px 40px", textAlign: "center", gap: 8, animation: "lsIn .5s cubic-bezier(.2,.8,.2,1)" },
  small: { fontSize: 13.5, fontWeight: 700, opacity: 0.85, letterSpacing: "0.02em" },
  title: { fontSize: 19, fontWeight: 800, letterSpacing: "-0.02em" },
  huge: { fontSize: 84, fontWeight: 900, lineHeight: 1, margin: "10px 0", animation: "lsPop .7s cubic-bezier(.2,1.4,.4,1) .15s both", textShadow: "0 6px 30px rgba(0,0,0,0.2)" },
  unit: { fontSize: 30, fontWeight: 800, marginLeft: 4 },
  sub: { fontSize: 13.5, opacity: 0.85, marginTop: 6 },
  quote: { fontSize: 14, lineHeight: 1.6, opacity: 0.95, maxWidth: 320, fontStyle: "italic" },
  photo: { width: "70vw", maxWidth: 280, aspectRatio: "1", objectFit: "cover", borderRadius: 18, margin: "10px 0", boxShadow: "0 12px 32px rgba(0,0,0,0.3)", animation: "lsPop .6s ease both" },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, width: "100%", maxWidth: 340, marginTop: 14 },
  statBox: { background: "rgba(255,255,255,0.14)", borderRadius: 18, padding: "18px 10px", animation: "lsPop .5s ease both" },
  statN: { fontSize: 34, fontWeight: 900, lineHeight: 1.1 },
  statUnit: { fontSize: 15, fontWeight: 700, marginLeft: 2 },
  statLabel: { fontSize: 12, opacity: 0.85, marginTop: 6, lineHeight: 1.4 },
  mosaic: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, width: "100%", maxWidth: 340, margin: "12px 0" },
  mosaicImg: { width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 10, animation: "lsPop .5s ease both" },
  hint: { position: "absolute", bottom: "max(22px, env(safe-area-inset-bottom))", fontSize: 11.5, opacity: 0.6 },
  envWrap: { display: "flex", flexDirection: "column", alignItems: "center", gap: 14, cursor: "pointer" },
  envelope: { position: "relative", width: 230, height: 150, borderRadius: 10, background: "linear-gradient(160deg,#FFF6EE,#F4DCCB)", boxShadow: "0 16px 40px rgba(0,0,0,0.35)", animation: "lsFloat 2.6s ease-in-out infinite", overflow: "hidden" },
  envFlap: { position: "absolute", left: 0, right: 0, top: 0, height: 0, borderLeft: "115px solid transparent", borderRight: "115px solid transparent", borderTop: "88px solid #EBC6AE" },
  envSeal: { position: "absolute", left: "50%", top: 66, transform: "translateX(-50%)", width: 40, height: 40, borderRadius: 20, background: "#D9679A", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, boxShadow: "0 3px 10px rgba(0,0,0,0.25)" },
  paperWrap: { position: "absolute", top: "calc(max(12px, env(safe-area-inset-top)) + 58px)", bottom: "calc(max(22px, env(safe-area-inset-bottom)) + 44px)", left: 14, right: 14, maxWidth: 420, margin: "0 auto", borderRadius: 16, overflow: "hidden", boxShadow: "0 18px 50px rgba(0,0,0,0.4)", animation: "lsPaper .7s cubic-bezier(.2,.8,.2,1)" },
  paper: { height: "100%", boxSizing: "border-box", overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain", background: "#FFFBF6", color: "#3A2A24", padding: "24px 20px 34px", textAlign: "left", userSelect: "text" },
  moreFade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 64, background: "linear-gradient(to bottom, rgba(255,251,246,0), #FFFBF6 70%)", display: "flex", alignItems: "flex-end", justifyContent: "center", paddingBottom: 10, pointerEvents: "none" },
  moreHint: { fontSize: 12, fontWeight: 700, color: "#B0553B", animation: "lsFloat 1.8s ease-in-out infinite" },
  paperTitle: { fontSize: 18, fontWeight: 800, marginBottom: 14, color: "#B0553B" },
  paperBody: { fontSize: 14.5, lineHeight: 1.8, whiteSpace: "pre-wrap", wordBreak: "keep-all" },
  paperFrom: { marginTop: 22, textAlign: "right", fontSize: 13, color: "#8A6A5E", lineHeight: 1.6 },
  prevBtn: { position: "absolute", bottom: "max(22px, env(safe-area-inset-bottom))", left: 18, border: "none", background: "rgba(255,255,255,0.15)", color: "#fff", borderRadius: 14, padding: "7px 13px", fontSize: 12.5, cursor: "pointer" },
};
