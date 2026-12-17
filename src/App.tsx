import { SHARED_EVENT } from './shared';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { db } from './db';
import type { Edition, GameSystem } from './model';
import { buildEditionIndex, type EditionIndex } from './search';
import { pruneLog } from './store';
import type { TrayRef } from './views';
import ArmyPane from './ArmyPane';
import GamePane from './GamePane';
import { scrollToTop, rememberScroll, restoreScroll } from './scroll';
import { hideSplash } from './splash';
import { keepStorage } from './backup';
import { pref, type Nav, type Pin } from './common';
import ReleaseNotice from './ReleaseNotice';
import { SearchPane } from './SearchPane';
import { RuleCard } from './RuleCard';
import { EntityCard } from './EntityCard';
import { ComboView } from './ComboView';
import { LibraryPane } from './LibraryPane';
import { AboutPane } from './AboutPane';
// Owner only; its code loads when it is opened, so nobody else downloads it.
const AddBook = lazy(() => import('./AddBook'));

type Tab = 'army' | 'game' | 'search' | 'library' | 'about' | 'addbook';
// Navigation (see Nav): "r:<ruleId>", "e:<entityId>", "c:tray" (rules together from the tray), "c:<TrayRef>" (one item's rules together)


export default function App() {
  const [tab, setTab] = useState<Tab>('army');
  const [openCats, setOpenCats] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [systems, setSystems] = useState<GameSystem[]>([]);
  const [editions, setEditions] = useState<Edition[]>([]);
  const [editionId, setEditionId] = useState<string | undefined>(pref.get('edition'));
  const [index, setIndex] = useState<EditionIndex>();
  const [bookPick, setBookPick] = useState<string | undefined>(pref.get('book') || undefined);
  const [stack, setStack] = useState<Nav[]>([]);
  // A list shared in from another app goes straight to the Armies screen, which reads it.
  useEffect(() => {
    const on = () => { setTab('army'); setStack([]); };
    window.addEventListener(SHARED_EVENT, on);
    return () => window.removeEventListener(SHARED_EVENT, on);
  }, []);
  const [tray, setTray] = useState<TrayRef[]>(() => { try { return JSON.parse(pref.get('tray') ?? '[]'); } catch { return []; } });
  const splitRef = useRef<HTMLDivElement>(null);
  const [asideEl, setAsideEl] = useState<HTMLElement | null>(null);
  const [headEl, setHeadEl] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  // Search and Game read best side by side. Army stays a quick-reference page of dropdowns, so it keeps the whole width.
  const split = wide && (tab === 'search' || tab === 'game');
  const [armyOpen, setArmyOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const bump = () => setVersion((v) => v + 1);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => { pref.set('tray', JSON.stringify(tray)); }, [tray]);
  const [pins, setPins] = useState<Pin[]>(() => { try { return JSON.parse(pref.get('pins') ?? '[]'); } catch { return []; } });
  useEffect(() => { pref.set('pins', JSON.stringify(pins)); }, [pins]);
  const [pinMenu, setPinMenu] = useState(false);
  useEffect(() => { keepStorage(); void pruneLog(db); }, []);
  useEffect(() => { pref.set('book', bookPick ?? ''); }, [bookPick]);

  useEffect(() => {
    (async () => {
      const [s, e] = await Promise.all([db.systems.toArray(), db.editions.toArray()]);
      setSystems(s); setEditions(e); setLoaded(true);
      if (!e.length) setTab('library');
      if (!editionId || !e.some((x) => x.id === editionId)) {
        const latest = [...e].sort((a, b) => (a.name < b.name ? 1 : -1))[0];
        if (latest) setEditionId(latest.id);
        else { setEditionId(undefined); setIndex(undefined); }
      }
    })();
  }, [version]);

  useEffect(() => {
    if (!editionId) return;
    pref.set('edition', editionId);
    buildEditionIndex(db, editionId).then(setIndex);
  }, [editionId, version]);

  const open = useCallback((nav: Nav) => { if (!split) { rememberScroll(); scrollToTop(); } setStack((s) => [...s, nav]); }, [split]);
  const openFresh = (nav: Nav) => { if (!split) { rememberScroll(); scrollToTop(); } setStack([nav]); };
  const back = () => { setStack((s) => s.slice(0, -1)); restoreScroll(); };
  const current = stack[stack.length - 1];
  const edition = editions.find((e) => e.id === editionId);
  const inTray = (ref: TrayRef) => tray.includes(ref);
  const toggleTray = (ref: TrayRef) => setTray((t) => (t.includes(ref) ? t.filter((x) => x !== ref) : [...t, ref]));
  const isPinned = (ref: TrayRef) => pins.some((p) => p.ref === ref);
  const togglePin = (ref: TrayRef, name: string) => setPins((ps) => (ps.some((p) => p.ref === ref) ? ps.filter((p) => p.ref !== ref) : [...ps, { ref, name }]));
  const nav = { open, back: split && stack.length < 2 && tab !== 'game' ? undefined : back, inTray, toggleTray, isPinned, togglePin };

  let detail: JSX.Element | null = null;
  if (current && index) {
    const key = current + version;
    if (current.startsWith('r:')) detail = <RuleCard key={current} ruleId={current.slice(2)} index={index} nav={nav} onChange={bump} />;
    else if (current.startsWith('e:')) detail = <EntityCard key={key} entityId={current.slice(2)} index={index} nav={nav} />;
    else if (current.startsWith('c:')) detail = (
      <ComboView key={key + tray.join()} refs={current === 'c:tray' ? tray : [current.slice(2) as TrayRef]} fromTray={current === 'c:tray'}
        index={index} nav={nav} onClear={() => { setTray([]); back(); }} />
    );
  }

  // The book filter only exists once there is more than one book; a stale pick (book removed) is ignored.
  const hasBooks = !!index && index.books.length > 1;
  const bookId = hasBooks && index!.books.some((b) => b.id === bookPick) ? bookPick : undefined;
  const picked = index?.books.find((b) => b.id === bookId);
  const counts = picked ? { rules: picked.rules, entities: picked.entities } : index ? { rules: index.count, entities: index.entityCount } : undefined;

  const loading = !loaded || (!!editionId && !index && editions.some((x) => x.id === editionId));
  useEffect(() => { if (!loading) hideSplash(); }, [loading]);
  const main = loading ? (
    <div className="loading" role="status"><div className="spin" /><div>Getting your rules ready…</div></div>
  ) : (
    <>
      {tab === 'army' && <ArmyPane index={index} editionId={editionId} open={open} wide={wide} onActive={setArmyOpen} />}
      {tab === 'game' && <GamePane index={index} editionId={editionId} open={open} wide={wide} aside={asideEl} head={headEl} />}
      {tab === 'search' && (
        <SearchPane index={index} editionId={editionId} version={version} onOpen={openFresh} selected={current} openCats={openCats} setOpenCats={setOpenCats}
          bookId={bookId} books={hasBooks ? index!.books : []} setBook={(b) => { setBookPick(b); setOpenCats([]); setStack([]); }} />
      )}
      {tab === 'library' && <LibraryPane onChange={bump} version={version} onDone={(edId) => { setEditionId(edId); bump(); }} onErased={() => { setTray([]); setStack([]); bump(); }}
        onOpen={(edId, n) => { setEditionId(edId); setTab('search'); openFresh(n); }} />}
      {tab === 'about' && <AboutPane onErased={() => { setTray([]); setStack([]); bump(); }} onAddBook={() => setTab('addbook')} />}
      {tab === 'addbook' && <Suspense fallback={<div className="empty">Loading…</div>}><AddBook onBack={() => setTab('about')} onLibraryChange={(edId) => { setEditionId(edId); bump(); }} /></Suspense>}
    </>
  );
  const onRules = tab === 'search' || tab === 'army' || tab === 'game';
  const showDetail = !split && current && onRules;

  // Side by side, the card on the right starts level with the first entry on the left (the first unit group, result or army),
  // not level with the left column's title and buttons above it.
  useLayoutEffect(() => {
    const split = splitRef.current;
    const left = split?.firstElementChild as HTMLElement | undefined;
    if (!split || !left) return;
    const measure = () => {
      const first = left.querySelector<HTMLElement>('.rolehead, ul.results');
      const off = first ? first.getBoundingClientRect().top - left.getBoundingClientRect().top + left.scrollTop + (first.matches('.rolehead') ? first.offsetHeight + 8 : 0) : 0;
      split.style.setProperty('--offset', `${Math.max(0, Math.min(Math.round(off), 360))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(left);
    const mo = new MutationObserver(measure); mo.observe(left, { childList: true, subtree: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [split, tab, loading]);

  return (
    <div className="shell">
    <div className={`scroll${split || (wide && tab === 'army' && armyOpen) ? ' fixed' : ''}`}><div className="app">
      <div className="chrome">
      <header className="top">
        <div className="brandrow">
          <h1 className="wordmark">Codecii</h1>
          <button className={`pins-btn${pins.length ? ' has' : ''}`} aria-label="Pinned rules" aria-expanded={pinMenu} onClick={() => { setPinMenu((m) => !m); setMenu(false); }}>
            📌{pins.length > 0 && <span className="count">{pins.length}</span>}
          </button>
          {pinMenu && (
            <>
              <div className="menu-back" onClick={() => setPinMenu(false)} />
              <ul className="menu pins" aria-label="Pinned">
                {!pins.length && <li className="muted small pin-empty">Nothing pinned yet. Open a rule or unit and tap 📌 Pin to keep it here.</li>}
                {pins.map((p) => (
                  <li key={p.ref} className="pin-row">
                    <button className="pin-go" onClick={() => { setPinMenu(false); if (!onRules) setTab('search'); open(p.ref); }}>{p.name}</button>
                    <button className="chip-x" aria-label={`Unpin ${p.name}`} onClick={() => togglePin(p.ref, p.name)}>×</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <button className="menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => { setMenu((m) => !m); setPinMenu(false); }}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          {menu && (
            <>
              <div className="menu-back" onClick={() => setMenu(false)} />
              <ul className="menu" role="menu">
                {([['army', 'Army'], ['game', 'Game'], ['search', 'Search'], ['library', 'Library & import'], ['about', 'About']] as [Tab, string][]).map(([t, label]) => (
                  <li key={t}><button role="menuitem" className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setMenu(false); setStack([]); }}>{label}</button></li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="top-row">
          <select aria-label="Game system and edition" value={editionId ?? ''} onChange={(e) => { setEditionId(e.target.value); setStack([]); }}>
            {!editions.length && <option value="">No systems yet</option>}
            {systems.map((s) => (
              <optgroup key={s.id} label={s.name}>
                {editions.filter((e) => e.systemId === s.id).map((e) => <option key={e.id} value={e.id}>{s.name} · {e.name}</option>)}
              </optgroup>
            ))}
          </select>
          {counts && <span className="muted small">{counts.rules} rules · {counts.entities} units/gear</span>}
        </div>
      </header>
      <nav className="bgrid topnav" aria-label="Main">
        {(['army', 'game', 'search'] as const).map((t) => (
          <button key={t} className={`navbtn${tab === t ? ' on' : ''}`} aria-current={tab === t ? 'page' : undefined} onClick={() => { setTab(t); setStack([]); }}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TAB_ICONS[t]}</svg>
            <span>{{ search: 'Search', army: 'Army', game: 'Game' }[t]}</span>
          </button>
        ))}
      </nav>
      </div>

      <ReleaseNotice version={version} onLibrary={() => { setTab('library'); setStack([]); }} />
      {split && tab === 'game' && <div className="gamehead pad game" ref={setHeadEl} />}
      {split ? (
        <div className={`split${tab === 'game' ? ' noalign' : ''}`} ref={splitRef}>
          <div className="pane">{main}</div>
          <div className="pane card-pane">
            {tab === 'game' && !current ? <div className="aside pad game" ref={setAsideEl} /> : detail ?? <div className="empty">Pick a rule or unit to read it here.</div>}
          </div>
        </div>
      ) : showDetail ? detail : main}
      {!edition && tab === 'search' && <div className="empty">Import a rules file to get started.</div>}
    </div></div>

      {tray.length > 0 && current !== 'c:tray' && (
        <button className="traybar" onClick={() => { if (!onRules) setTab('search'); open('c:tray'); }}>
          <span>Rules together</span><span className="count">{tray.length}</span><span>›</span>
        </button>
      )}
    </div>
  );
}

const TAB_ICONS = {
  game: <><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  army: <><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" /></>,
};


