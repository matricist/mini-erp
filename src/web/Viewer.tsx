/** The control chart on the whole screen, for groups of any size, with the trial balance of a company in a window above it or a panel beside it. */
import { type PointerEvent as Press, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Company } from "./Company.tsx";
import { useEngine, useResult } from "./parts.tsx";
import { Choose, Drawing, Legend, READABLE, useStack } from "./Structure.tsx";

const LEAST = 0.1, MOST = 2;
const limit = (x: number, least: number, most: number) => Math.min(Math.max(x, least), Math.max(least, most));
/** Kept while the site is open. A narrow screen has no place for a window beside a box. */
let beside = !matchMedia("(min-width: 1000px)").matches;

export function Viewer({ first, close }: { first: number | null; close: () => void }) {
  const { data: d } = useResult()!, { hidden } = useEngine(), shown = d.entities.filter((e) => !hidden.has(e.code));
  const [chosen, choose] = useState(first), [found, find] = useState<number | null>(null), [docked, dock] = useState(beside), [scale, setScale] = useState(0), [text, setText] = useState("");
  // Taken once, so that the boxes keep their places while the window changes.
  const [frame] = useState(() => ({ width: innerWidth - 40, height: innerHeight - 140 })), stack = useStack(frame.width, frame.height);
  const dialog = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLDivElement>(null), picked = shown.some((e) => e.id === chosen) ? chosen : null;
  const box = (id: number | null) => document.getElementById(`company-${id}`);

  // Before anything is measured.
  useLayoutEffect(() => { const x = dialog.current!; if (!x.open) x.showModal(); return () => x.close(); }, []);

  // ---------------------------------------------------------------- size
  /** The point of the drawing that stays where it is while the size changes. */
  const anchor = useRef<{ x: number; y: number; left: number; top: number } | null>(null), now = useRef(scale);
  now.current = scale;
  const natural = () => { const v = canvas.current!.querySelector("svg")!.viewBox.baseVal; return { width: v.width, height: v.height }; };
  const fit = () => { const n = natural(), c = canvas.current!; return Math.min(1, (c.clientWidth - 40) / n.width, (c.clientHeight - 40) / n.height); };
  const zoom = useCallback((to: number, x?: number, y?: number) => {
    const c = canvas.current!, r = c.getBoundingClientRect(), left = x === undefined ? c.clientWidth / 2 : x - r.left, top = y === undefined ? c.clientHeight / 2 : y - r.top, next = limit(to, LEAST, MOST);
    if (next === now.current) return;
    anchor.current = { x: (c.scrollLeft + left - 20) / now.current, y: (c.scrollTop + top - 20) / now.current, left, top };
    setScale(next);
  }, []);
  useLayoutEffect(() => { if (!scale) setScale(Math.max(fit(), READABLE)); }, []);
  useLayoutEffect(() => {
    const a = anchor.current, c = canvas.current!;
    if (a) c.scrollTo(a.x * scale + 20 - a.left, a.y * scale + 20 - a.top);
    anchor.current = null;
  }, [scale]);
  useEffect(() => {
    const c = canvas.current!, wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(now.current * Math.exp(-limit(e.deltaY, -50, 50) / 150), e.clientX, e.clientY); } };
    c.addEventListener("wheel", wheel, { passive: false });
    return () => c.removeEventListener("wheel", wheel);
  }, [zoom]);

  // ---------------------------------------------------------------- moving
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const press = (e: Press) => { if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, y: e.clientY, left: canvas.current!.scrollLeft, top: canvas.current!.scrollTop, moved: false }; };
  const move = (e: Press) => {
    const g = drag.current, c = canvas.current!;
    if (!g || !(e.buttons & 1) || (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5)) return;
    if (!g.moved) { g.moved = true; c.setPointerCapture(e.pointerId); }
    c.scrollTo(g.left - e.clientX + g.x, g.top - e.clientY + g.y);
  };

  /** Brings a box into the part of the chart that can be seen, at a size to read. */
  const reveal = (id: number, centre: boolean) => {
    const b = box(id)?.querySelector("rect")?.getBoundingClientRect(), c = canvas.current!, r = c.getBoundingClientRect();
    if (!b || (!centre && b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom)) return;
    c.scrollBy(b.left + b.width / 2 - r.left - r.width / 2, b.top + b.height / 2 - r.top - r.height / 2);
  };
  // The window of a company opens where its box is not, so the box has to be in its place first.
  const [ready, begin] = useState(false);
  useLayoutEffect(() => { if (scale && picked !== null) reveal(picked, false); if (scale) begin(true); }, [picked, docked, scale > 0]);
  useEffect(() => { if (found !== null) { reveal(found, true); box(found)?.focus({ preventScroll: true }); } }, [found]);
  const search = (value: string, entered: boolean) => {
    const v = value.trim().toLowerCase(), name = (e: (typeof shown)[number]) => `${e.code} ${e.name}`.toLowerCase(), hit = shown.find((e) => name(e) === v) ?? (entered && v ? shown.find((e) => name(e).includes(v)) : undefined);
    setText(value);
    if (!hit) return;
    if (now.current < READABLE) setScale(READABLE);
    find(null);
    // After the new size has been drawn.
    requestAnimationFrame(() => find(hit.id));
  };
  const leave = () => { const id = picked; choose(null); box(id)?.focus({ preventScroll: true }); };
  const place = (on: boolean) => { beside = on; dock(on); };

  return (
    <dialog ref={dialog} className="viewer" aria-label="Structure chart" onCancel={(e) => e.preventDefault()} onClose={close}
      onKeyDown={(e) => { if (e.key !== "Escape" || (e.target as HTMLInputElement).type === "search" && text) return; e.preventDefault(); if (picked !== null) leave(); else close(); }}>
      <div className="bar">
        <h2>Structure</h2>
        <form onSubmit={(e) => { e.preventDefault(); search(text, true); }}>
          <input type="search" list="companies" aria-label="Find a company" placeholder="Find a company" value={text} onChange={(e) => search(e.target.value, false)} />
          <datalist id="companies">{shown.map((e) => <option key={e.id} value={`${e.code} ${e.name}`} />)}</datalist>
        </form>
        <Choose />
        <div className="group" role="group" aria-label="Size">
          <button type="button" className="plain" aria-label="Smaller" disabled={scale <= LEAST} onClick={() => zoom(scale / 1.25)}>−</button>
          <output className="soft small">{Math.round(scale * 100)}%</output>
          <button type="button" className="plain" aria-label="Larger" disabled={scale >= MOST} onClick={() => zoom(scale * 1.25)}>+</button>
          <button type="button" className="plain" onClick={() => zoom(fit())}>Whole chart</button>
        </div>
        <div className="group" role="group" aria-label="Trial balance"><span className="soft small">Trial balance</span>
          <button type="button" className="plain" aria-pressed={!docked} onClick={() => place(false)}>Window</button><button type="button" className="plain" aria-pressed={docked} onClick={() => place(true)}>Panel</button>
        </div>
        <button type="button" className="shut" onClick={close}>Close chart</button>
      </div>
      <div className="body">
        <div ref={canvas} className="canvas chart" onPointerDown={press} onPointerMove={move} onClickCapture={(e) => { if (drag.current?.moved) e.stopPropagation(); drag.current = null; }}>
          {shown.length ? <Drawing codes stack={stack} scale={scale || 1} picked={picked} found={found} pick={choose} /> : <p className="soft">No company is chosen.</p>}
        </div>
        {ready && picked !== null && <Company id={picked} docked={docked} beside={() => box(picked)?.getBoundingClientRect() ?? null} close={leave} />}
      </div>
      <Legend>Select a company to see its trial balance. Drag to move the chart, Ctrl and the wheel to change its size.</Legend>
    </dialog>
  );
}
