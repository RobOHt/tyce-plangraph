import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { detailArea } from '../engine/areas';
import { sheetName, verdict, whyNot } from '../engine/explain';
import type { Box } from '../engine/types';
import { drawRegion } from './render';
import type { LoadedSet } from './set';
import type { Anchor } from './Viewer';

const WIDTH = 348;
const cache = new WeakMap<object, Map<string, HTMLCanvasElement>>();

function Picture({ set, page, area }: { set: LoadedSet; page: number; area: Box }) {
  const host = useRef<HTMLDivElement>(null);
  const height = Math.min(236, Math.max(90, (WIDTH * area.h) / area.w));
  const k = Math.min(WIDTH / area.w, height / area.h);
  const key = `${page}:${Math.round(area.x)}:${Math.round(area.y)}:${Math.round(area.w)}`;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let kept = cache.get(set.doc);
    if (!kept) cache.set(set.doc, (kept = new Map()));
    const put = (c: HTMLCanvasElement) => {
      Object.assign(c.style, { width: `${area.w * k}px`, height: `${area.h * k}px` });
      host.current?.replaceChildren(c);
      setReady(true);
    };
    const hit = kept.get(key);
    if (hit) {
      put(hit);
      return;
    }
    setReady(false);
    const job = drawRegion(set.doc, page, area, k * Math.min(window.devicePixelRatio || 1, 2) * 1.25);
    job.done.then((c) => {
      kept.set(key, c);
      put(c);
    }, () => {});
    return job.cancel;
  }, [set.doc, page, key, k, area]);
  return <div ref={host} className={ready ? 'picture' : 'picture waiting'} style={{ height }} />;
}

export function Peek({ set, anchor, onOpen, onClose }: { set: LoadedSet; anchor: Anchor; onOpen: () => void; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const c = anchor.callout;
  const { graph } = set;
  const target = c.target;
  const name = target ? sheetName(graph, target.page) : c.sheet;
  const title = target?.box ? graph.titles.find((t) => t.page === target.page && t.box.x === target.box!.x && t.box.y === target.box!.y) : undefined;
  const size = target ? graph.sheets.find((s) => s.page === target.page)! : null;
  const area = !size ? null : title ? detailArea(title, graph.titles, size) : target!.box ? around(target!.box, size) : { x: 0, y: 0, w: size.width, h: size.height };

  useLayoutEffect(() => {
    const r = anchor.rect;
    const h = card.current!.offsetHeight, w = card.current!.offsetWidth;
    const left = Math.min(window.innerWidth - w - 10, Math.max(10, r.left + r.width / 2 - w / 2));
    const under = r.bottom + 12;
    const top = under + h < window.innerHeight - 10 ? under : Math.max(10, r.top - h - 12);
    setAt({ left, top });
  }, [anchor]);

  const dead = c.status !== 'found';
  return (
    <div ref={card} className={`peek ${dead ? 'dead' : ''} ${anchor.held ? 'held' : ''}`} style={at ?? { left: -9999, top: 0 }} role="tooltip">
      <header>
        <strong>{c.detail ? `Detail ${c.detail} on ${name}` : `Sheet ${name}`}</strong>
        {dead ? <span className="tag">{verdict(graph, c) === 'dead' ? 'Not there' : 'Not checked'}</span> : null}
      </header>
      <p>{dead ? whyNot(graph, c) : target!.name || set.names[name.toUpperCase().replace(/[\s-]/g, '')] || 'The whole sheet'}</p>
      {area && <Picture set={set} page={target!.page} area={area} />}
      {anchor.held && (
        <footer>
          {target && <button type="button" className="solid" onPointerDown={(e) => e.preventDefault()} onClick={onOpen}>Open {name}</button>}
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={onClose}>Close</button>
        </footer>
      )}
    </div>
  );
}

/** For a heading inside notes there is no drawing to show, so show the notes around it. */
function around(b: Box, size: { width: number; height: number }): Box {
  const w = Math.min(size.width, 360), h = 190;
  return { x: Math.max(0, Math.min(size.width - w, b.x - 16)), y: Math.max(0, Math.min(size.height - h, b.y - 24)), w, h };
}
