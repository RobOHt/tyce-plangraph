import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { verdict } from '../engine/explain';
import type { Box, Callout } from '../engine/types';
import { drawRegion } from './render';
import type { LoadedSet } from './set';

export interface Focus {
  /** Part of the sheet to bring into view. Null shows the whole sheet. */
  area: Box | null;
  /** Title of the detail that was asked for, outlined until the next move. */
  mark: Box | null;
  /** Changes on every request, so asking for the same place twice still moves there. */
  key: number;
}

export interface Anchor {
  callout: Callout;
  rect: DOMRect;
  /** Touch and keyboard keep the card open. A mouse closes it on leaving. */
  held: boolean;
}

export interface ViewerHandle {
  zoom: (factor: number) => void;
  fit: () => void;
}

interface Props {
  set: LoadedSet;
  page: number;
  focus: Focus;
  active: string | null;
  callouts: Callout[];
  label: (c: Callout) => string;
  onOpen: (c: Callout) => void;
  /** With `kept`, a card that a finger or the keyboard opened stays. */
  onAnchor: (a: Anchor | null, kept?: boolean) => void;
}

interface View {
  k: number;
  x: number;
  y: number;
}

const MIN_K = 0.1;
const MAX_K = 9;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const Viewer = forwardRef<ViewerHandle, Props>(function Viewer({ set, page, focus, active, callouts, label, onOpen, onAnchor }, handle) {
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const baseHost = useRef<HTMLDivElement>(null);
  const sharpHost = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ k: 1, x: 0, y: 0 });
  const frame = useRef(0);
  const idle = useRef(0);
  const cancelSharp = useRef<() => void>(() => {});
  const shown = useRef<{ page: number; doc: unknown } | null>(null);
  const [drawn, setDrawn] = useState(false);
  const sheet = set.graph.sheets.find((s) => s.page === page)!;
  const { width, height } = sheet;

  const drawSharp = useCallback(() => {
    const el = box.current;
    if (!el) return;
    cancelSharp.current();
    const { k, x, y } = view.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const x0 = Math.max(0, -x / k), y0 = Math.max(0, -y / k);
    const x1 = Math.min(width, (el.clientWidth - x) / k), y1 = Math.min(height, (el.clientHeight - y) / k);
    if (x1 - x0 < 4 || y1 - y0 < 4) return;
    const region = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const job = drawRegion(set.doc, page, region, k * dpr);
    cancelSharp.current = job.cancel;
    job.done.then(
      (canvas) => {
        Object.assign(canvas.style, { left: `${region.x}px`, top: `${region.y}px`, width: `${region.w}px`, height: `${region.h}px` });
        sharpHost.current?.replaceChildren(canvas);
      },
      () => {},
    );
  }, [set.doc, page, width, height]);

  const apply = useCallback(() => {
    const { k, x, y } = view.current;
    if (paper.current) {
      paper.current.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
      paper.current.style.setProperty('--k', String(k));
    }
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(drawSharp, 110);
  }, [drawSharp]);

  const hold = useCallback((v: View): View => {
    const el = box.current!;
    const k = Math.min(MAX_K, Math.max(MIN_K, v.k));
    // Keep at least a strip of the sheet in view.
    const edge = 90;
    return {
      k,
      x: Math.min(el.clientWidth - edge, Math.max(edge - width * k, v.x)),
      y: Math.min(el.clientHeight - edge, Math.max(edge - height * k, v.y)),
    };
  }, [width, height]);

  const viewFor = useCallback((area: Box | null): View => {
    const el = box.current!;
    const W = el.clientWidth, H = el.clientHeight;
    const a = area ?? { x: 0, y: 0, w: width, h: height };
    const pad = area ? 0.1 : 0.03;
    const k = Math.min((W * (1 - 2 * pad)) / a.w, (H * (1 - 2 * pad)) / a.h, area ? 3.4 : 9);
    return { k, x: W / 2 - (a.x + a.w / 2) * k, y: H / 2 - (a.y + a.h / 2) * k };
  }, [width, height]);

  const moveTo = useCallback((to: View, ms: number) => {
    cancelAnimationFrame(frame.current);
    const from = { ...view.current };
    if (ms === 0 || calm()) {
      view.current = to;
      apply();
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      const k = from.k * Math.pow(to.k / from.k, e);
      // Move the middle of the view in a straight line on the paper while the zoom changes.
      const el = box.current!;
      const mid = (v: View) => ({ x: (el.clientWidth / 2 - v.x) / v.k, y: (el.clientHeight / 2 - v.y) / v.k });
      const a = mid(from), b = mid(to);
      const f = to.k === from.k ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
      const mx = a.x + (b.x - a.x) * f, my = a.y + (b.y - a.y) * f;
      view.current = { k, x: el.clientWidth / 2 - mx * k, y: el.clientHeight / 2 - my * k };
      apply();
      if (t < 1) frame.current = requestAnimationFrame(step);
      else {
        view.current = to;
        apply();
      }
    };
    frame.current = requestAnimationFrame(step);
  }, [apply]);

  const zoomAt = useCallback((factor: number, cx: number, cy: number, ms = 0) => {
    const v = view.current;
    const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
    const to = hold({ k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k });
    moveTo(to, ms);
  }, [hold, moveTo]);

  useImperativeHandle(handle, () => ({
    zoom: (f) => zoomAt(f, box.current!.clientWidth / 2, box.current!.clientHeight / 2, 180),
    fit: () => moveTo(viewFor(null), 260),
  }), [zoomAt, moveTo, viewFor]);

  // Draw the whole sheet once, a little soft, so there is always something under the sharp layer.
  useEffect(() => {
    setDrawn(false);
    sharpHost.current?.replaceChildren();
    const el = box.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fit = Math.min(el.clientWidth / width, el.clientHeight / height);
    const job = drawRegion(set.doc, page, { x: 0, y: 0, w: width, h: height }, Math.max(0.6, fit) * dpr);
    job.done.then(
      (canvas) => {
        Object.assign(canvas.style, { left: '0', top: '0', width: `${width}px`, height: `${height}px` });
        baseHost.current?.replaceChildren(canvas);
        setDrawn(true);
      },
      () => {},
    );
    return () => {
      job.cancel();
      cancelSharp.current();
    };
  }, [set.doc, page, width, height]);

  // Go to the part of the sheet that was asked for. Glide within a sheet, cut between sheets.
  useLayoutEffect(() => {
    const same = shown.current?.page === page && shown.current.doc === set.doc;
    shown.current = { page, doc: set.doc };
    const to = viewFor(focus.area);
    if (same) moveTo(to, 420);
    else {
      view.current = { k: to.k * 0.94, x: to.x + (box.current!.clientWidth / 2 - to.x) * 0.06, y: to.y + (box.current!.clientHeight / 2 - to.y) * 0.06 };
      moveTo(to, 320);
    }
  }, [focus, page, set.doc, viewFor, moveTo]);

  useEffect(() => {
    const el = box.current!;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const now = { w: el.clientWidth, h: el.clientHeight };
      if (!now.w || !now.h) return;
      view.current = { ...view.current, x: view.current.x + (now.w - last.w) / 2, y: view.current.y + (now.h - last.h) / 2 };
      last = now;
      apply();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [apply]);

  // Wheel: scroll moves the sheet, pinch or ctrl zooms, as in Figma and Maps.
  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      onAnchor(null);
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * unit * 0.0085), e.clientX - r.left, e.clientY - r.top);
      else {
        cancelAnimationFrame(frame.current);
        view.current = hold({ ...view.current, x: view.current.x - e.deltaX * unit, y: view.current.y - e.deltaY * unit });
        apply();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [apply, hold, zoomAt, onAnchor]);

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(0);
  // Kept from the press, because the click that follows does not say in every browser what made it.
  const finger = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    finger.current = e.pointerType !== 'mouse';
    if (e.button !== 0) return;
    cancelAnimationFrame(frame.current);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragged.current = 0;
  };
  const onMove = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId);
    if (!before) return;
    const others = [...fingers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    const now = { x: e.clientX, y: e.clientY };
    dragged.current += Math.hypot(now.x - before.x, now.y - before.y);
    if (dragged.current > 4 && !box.current!.hasPointerCapture(e.pointerId)) {
      box.current!.setPointerCapture(e.pointerId);
      onAnchor(null);
    }
    fingers.current.set(e.pointerId, now);
    const r = box.current!.getBoundingClientRect();
    if (others[0]) {
      const o = others[0];
      const d0 = Math.hypot(before.x - o.x, before.y - o.y), d1 = Math.hypot(now.x - o.x, now.y - o.y);
      const cx = (now.x + o.x) / 2 - r.left, cy = (now.y + o.y) / 2 - r.top;
      view.current = hold({ ...view.current, x: view.current.x + (now.x - before.x) / 2, y: view.current.y + (now.y - before.y) / 2 });
      zoomAt(d1 / Math.max(1, d0), cx, cy);
    } else if (dragged.current > 4) {
      view.current = hold({ ...view.current, x: view.current.x + now.x - before.x, y: view.current.y + now.y - before.y });
      apply();
    }
  };
  const onUp = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
  };

  return (
    <div
      ref={box}
      className="viewer"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={(e) => {
        const r = box.current!.getBoundingClientRect();
        zoomAt(2, e.clientX - r.left, e.clientY - r.top, 220);
      }}
    >
      <div ref={paper} className={drawn ? 'paper' : 'paper waiting'} style={{ width, height }}>
        <div ref={baseHost} className="layer" aria-hidden="true" />
        <div ref={sharpHost} className="layer" aria-hidden="true" />
        {focus.mark && <div key={focus.key} className="mark" style={{ left: focus.mark.x, top: focus.mark.y, width: focus.mark.w, height: focus.mark.h }} />}
        {callouts.map((c) =>
          c.boxes.map((b, i) => (
            <button
              key={`${c.id}-${i}`}
              type="button"
              tabIndex={i === 0 ? 0 : -1}
              className={`ref ${verdict(set.graph, c)} ${c.kind === 'bubble' ? 'round' : ''} ${active === c.id ? 'active' : ''}`}
              style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
              aria-label={label(c)}
              data-ref={c.id}
              onPointerEnter={(e) => e.pointerType === 'mouse' && fingers.current.size === 0 && onAnchor({ callout: c, rect: e.currentTarget.getBoundingClientRect(), held: false })}
              onPointerLeave={(e) => e.pointerType === 'mouse' && onAnchor(null, true)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && onAnchor({ callout: c, rect: e.currentTarget.getBoundingClientRect(), held: true })}
              onBlur={() => onAnchor(null)}
              onClick={(e) => {
                if (dragged.current > 4) return;
                // A press on the keyboard arrives as a click with a count of zero.
                if (!finger.current || e.detail === 0) return onOpen(c);
                // On a phone the padded boxes of neighbouring lines overlap, so take the reference nearest to the finger.
                const near = [...paper.current!.querySelectorAll<HTMLElement>('.ref')]
                  .map((el) => {
                    const r = el.getBoundingClientRect();
                    return { el, r, d: Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)) };
                  })
                  .reduce((a, b2) => (b2.d < a.d ? b2 : a));
                onAnchor({ callout: callouts.find((x) => x.id === near.el.dataset.ref) ?? c, rect: near.r, held: true });
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            />
          )),
        )}
      </div>
    </div>
  );
});
