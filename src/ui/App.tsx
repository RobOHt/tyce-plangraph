import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { detailArea } from '../engine/areas';
import { deadGroups, sheetName, verdict, whyNot } from '../engine/explain';
import { sheetKey } from '../engine/sheets';
import type { Box, Callout } from '../engine/types';
import { Peek } from './Peek';
import { NothingToRead, SAMPLES, loadSample, readFile, type LoadedSet, type Sample } from './set';
import { Viewer, type Anchor, type ViewerHandle } from './Viewer';

interface Place {
  page: number;
  area: Box | null;
  mark: Box | null;
  active: string | null;
  /** The reference that was followed to get here. */
  via: Callout | null;
}

type Tab = 'dead' | 'here' | 'sheets';

/** Enough of the sheet around a note to read it. */
function areaAround(boxes: Box[], size: { width: number; height: number }): Box {
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
  // A phone starts closer in, so the lettering can be read and a finger can tell two lines apart.
  const phone = window.innerWidth < 700;
  const w = Math.min(size.width, Math.max(x1 - x0 + (phone ? 40 : 120), phone ? 210 : size.width * 0.3)), h = Math.min(size.height, Math.max(y1 - y0 + 80, phone ? 90 : size.height * 0.24));
  return { x: Math.max(0, Math.min(size.width - w, (x0 + x1) / 2 - w / 2)), y: Math.max(0, Math.min(size.height - h, (y0 + y1) / 2 - h / 2)), w, h };
}

