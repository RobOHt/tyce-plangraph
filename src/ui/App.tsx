import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { detailArea } from '../engine/areas';
import { deadGroups, join, sheetName, verdict, whyNot } from '../engine/explain';
import { drawingSheets, sheetKey } from '../engine/sheets';
import type { Box, Callout } from '../engine/types';
import { Peek } from './Peek';
import { NothingToRead, SAMPLES, loadSample, readFile, type LoadedSet, type Sample } from './set';
import { Viewer, type Anchor, type ViewerHandle } from './Viewer';

interface Place {
  page: number;
  area: Box | null;
  mark: Box | null;
  active: string | null;
  /** The reference that was followed to get here, and the page it is on. */
  via: Callout | null;
  from: number | null;
}

/** What the browser keeps for one step of its history, so Back and Forward work here as anywhere. */
interface Entry {
  set: string;
  place: Place;
}

const whole = (page: number, from: number | null = null): Place => ({ page, area: null, mark: null, active: null, via: null, from });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Safari throws when a page writes its history too often, and losing one step is better than losing the page. */
function remember(entry: Entry | null, url?: string, how: 'replaceState' | 'pushState' = 'replaceState') {
  try {
    window.history[how](entry, '', url);
  } catch {
    // Nothing to do.
  }
}
/** Starts a new step. What belongs in it is written once the page shows it. */
const advance = () => remember(null, undefined, 'pushState');

