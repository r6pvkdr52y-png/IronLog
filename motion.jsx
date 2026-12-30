// Reusable motion and touch system for IronLog. No extra dependencies.
import { useEffect, useLayoutEffect, useRef, useState, useCallback } from "react";
import { X } from "lucide-react";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// A damped spring sampled into a CSS linear() easing, with a fallback for older iOS.
function springEasing(damping, frequency = 11) {
  const wd = frequency * Math.sqrt(1 - damping * damping);
  const points = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const v = 1 - Math.exp(-damping * frequency * t) *
      (Math.cos(wd * t) + ((damping * frequency) / wd) * Math.sin(wd * t));
    points.push(i === 40 ? 1 : +v.toFixed(4));
  }
  const css = `linear(${points.join(",")})`;
  return window.CSS?.supports?.("animation-timing-function", css) ? css : "cubic-bezier(0.32,0.72,0,1)";
}

const SPRING = springEasing(0.82);
const SPRING_BOUNCY = springEasing(0.55);
const EXIT_MS = 220;

// ---------- Bottom sheet ----------
export function Sheet({ children, onClose, title }) {
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);
  const drag = useRef(null);
  const timer = useRef(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => () => clearTimeout(timer.current), []);

  const close = useCallback(() => {
    if (timer.current) return;
    setClosing(true);
    timer.current = setTimeout(onClose, reducedMotion() ? 0 : EXIT_MS);
  }, [onClose]);

  const setOffset = (y, animate) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.style.transition = animate ? `translate 0.4s ${SPRING}` : "none";
    sheet.style.translate = `0 ${y}px`;
    backdropRef.current.style.opacity = String(Math.max(0, 1 - y / sheet.offsetHeight));
  };

  const onTouchStart = (e) => {
    const y = e.touches[0].clientY;
    if (y - sheetRef.current.getBoundingClientRect().top > 70) return; // drag from the header only
    drag.current = { startY: y, lastY: y, lastT: e.timeStamp, velocity: 0 };
  };
  const onTouchMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const y = e.touches[0].clientY;
    d.velocity = (y - d.lastY) / Math.max(1, e.timeStamp - d.lastT);
    d.lastY = y;
    d.lastT = e.timeStamp;
    const dy = y - d.startY;
    setOffset(dy > 0 ? dy : -Math.sqrt(-dy), false); // rubber band upwards
  };
  const onTouchEnd = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const dy = d.lastY - d.startY;
    if (dy > 120 || (dy > 30 && d.velocity > 0.5)) {
      setOffset(sheetRef.current.offsetHeight, true);
      close();
    } else {
      setOffset(0, true);
    }
  };

  return (
    <div className={`sheet-root ${closing ? "sheet-closing" : ""}`}>
      <div className="sheet-backdrop" ref={backdropRef} onClick={close} />
      <div
        ref={sheetRef}
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div className="sheet-grab">
          <div className="modal-drag-handle-wrap"><div className="modal-drag-handle" /></div>
          <div className="modal-header">
            <div className="modal-title">{title}</div>
            <button className="icon-btn-ghost" onClick={close} aria-label="Close"><X size={20} /></button>
          </div>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// ---------- Floating navigation ----------
export function FloatingNav({ items, value, onChange }) {
  const index = items.findIndex((i) => i.id === value);
  return (
    <nav className="tab-bar">
      <span className="tab-indicator" style={{ width: `calc((100% - 12px) / ${items.length})`, transform: `translateX(${index * 100}%)` }} />
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          className={`tab-btn ${id === value ? "tab-btn-active" : ""}`}
          aria-current={id === value ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <Icon size={20} strokeWidth={id === value ? 2.5 : 2} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

// ---------- Screen transition ----------
// Slides in from the side you're moving towards.
export function Transition({ id, order, children }) {
  const previous = useRef(order);
  const direction = useRef("fade");
  if (previous.current !== order) {
    direction.current = order > previous.current ? "forward" : "back";
    previous.current = order;
  }
  return <div key={id} className={`transition transition-${direction.current}`}>{children}</div>;
}

// ---------- Animated counter ----------
export function CountUp({ value, format = (n) => String(Math.round(n)) }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (reducedMotion() || !Number.isFinite(value)) { setShown(value); return; }
    let frame, start;
    const begin = from.current;
    const step = (t) => {
      start ??= t;
      const p = Math.min(1, (t - start) / 550);
      const v = p === 1 ? value : begin + (value - begin) * (1 - Math.pow(1 - p, 3));
      from.current = v;
      setShown(v);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}

// ---------- Keyboard handling ----------
// Hides the floating nav while typing, lifts sheets above the iOS keyboard
// and keeps the focused field in view.
export function useKeyboard() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const isField = (el) => el?.matches?.("input:not([type=file]), textarea");
    const vv = window.visualViewport;
    const onResize = () => {
      const inset = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      root.style.setProperty("--keyboard", `${Math.round(inset)}px`);
      const el = document.activeElement;
      if (inset > 100 && isField(el)) el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    };
    const onFocusIn = (e) => { if (isField(e.target)) root.classList.add("typing"); };
    const onFocusOut = (e) => { if (!isField(e.relatedTarget)) root.classList.remove("typing"); };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    vv?.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      vv?.removeEventListener("resize", onResize);
    };
  }, []);
}

// ---------- Dialogs and contextual menus ----------
// ask() shows an action sheet and resolves with the chosen value (null if cancelled).
let showDialog = null;

export function ask({ title, message, actions, cancel = "Cancel" }) {
  return new Promise((resolve) => {
    if (showDialog) showDialog({ title, message, actions, cancel, resolve });
    else resolve(null);
  });
}
export const confirmAction = (title, message, label, danger = false) =>
  ask({ title, message, actions: [{ label, value: true, danger }] });
export const notify = (title, message) => ask({ title, message, actions: [], cancel: "OK" });

export function DialogHost() {
  const [dialog, setDialog] = useState(null);
  useEffect(() => {
    showDialog = setDialog;
    return () => { if (showDialog === setDialog) showDialog = null; };
  }, []);
  if (!dialog) return null;
  const done = (value) => { setDialog(null); dialog.resolve(value); };
  return (
    <div className="dialog-root">
      <div className="sheet-backdrop" onClick={() => done(null)} />
      <div className="dialog-card" role="alertdialog" aria-modal="true" aria-label={dialog.title}>
        <div className="dialog-group">
          <div className="dialog-head">
            <div className="dialog-title">{dialog.title}</div>
            {dialog.message && <div className="dialog-message">{dialog.message}</div>}
          </div>
          {dialog.actions.map((a) => (
            <button key={a.label} className={`dialog-btn ${a.danger ? "dialog-danger" : ""}`} onClick={() => done(a.value)}>
              {a.label}
            </button>
          ))}
        </div>
        <button className="dialog-btn dialog-cancel" onClick={() => done(null)}>{dialog.cancel}</button>
      </div>
    </div>
  );
}

// ---------- Long press ----------
// Returns handlers to spread onto an element. The tap that ends a long press is swallowed.
export function useLongPress() {
  const state = useRef({ timer: null, fired: false, x: 0, y: 0 });
  const stop = () => clearTimeout(state.current.timer);
  useEffect(() => stop, []);
  return (onLongPress) => ({
    onPointerDown: (e) => {
      stop();
      const s = state.current;
      s.fired = false; s.x = e.clientX; s.y = e.clientY;
      s.timer = setTimeout(() => { s.fired = true; onLongPress(); }, 450);
    },
    onPointerMove: (e) => {
      const s = state.current;
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (e) => { e.preventDefault(); stop(); if (!state.current.fired) onLongPress(); },
    onClickCapture: (e) => {
      if (state.current.fired) { e.stopPropagation(); e.preventDefault(); state.current.fired = false; }
    },
  });
}

// ---------- Swipe to reveal an action ----------
export function SwipeRow({ children, onAction, label = "Delete", disabled = false }) {
  const WIDTH = 84;
  const [x, setX] = useState(0);
  const drag = useRef(null);
  const swiped = useRef(false);
  const onPointerDown = (e) => {
    swiped.current = false;
    if (!disabled) drag.current = { x: e.clientX, y: e.clientY, start: x, live: false };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.live) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
      d.live = true;
      swiped.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setX(Math.min(0, Math.max(-WIDTH - 20, d.start + dx)));
  };
  const onPointerEnd = () => {
    if (drag.current?.live) setX((v) => (v < -WIDTH / 2 ? -WIDTH : 0));
    drag.current = null;
  };
  return (
    <div className="swipe-row">
      {x < 0 && (
        <button className="swipe-action" style={{ width: WIDTH }} onClick={() => { setX(0); onAction(); }}>{label}</button>
      )}
      <div
        className="swipe-content"
        style={{ translate: `${x}px 0`, transition: drag.current?.live ? "none" : `translate 0.4s ${SPRING}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false; } }}
      >
        {children}
      </div>
    </div>
  );
}

// ---------- Expandable section ----------
export function Expand({ open, children }) {
  return (
    <div className={`expand ${open ? "expand-open" : ""}`} aria-hidden={!open}>
      <div>{children}</div>
    </div>
  );
}

export const MOTION_CSS = `
.app-shell { height: 100vh; height: 100dvh; }
/* Home Screen app: iOS reports dvh one status bar short, leaving a dead strip. vh fills the screen. */
@media (display-mode: standalone), (display-mode: fullscreen) {
  html, body, .app-shell { height: 100vh; }
}
.app-content { overscroll-behavior: contain; scroll-padding-block: 80px; padding-bottom: calc(110px + env(safe-area-inset-bottom)); }

/* Touch feedback */
.app-shell button, .template-card-main, .exercise-row, .graph-card, .record-card { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
.app-shell button { -webkit-user-select: none; user-select: none; }
.app-shell button:not(:disabled), .template-card, .exercise-row, .graph-card, .record-card { transition: scale 0.35s ${SPRING_BOUNCY}, filter 0.2s; }
.app-shell button:not(:disabled):active { scale: 0.95; filter: brightness(1.15); transition-duration: 0.06s; }
.template-card:has(.template-card-main:active), .exercise-row:active, .graph-card:active, .record-card:active { scale: 0.98; filter: brightness(1.15); transition-duration: 0.06s; }

/* 16px stops iOS zooming in when a field is focused */
.app-shell input, .app-shell textarea { font-size: max(16px, 1em); }
.app-shell .inline-edit-input, .app-shell textarea.text-input { font-size: 16px !important; }
.app-shell .focus-input { font-size: 36px; }

/* Floating navigation */
.tab-bar { left: 12px; right: 12px; bottom: max(10px, calc(env(safe-area-inset-bottom) - 8px)); max-width: 536px; margin: 0 auto; padding: 6px; border: 1px solid var(--border); border-radius: 26px; background: rgba(30,30,30,0.82); -webkit-backdrop-filter: blur(20px) saturate(160%); backdrop-filter: blur(20px) saturate(160%); box-shadow: 0 10px 30px rgba(0,0,0,0.45); z-index: 50; transition: translate 0.45s ${SPRING}, opacity 0.2s; }
.tab-indicator { position: absolute; top: 6px; bottom: 6px; left: 6px; border-radius: 20px; background: var(--accent-dim); transition: transform 0.45s ${SPRING}; }
.tab-btn { position: relative; min-height: 48px; }
.typing .tab-bar { translate: 0 150%; opacity: 0; pointer-events: none; }

/* Screen transitions */
.transition-fade { animation: fade-in 0.25s ease backwards; }
.transition-forward { animation: from-right 0.45s ${SPRING} backwards; }
.transition-back { animation: from-left 0.45s ${SPRING} backwards; }
.workout-screen { position: absolute; inset: 0; animation: from-below 0.45s ${SPRING} backwards; }
.app-shell { overflow-x: hidden; }

/* Sheets */
.sheet-root { position: fixed; inset: 0; z-index: 100; display: flex; align-items: flex-end; }
.sheet-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,0.6); animation: fade-in 0.25s ease backwards; }
.modal-sheet { position: relative; max-width: 640px; margin: 0 auto; max-height: calc(100dvh - env(safe-area-inset-top) - 12px); overscroll-behavior: contain; padding-bottom: calc(32px + env(safe-area-inset-bottom) + var(--keyboard, 0px)); animation: from-bottom 0.5s ${SPRING} backwards; }
.sheet-grab { position: sticky; top: -8px; z-index: 2; background: var(--bg-elevated); touch-action: none; }
.sheet-closing { pointer-events: none; }
.sheet-closing .modal-sheet { animation: to-bottom ${EXIT_MS}ms ease-in forwards; }
.sheet-closing .sheet-backdrop { animation: fade-out ${EXIT_MS}ms ease forwards; }

/* Small moments */
.set-check-done { animation: pop 0.45s ${SPRING_BOUNCY}; }
.timer-pill-mini { animation: pop 0.45s ${SPRING_BOUNCY}; }
.timer-overlay { animation: from-below 0.4s ${SPRING} backwards; }
.return-to-workout-banner, .exercise-block, .inline-edit-panel, .pr-banner { animation: rise 0.45s ${SPRING} backwards; }
.template-card, .record-card, .graph-card { animation: rise 0.45s ${SPRING} backwards; }
.template-card:nth-child(2), .record-card:nth-child(2) { animation-delay: 40ms; }
.template-card:nth-child(3), .record-card:nth-child(3) { animation-delay: 80ms; }
.template-card:nth-child(n+4), .record-card:nth-child(n+4) { animation-delay: 120ms; }

/* Dialogs */
.dialog-root { position: fixed; inset: 0; z-index: 200; display: flex; align-items: flex-end; justify-content: center; padding: 0 10px calc(10px + env(safe-area-inset-bottom)); }
.dialog-card { position: relative; width: 100%; max-width: 420px; display: flex; flex-direction: column; gap: 8px; animation: from-bottom 0.45s ${SPRING} backwards; }
.dialog-group, .dialog-cancel { background: #262626; border-radius: 18px; overflow: hidden; }
.dialog-head { padding: 16px; text-align: center; }
.dialog-title { font-weight: 700; font-size: 15px; }
.dialog-message { color: var(--text-dim); font-size: 13px; line-height: 1.45; margin-top: 6px; white-space: pre-line; }
.app-shell .dialog-btn { width: 100%; min-height: 54px; background: none; border: none; color: var(--accent); font-size: 17px; font-weight: 600; cursor: pointer; }
.app-shell .dialog-group .dialog-btn { border-top: 1px solid #3A3A3A; }
.app-shell .dialog-btn.dialog-danger { color: #FF6B6B; }
.app-shell .dialog-btn.dialog-cancel { background: #262626; color: var(--text); }
/* Pop-ups take a tint of the theme colour */
@supports (background: color-mix(in srgb, red 10%, black)) {
  .dialog-group, .dialog-cancel, .app-shell .dialog-btn.dialog-cancel { background: color-mix(in srgb, var(--accent) 12%, #222222); }
  .dialog-group, .dialog-cancel { border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
  .app-shell .dialog-btn.dialog-cancel { border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
  .app-shell .dialog-group .dialog-btn { border-top-color: color-mix(in srgb, var(--accent) 25%, transparent); }
  .sheet-root .modal-sheet, .sheet-root .sheet-grab { background: color-mix(in srgb, var(--accent) 7%, var(--bg-elevated)); }
  .sheet-root .modal-sheet { border-top: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
}

/* Long press, swipe and expand */
.template-card, .exercise-row { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
.swipe-row { position: relative; overflow: hidden; flex-shrink: 0; }
.swipe-content { position: relative; touch-action: pan-y; }
.app-shell .swipe-action { position: absolute; top: 2px; bottom: 2px; right: 0; border: none; border-radius: 10px; background: #C0392B; color: #fff; font-weight: 700; cursor: pointer; }
.expand { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows 0.4s ${SPRING}, visibility 0.4s; }
.expand > div { overflow: hidden; min-height: 0; }
.expand-open { grid-template-rows: 1fr; visibility: visible; }
.shake { animation: shake 0.35s; }
@keyframes shake { 25% { transform: translateX(-8px); } 50% { transform: translateX(7px); } 75% { transform: translateX(-4px); } }

@keyframes fade-in { from { opacity: 0; } }
@keyframes fade-out { to { opacity: 0; } }
@keyframes from-right { from { opacity: 0; transform: translateX(28px); } }
@keyframes from-left { from { opacity: 0; transform: translateX(-28px); } }
@keyframes from-below { from { opacity: 0; transform: translateY(40px); } }
@keyframes from-bottom { from { transform: translateY(100%); } }
@keyframes to-bottom { to { transform: translateY(100%); } }
@keyframes rise { from { opacity: 0; transform: translateY(10px); } }
@keyframes pop { from { transform: scale(0.6); } }

@media (prefers-reduced-motion: reduce) {
  .app-shell *, .app-shell *::before, .app-shell *::after, .sheet-root *, .dialog-root * { animation: none !important; transition: none !important; }
}
`;