export function App() {
  const [set, setSet] = useState<LoadedSet | null>(null);
  const [place, setPlace] = useState<Place>({ page: 1, area: null, mark: null, active: null, via: null });
  const [key, setKey] = useState(0);
  const [trail, setTrail] = useState<Place[]>([]);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [tab, setTab] = useState<Tab>('dead');
  const [busy, setBusy] = useState<{ name: string; done: number; total: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const viewer = useRef<ViewerHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const closing = useRef(0);

  const graph = set?.graph ?? null;
  const dead = useMemo(() => (graph ? deadGroups(graph) : []), [graph]);
  const unsure = useMemo(() => (graph ? deadGroups(graph, 'unsure') : []), [graph]);
  const count = useMemo(() => {
    const n = { found: 0, dead: 0, unsure: 0 };
    for (const c of graph?.callouts ?? []) n[verdict(graph!, c)]++;
    return n;
  }, [graph]);
  const perPage = useMemo(() => {
    const m = new Map<number, { all: number; dead: number }>();
    for (const c of graph?.callouts ?? []) {
      const e = m.get(c.page) ?? { all: 0, dead: 0 };
      e.all++;
      if (verdict(graph!, c) === 'dead') e.dead++;
      m.set(c.page, e);
    }
    return m;
  }, [graph]);
  const here = useMemo(
    () => (graph?.callouts.filter((c) => c.page === place.page) ?? []).sort((a, b) => a.boxes[0]!.y - b.boxes[0]!.y || a.boxes[0]!.x - b.boxes[0]!.x),
    [graph, place.page],
  );
  const numbered = useMemo(() => graph?.sheets.filter((s) => s.number).length ?? 0, [graph]);
  const sheets = useMemo(() => graph?.sheets.filter((s) => s.number || perPage.has(s.page)) ?? [], [graph, perPage]);

  const go = useCallback((next: Place, from?: Place) => {
    setAnchor(null);
    if (from) setTrail((t) => [...t.slice(-30), from]);
    setPlace(next);
    setKey((k) => k + 1);
  }, []);

  const nameOf = useCallback((page: number) => (graph ? sheetName(graph, page) : ''), [graph]);
  const longName = useCallback((page: number) => {
    const n = graph?.sheets.find((s) => s.page === page)?.number;
    return n ? (set?.names[sheetKey(n)] ?? '') : '';
  }, [graph, set]);

  const showNote = useCallback((c: Callout, from?: Place) => {
    const size = graph!.sheets.find((s) => s.page === c.page)!;
    go({ page: c.page, area: areaAround(c.boxes, size), mark: null, active: c.id, via: null }, from);
  }, [graph, go]);

  const follow = useCallback((c: Callout) => {
    if (!graph || !c.target) return;
    const size = graph.sheets.find((s) => s.page === c.target!.page)!;
    const t = c.target.box && graph.titles.find((x) => x.page === c.target!.page && x.box.x === c.target!.box!.x && x.box.y === c.target!.box!.y);
    const area = t ? detailArea(t, graph.titles, size) : c.target.box ? areaAround([c.target.box], size) : null;
    go({ page: c.target.page, area, mark: c.target.box, active: null, via: c }, { ...place, active: c.id, area: areaAround(c.boxes, graph.sheets.find((s) => s.page === c.page)!) });
  }, [graph, go, place]);

  const back = useCallback(() => {
    const last = trail[trail.length - 1];
    if (!last) return;
    setTrail((t) => t.slice(0, -1));
    go(last);
  }, [trail, go]);

  const start = useCallback((s: LoadedSet, sheet?: string) => {
    setSet(s);
    setTrail([]);
    setProblem(null);
    const wanted = sheet && s.graph.sheets.find((x) => x.number && sheetKey(x.number) === sheetKey(sheet));
    const first = deadGroups(s.graph)[0]?.places[0]?.callout;
    if (wanted) go({ page: wanted.page, area: null, mark: null, active: null, via: null });
    else if (first) {
      const size = s.graph.sheets.find((x) => x.page === first.page)!;
      go({ page: first.page, area: areaAround(first.boxes, size), mark: null, active: first.id, via: null });
    } else go({ page: s.graph.callouts[0]?.page ?? 1, area: null, mark: null, active: null, via: null });
    setTab(first ? 'dead' : 'here');
  }, [go]);

  const pick = useCallback(async (s: Sample, sheet?: string) => {
    setProblem(null);
    try {
      start(await loadSample(s), sheet);
    } catch {
      setProblem('The sample drawings could not be loaded. Check the connection and try again.');
    }
  }, [start]);

  const openFile = useCallback(async (file: File) => {
    setProblem(null);
    setAnchor(null);
    setBusy({ name: file.name, done: 0, total: 0 });
    try {
      start(await readFile(file, (done, total) => setBusy({ name: file.name, done, total })));
    } catch (e) {
      const name = (e as Error)?.name;
      setProblem(
        e instanceof NothingToRead
          ? 'There is no readable text on these sheets, so there is nothing to follow. PlanGraph reads drawings exported from a CAD or BIM program and cannot read scans.'
          : name === 'PasswordException'
            ? 'This PDF is locked with a password, so it cannot be read here.'
            : 'This file could not be opened as a PDF.',
      );
    } finally {
      setBusy(null);
    }
  }, [start]);

  useEffect(() => {
    const [, id, sheet] = decodeURIComponent(window.location.hash).split('/');
    void pick(SAMPLES.find((s) => s.id === id) ?? SAMPLES[0]!, sheet);
    // Only on the first visit. Later moves write the address, they do not read it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (set?.sample) window.history.replaceState(null, '', `#/${set.sample.id}/${encodeURIComponent(nameOf(place.page))}`);
    else if (set) window.history.replaceState(null, '', window.location.pathname);
  }, [set, place.page, nameOf]);

  const step = useCallback((d: number) => {
    const i = sheets.findIndex((s) => s.page === place.page);
    const next = sheets[i + d];
    if (next) go({ page: next.page, area: null, mark: null, active: null, via: null });
  }, [sheets, place.page, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest('input, select, textarea'))) return;
      if (e.key === 'Escape') setAnchor(null);
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') step(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') step(-1);
      else if (e.key === '+' || e.key === '=') viewer.current?.zoom(1.4);
      else if (e.key === '-') viewer.current?.zoom(1 / 1.4);
      else if (e.key === '0') viewer.current?.fit();
      else if (e.key === 'Backspace') back();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, back]);

  const onAnchor = useCallback((a: Anchor | null) => {
    window.clearTimeout(closing.current);
    // A short wait, so passing over a reference on the way to another does not flash a card.
    closing.current = window.setTimeout(() => setAnchor(a), a ? (a.held ? 0 : 90) : 60);
  }, []);

  const label = useCallback((c: Callout) => {
    const to = c.detail ? `Detail ${c.detail} on ${c.sheet}` : `Sheet ${c.sheet}`;
    return c.status === 'found' ? `${to}${c.target?.name ? `, ${c.target.name}` : ''}` : `${to}, not there`;
  }, []);

  const via = place.via;
  const last = trail[trail.length - 1];

  return (
    <div
      className="app"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) void openFile(f);
      }}
    >
      <header className="top">
        <a className="brand" href="./" aria-label="PlanGraph, start again">
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11.5" /><path d="M2.5 14h23" /></svg>
          <span><b>PlanGraph</b><i>Follow every reference in a drawing set</i></span>
        </a>
        <nav className="sets" aria-label="Drawing sets">
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" aria-pressed={set?.sample?.id === s.id} onClick={() => void pick(s)}>{s.name}</button>
          ))}
          {set && !set.sample && <button type="button" aria-pressed="true">{set.name}</button>}
        </nav>
        <div className="acts">
          <button type="button" className="solid" onClick={() => picker.current?.click()}>Open your own PDF</button>
          <a className="tested" href="https://github.com/RobOHt/tyce-plangraph#how-well-it-reads">How it was tested</a>
          <a href="https://github.com/RobOHt/tyce-plangraph">Code</a>
        </div>
        <input
          ref={picker}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openFile(f);
          }}
        />
      </header>

      {set && graph ? (
        <main className={`work tab-${tab}`}>
          <section className="sheets" aria-label="Sheets">
            <h2>Sheets</h2>
            <ul>
              {sheets.map((s) => {
                const n = perPage.get(s.page);
                return (
                  <li key={s.page}>
                    <button type="button" aria-current={s.page === place.page ? 'page' : undefined} onClick={() => go({ page: s.page, area: null, mark: null, active: null, via: null })}>
                      <b>{nameOf(s.page)}</b>
                      <span>{longName(s.page)}</span>
                      {n && <em className={n.dead ? 'dead' : ''} title={n.dead ? `${n.dead} of ${n.all} lead nowhere` : `${n.all} references`}>{n.dead || n.all}</em>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {set.sample && <p className="source">Source <a href={set.sample.sourceUrl}>{set.sample.source}</a></p>}
          </section>

          <section className="stage" aria-label={`Sheet ${nameOf(place.page)}`}>
            <Viewer ref={viewer} set={set} page={place.page} focus={{ area: place.area, mark: place.mark, key }} active={place.active} callouts={here} label={label} onOpen={(c) => (c.target ? follow(c) : undefined)} onAnchor={onAnchor} />
            <div className="where">
              <button type="button" onClick={() => step(-1)} aria-label="Previous sheet">‹</button>
              <p><b>{nameOf(place.page)}</b> <span>{longName(place.page)}</span></p>
              <button type="button" onClick={() => step(1)} aria-label="Next sheet">›</button>
            </div>
            {last && (
              <div className={`came ${via && via.status !== 'found' ? 'dead' : ''}`} role="status">
                <button type="button" onClick={back}>← Back to {nameOf(last.page)}</button>
                {via && <p>{via.status === 'found' ? <>{via.detail ? `Detail ${via.detail}` : `Sheet ${nameOf(place.page)}`} <span>{via.target?.name}</span></> : <>No detail {via.detail} here. <span>{whyNot(graph, via)}</span></>}</p>}
              </div>
            )}
            <div className="zoom" role="group" aria-label="Zoom">
              <button type="button" onClick={() => viewer.current?.zoom(1 / 1.4)} aria-label="Zoom out">−</button>
              <button type="button" onClick={() => viewer.current?.fit()}>Fit</button>
              <button type="button" onClick={() => viewer.current?.zoom(1.4)} aria-label="Zoom in">+</button>
            </div>
          </section>

          <section className="refs" aria-label="References">
            <div className="tally">
              {count.dead > 0 ? <h1><b>{count.dead}</b> {count.dead === 1 ? 'reference leads' : 'references lead'} nowhere</h1> : <h1>{!graph.callouts.length ? 'No references found' : count.unsure ? 'Nothing leads nowhere for certain' : 'Every reference leads somewhere'}</h1>}
              <p>
                {graph.callouts.length === 0
                  ? 'PlanGraph looks for a sheet number in the same corner of every sheet, and for notes and markers that name one.'
                  : `${graph.callouts.length} read on ${numbered} sheets${set.took ? ` in ${(set.took / 1000).toFixed(1)} seconds, in your browser` : ''}.`}
                {count.unsure > 0 && ` ${count.unsure} could not be checked.`}
              </p>
            </div>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'dead'} onClick={() => setTab('dead')}>Lead nowhere</button>
              <button type="button" role="tab" aria-selected={tab === 'here'} onClick={() => setTab('here')}>On {nameOf(place.page)}</button>
              <button type="button" role="tab" className="phone" aria-selected={tab === 'sheets'} onClick={() => setTab('sheets')}>Sheets</button>
            </div>
            <div className="list" role="tabpanel">
              {tab === 'dead' && (dead.length + unsure.length === 0 ? <p className="none">{graph.callouts.length ? 'Every note and marker that names a detail or a sheet points to one that is in the set.' : ''}</p> : [...dead, ...unsure].map((g, i) => (
                <article key={g.key} className={`${g.places.some((p) => p.callout.id === place.active) ? 'on' : ''} ${i >= dead.length ? 'unsure' : ''}`}>
                  <h3>{g.details.length ? `Detail${g.details.length > 1 ? 's' : ''} ${g.details.join(' and ')} on ${g.sheet}` : `Sheet ${g.sheet}`}</h3>
                  {g.marker ? <p className="marker">Marker {g.printed}</p> : <blockquote>{g.printed}</blockquote>}
                  <p>{g.why}</p>
                  <div className="places"><span>Printed on</span>{g.places.map((p) => <button key={p.page} type="button" aria-pressed={p.page === place.page && p.callout.id === place.active} onClick={() => showNote(p.callout)}>{nameOf(p.page)}</button>)}</div>
                </article>
              )))}
              {tab !== 'dead' && (here.length === 0 ? <p className="none">Nothing on this sheet names another sheet.</p> : (
                <ul className="here">
                  {here.map((c) => (
                    <li key={c.id}>
                      <button type="button" className={verdict(graph, c)} aria-pressed={c.id === place.active} onClick={() => showNote(c)}>
                        <b>{c.detail ? `${c.detail} / ${c.sheet}` : c.sheet}</b>
                        <span>{c.status === 'found' ? c.target?.name || longName(c.target!.page) || c.printed : whyNot(graph, c)}</span>
                      </button>
                      {c.target && <button type="button" className="follow" aria-label={`Follow to ${nameOf(c.target.page)}`} onClick={() => follow(c)}>→</button>}
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </section>
        </main>
      ) : (
        <main className="blank">{!problem && <p>Opening the drawings</p>}</main>
      )}

      {anchor && set && <Peek set={set} anchor={anchor} onOpen={() => follow(anchor.callout)} onClose={() => setAnchor(null)} />}
      {busy && (
        <div className="cover" role="status">
          <div className="sheetcard">
            <h2>{busy.name}</h2>
            <p>{busy.total ? `Reading sheet ${busy.done} of ${busy.total}` : 'Opening the file'}</p>
            <div className="bar"><i style={{ width: `${busy.total ? (100 * busy.done) / busy.total : 4}%` }} /></div>
            <p className="quiet">The file stays in your browser.</p>
          </div>
        </div>
      )}
      {problem && (
        <div className="cover" role="alertdialog" aria-label="Problem">
          <div className="sheetcard">
            <p>{problem}</p>
            <button type="button" className="solid" onClick={() => { setProblem(null); if (!set) void pick(SAMPLES[0]!); }}>{set ? 'Close' : 'Try again'}</button>
          </div>
        </div>
      )}
      {over && <div className="cover drop"><div className="sheetcard"><h2>Drop a drawing set to read it</h2><p className="quiet">The file stays in your browser.</p></div></div>}
    </div>
  );
}