/** The sample and sheet named in the address, such as #/fema-garage/D8. Anything unreadable opens the first sample. */
function address(): { sample: Sample; sheet?: string } {
  let hash = '';
  try {
    hash = decodeURIComponent(window.location.hash);
  } catch {
    // A stray % in a link is not worth an error.
  }
  const [, id, sheet] = hash.split('/');
  return { sample: SAMPLES.find((s) => s.id === id) ?? SAMPLES[0]!, sheet };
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
  const [place, setPlace] = useState<Place>(whole(1));
  const [key, setKey] = useState(0);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [tab, setTab] = useState<Tab>('dead');
  const [busy, setBusy] = useState<{ name: string; done: number; total: number; own: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const viewer = useRef<ViewerHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const closing = useRef(0);
  const leaving = useRef(0);
  const loading = useRef<AbortController | null>(null);
  const shown = useRef<LoadedSet | null>(null);
  /** Files opened on this visit, so Back and Forward can return to one. */
  const files = useRef(new Map<string, File>());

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
  // A drawing without a readable number stays in the list, or nobody would know that it was not read.
  const drawings = useMemo(() => {
    const large = new Set(drawingSheets(graph?.sheets ?? []));
    return new Set(graph?.sheets.filter((s) => s.number || large.has(s)).map((s) => s.page));
  }, [graph]);
  const sheets = useMemo(() => graph?.sheets.filter((s) => drawings.has(s.page) || perPage.has(s.page)) ?? [], [graph, drawings, perPage]);

  const go = useCallback((next: Place) => {
    setAnchor(null);
    setPlace(next);
    setKey((k) => k + 1);
  }, []);

  const nameOf = useCallback((page: number) => (graph ? sheetName(graph, page) : ''), [graph]);
  const longName = useCallback((page: number) => {
    const n = graph?.sheets.find((s) => s.page === page)?.number;
    return n ? (set?.names[sheetKey(n)] ?? '') : drawings.has(page) ? 'No sheet number could be read' : 'No sheet number';
  }, [graph, set, drawings]);

  const showNote = useCallback((c: Callout) => {
    const size = graph!.sheets.find((s) => s.page === c.page)!;
    go({ page: c.page, area: areaAround(c.boxes, size), mark: null, active: c.id, via: null, from: place.from });
  }, [graph, go, place.from]);

  const follow = useCallback((c: Callout) => {
    if (!set || !graph || !c.target) return;
    const size = graph.sheets.find((s) => s.page === c.target!.page)!;
    const t = c.target.box && graph.titles.find((x) => x.page === c.target!.page && x.box.x === c.target!.box!.x && x.box.y === c.target!.box!.y);
    const area = t ? detailArea(t, graph.titles, size) : c.target.box ? areaAround([c.target.box], size) : null;
    // Coming back should show the note that was followed, so that goes into the history before the new step.
    const left: Place = { ...place, active: c.id, area: areaAround(c.boxes, graph.sheets.find((s) => s.page === c.page)!) };
    remember({ set: set.key, place: left });
    advance();
    go({ page: c.target.page, area, mark: c.target.box, active: null, via: c, from: c.page });
  }, [set, graph, go, place]);

  const back = useCallback(() => {
    if (place.from !== null) window.history.back();
  }, [place.from]);

  /** Shows a set that was just read: at the place asked for, or at its first dead end. */
  const start = useCallback((s: LoadedSet, at?: string | Place) => {
    setSet(s);
    setProblem(null);
    const wanted = typeof at === 'string' && s.graph.sheets.find((x) => x.number && sheetKey(x.number) === sheetKey(at));
    const first = deadGroups(s.graph)[0]?.places[0]?.callout;
    if (typeof at === 'object') go(at);
    else if (wanted) go(whole(wanted.page));
    else if (first) {
      const size = s.graph.sheets.find((x) => x.page === first.page)!;
      go({ ...whole(first.page), area: areaAround(first.boxes, size), active: first.id });
    } else go(whole(s.graph.callouts[0]?.page ?? 1));
    setTab(first ? 'dead' : 'here');
  }, [go]);

  /**
   * Opens one set at a time, as a new step of the history unless it comes from there. A newer request drops the
   * older one, so a slow sample cannot replace a file opened after it.
   */
  const load = useCallback(async (name: string, own: boolean, read: (signal: AbortSignal) => Promise<LoadedSet>, at?: string | Place, step = true) => {
    loading.current?.abort();
    const mine = new AbortController();
    loading.current = mine;
    setProblem(null);
    setAnchor(null);
    setBusy({ name, done: 0, total: 0, own });
    try {
      const got = await read(mine.signal);
      if (mine.signal.aborted) return;
      if (step && shown.current) advance();
      start(got, at);
    } catch (e) {
      if (mine.signal.aborted) return;
      const kind = (e as Error)?.name;
      setProblem(
        !own
          ? 'The sample drawings could not be loaded. Check the connection and try again.'
          : e instanceof NothingToRead
            ? 'There is no readable text on these sheets, so there is nothing to follow. PlanGraph reads drawings exported from a CAD or BIM program. It cannot read scans, or drawings whose lettering was turned into lines.'
            : kind === 'PasswordException'
              ? 'This PDF is locked with a password, so it cannot be read here.'
              : 'This file could not be opened as a PDF.',
      );
    } finally {
      if (loading.current === mine) {
        loading.current = null;
        setBusy(null);
      }
    }
  }, [start]);

  const pick = useCallback((s: Sample, at?: string | Place, step = true) => load(s.name, false, (signal) => loadSample(s, signal), at, step), [load]);

  const openFile = useCallback((file: File, known?: string, at?: Place) => {
    const id = known ?? `file-${files.current.size + 1}`;
    files.current.set(id, file);
    return load(file.name, true, (signal) => readFile(file, id, signal, (done, total) => setBusy({ name: file.name, done, total, own: true })), at, known === undefined);
  }, [load]);

  // A set is let go when another one takes its place.
  useEffect(() => {
    shown.current = set;
    return () => void set?.doc.loadingTask.destroy();
  }, [set]);

  useEffect(() => {
    if (!set) return;
    const url = set.sample ? `#/${set.sample.id}/${encodeURIComponent(nameOf(place.page))}` : window.location.pathname + window.location.search;
    remember({ set: set.key, place }, url);
    document.title = `${nameOf(place.page)}, ${set.name}, PlanGraph`;
  }, [set, place, nameOf]);

  /** Goes to a step of the history, or to whatever the address says when the step was typed by hand. */
  const visit = useCallback((entry: Entry | null) => {
    if (entry?.place) {
      const sample = SAMPLES.find((s) => s.id === entry.set), file = files.current.get(entry.set);
      if (shown.current?.key === entry.set) {
        loading.current?.abort();
        setBusy(null);
        go(entry.place);
        return;
      }
      if (sample) return void pick(sample, entry.place, false);
      if (file) return void openFile(file, entry.set, entry.place);
    }
    const { sample, sheet } = address();
    const there = shown.current?.key === sample.id && sheet && shown.current.graph.sheets.find((x) => x.number && sheetKey(x.number) === sheetKey(sheet));
    if (there) go(whole(there.page));
    else if (shown.current?.key !== sample.id) void pick(sample, sheet, false);
  }, [go, pick, openFile]);

  useEffect(() => {
    visit(window.history.state as Entry | null);
    const onPop = (e: PopStateEvent) => visit(e.state as Entry | null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [visit]);

  const step = useCallback((d: number) => {
    const i = sheets.findIndex((s) => s.page === place.page);
    const next = sheets[i + d];
    if (next) go(whole(next.page, place.from));
  }, [sheets, place, go]);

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

  const onAnchor = useCallback((a: Anchor | null, kept = false) => {
    window.clearTimeout(closing.current);
    // A short wait, so passing over a reference on the way to another does not flash a card.
    closing.current = window.setTimeout(() => setAnchor((now) => (kept && now?.held ? now : a)), a ? (a.held ? 0 : 90) : 60);
  }, []);

  const label = useCallback((c: Callout) => {
    const to = c.detail ? `Detail ${c.detail} on ${c.sheet}` : `Sheet ${c.sheet}`;
    if (c.status === 'found') return `${to}${c.target?.name ? `, ${c.target.name}` : ''}`;
    return `${to}, ${graph && verdict(graph, c) === 'dead' ? 'not there' : 'could not be checked'}`;
  }, [graph]);

  /** A page without a number is called by its place in the file, and starts a line with a capital. */
  const titleOf = (page: number) => nameOf(page).replace(/^page/, 'Page');
  const read = graph?.callouts.length ?? 0;
  const source = set?.sample && <p className="source">Source <a href={set.sample.sourceUrl}>{set.sample.source}</a></p>;
  const sheetList = (
    <ul className="names">
      {sheets.map((s) => {
        const n = perPage.get(s.page);
        return (
          <li key={s.page}>
            <button type="button" aria-current={s.page === place.page ? 'page' : undefined} onClick={() => go(whole(s.page, place.from))}>
              <b>{titleOf(s.page)}</b>
              <span>{longName(s.page)}</span>
              {n && <em className={n.dead ? 'dead' : ''} title={n.dead ? `${n.dead} of ${plural(n.all, 'reference')} lead nowhere` : plural(n.all, 'reference')}>{n.dead || n.all}</em>}
            </button>
          </li>
        );
      })}
    </ul>
  );
  const drawn = [...(graph?.silent ? [`on ${plural(graph.silent, 'sheet')}`] : []), ...((graph?.blank ?? 0) > 2 ? [`in ${graph!.blank} markers`] : [])];
  const via = place.via;

  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault();
        if (!e.dataTransfer.types.includes('Files')) return;
        setOver(true);
        // Browsers keep sending this while a file is held over the page, and disagree on how they say that it left.
        window.clearTimeout(leaving.current);
        leaving.current = window.setTimeout(() => setOver(false), 600);
      }}
      onDrop={(e) => {
        e.preventDefault();
        window.clearTimeout(leaving.current);
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) void openFile(f);
      }}
    >
      <header className="top">
        <a className="brand" href="./" aria-label="PlanGraph, start again">
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11.5" /><path d="M2.5 14h23" /></svg>
          <span><b>PlanGraph</b><i>Follow the references in a drawing set</i></span>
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
        <main className="work">
          <section className="sheets" aria-label="Sheets">
            <h2>Sheets</h2>
            {sheetList}
            {source}
          </section>

          <section className="stage" aria-label={`Sheet ${nameOf(place.page)}`}>
            <Viewer ref={viewer} set={set} page={place.page} focus={{ area: place.area, mark: place.mark, key }} active={place.active} callouts={here} label={label} onOpen={(c) => (c.target ? follow(c) : undefined)} onAnchor={onAnchor} />
            <div className="where">
              <button type="button" onClick={() => step(-1)} aria-label="Previous sheet">‹</button>
              <p><b>{titleOf(place.page)}</b> <span>{longName(place.page)}</span></p>
              <button type="button" onClick={() => step(1)} aria-label="Next sheet">›</button>
            </div>
            {place.from !== null && (
              <div className={`came ${via && via.status !== 'found' ? 'dead' : ''}`} role="status">
                <button type="button" onClick={back}>← Back to {nameOf(place.from)}</button>
                {via && <p>{via.status === 'found' ? <>{via.detail ? `Detail ${via.detail}` : `Sheet ${nameOf(place.page)}`} <span>{via.target?.name}</span></> : <>{verdict(graph, via) === 'dead' ? `No detail ${via.detail} here.` : `Detail ${via.detail} was not found here.`} <span>{whyNot(graph, via)}</span></>}</p>}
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
              <h1>
                {count.dead > 0 ? <><b>{count.dead}</b> {count.dead === 1 ? 'reference leads' : 'references lead'} nowhere</>
                  : read === 0 ? 'No references found'
                  : graph.part ? 'This is part of a larger set'
                  : count.unsure > 0 ? 'No dead ends for certain'
                  : read === 1 ? 'The one reference read leads somewhere' : `No dead ends among the ${read} references read`}
              </h1>
              <p>
                {read === 0
                  ? 'PlanGraph looks for a sheet number in the same corner of every sheet, and for notes and markers that name one.'
                  : `${plural(read, 'reference')} read on ${plural(drawings.size, 'sheet')}${set.took ? `${set.took >= 100 ? ` in ${(set.took / 1000).toFixed(1)} seconds` : ''}, in your browser` : ''}.`}
                {count.unsure > 0 && ` ${count.unsure} could not be checked.`}
                {drawn.length > 0 && ` The lettering ${join(drawn)} is drawn as lines, which cannot be read.`}
                {graph.unread > graph.silent && ` ${plural(graph.unread - graph.silent, 'sheet')} ${graph.unread - graph.silent === 1 ? 'has' : 'have'} no number that can be read.`}
              </p>
            </div>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'dead'} onClick={() => setTab('dead')}>{dead.length === 0 && unsure.length > 0 ? 'To check' : 'Lead nowhere'}</button>
              <button type="button" role="tab" aria-selected={tab === 'here'} onClick={() => setTab('here')}>On {nameOf(place.page)}</button>
              <button type="button" role="tab" className="phone" aria-selected={tab === 'sheets'} onClick={() => setTab('sheets')}>Sheets</button>
            </div>
            <div className="list" role="tabpanel">
              {tab === 'dead' && (dead.length + unsure.length === 0 ? <p className="none">{read ? 'What was read points to details and sheets that are in this file. A reference that was not read is not counted.' : ''}</p> : [...dead, ...unsure].map((g, i) => (
                <article key={g.key} className={`${g.places.some((p) => p.callout.id === place.active) ? 'on' : ''} ${i >= dead.length ? 'unsure' : ''}`}>
                  <h3>{g.details.length ? `Detail${g.details.length > 1 ? 's' : ''} ${g.details.join(' and ')} on ${g.sheet}` : `Sheet ${g.sheet}`}</h3>
                  {g.marker ? <p className="marker">Marker {g.printed}</p> : <blockquote>{g.printed}</blockquote>}
                  <p>{g.why}</p>
                  <div className="places"><span>Printed on</span>{g.places.map((p) => <button key={p.page} type="button" aria-pressed={p.page === place.page && p.callout.id === place.active} onClick={() => showNote(p.callout)}>{nameOf(p.page)}</button>)}</div>
                </article>
              )))}
              {tab === 'sheets' && <>{sheetList}{source}</>}
              {tab === 'here' && (here.length === 0 ? <p className="none">Nothing on this sheet names another sheet.</p> : (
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
        <main className="blank" />
      )}

      {anchor && set && <Peek set={set} anchor={anchor} onOpen={() => follow(anchor.callout)} onClose={() => setAnchor(null)} />}
      {busy && (
        <div className={busy.own ? 'cover' : 'cover soon'} role="status">
          <div className="sheetcard">
            <h2>{busy.name}</h2>
            <p>{busy.total ? `Reading sheet ${busy.done} of ${busy.total}` : busy.own ? 'Opening the file' : 'Loading the drawings'}</p>
            <div className="bar"><i style={{ width: `${busy.total ? (100 * busy.done) / busy.total : 4}%` }} /></div>
            {busy.own && <p className="quiet">The file stays in your browser.</p>}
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
