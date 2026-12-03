// The Game tab: two players share lists and a mission by QR code, or the host runs the whole game on one device.
// A short code lets the QR stay small: the pack waits briefly on the server and is removed when the game ends.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { db } from './db';
import type { Entity, Source } from './model';
import type { EditionIndex } from './search';
import { groupByRole, makeLookup, unitPoints, type Army } from './army';
import { UnitCard } from './ArmyPane';
import { QrCode, Scanner } from './Qr';
import { booksFor, checkBooks, decodePack, encodePack, expired, mergeBooks, trimArmy, type GamePack } from './pack';
import { scrollToTop } from './scroll';
import { GAME_MINUTES, dropShare, getShare, isShort, putShare, replyShare, takeReply } from './shares';
import MissionPicker from './MissionPicker';
import MissionBody from './MissionBody';
import MapSection from './MapSection';
import { useKept } from './useKept';
import OpponentList, { armySummary, buildOpponent } from './OpponentList';
import { readArmyFiles } from './armyRead';
import { findMap, missionTree } from './missions';

type View = 'home' | 'host' | 'join';
type Mode = '' | 'join' | 'solo'; // how the opponent takes part: on their own device (joins by scanning the game code), or on this device only
// A one-phone game is never turned into a code, and may have no opponent list.
// waiting: the host is waiting for the opponent's army. joined: this phone scanned the host's game code.
type Game = GamePack & { solo?: boolean; shareCode?: string; waiting?: boolean; joined?: boolean };
const KEY = 'game';
const points = (a: Army) => a.units.reduce((t, u) => t + unitPoints(u), 0);

export default function GamePane({ index, editionId, open, wide, aside, head }: {
  index?: EditionIndex; editionId?: string; open: (nav: string) => void; wide?: boolean; aside?: HTMLElement | null; head?: HTMLElement | null;
}) {
  // On a tablet the screen builds left to right: steps and armies on the left, the mission on the right.
  const right = (node: ReactNode) => (wide ? (aside ? createPortal(node, aside) : null) : node);
  // The title row sits above both columns, so the first heading in each starts on the same line.
  const top = (node: ReactNode) => (wide ? (head ? createPortal(node, head) : null) : node);
  const [view, setView] = useKept<View>('game.view', 'home');
  const [armies, setArmies] = useState<Army[]>([]);
  const [ents, setEnts] = useState<Map<string, Entity>>(new Map());
  const [sources, setSources] = useState<Source[]>([]);
  const [game, setGame] = useState<Game>();
  const [mine, setMine] = useKept('game.mine', '');
  const [mode, setMode] = useKept<Mode>('game.mode', '');
  const oppFile = useRef<HTMLInputElement>(null);
  const [opponent, setOpponent] = useKept<Army | undefined>('game.opponent', undefined);
  const [mission, setMission] = useKept('game.mission', '');
  const [map, setMap] = useKept('game.map', '');
  const [variant, setVariant] = useKept('game.variant', '');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [fresh, setFresh] = useState(false); // just hosted: put the game code up straight away

  const load = useCallback(async () => {
    if (!editionId) return;
    const [a, e, s, saved] = await Promise.all([
      db.armies.where('editionId').equals(editionId).reverse().sortBy('updatedAt'),
      db.entities.where('editionId').equals(editionId).toArray(),
      db.sources.where('editionId').equals(editionId).toArray(),
      db.meta.get(KEY),
    ]);
    setArmies(a); setEnts(new Map(e.map((x) => [x.id, x]))); setSources(s);
    const g = saved?.value as Game | undefined;
    if (g && expired(g)) await db.meta.delete(KEY);
    setGame(g && !expired(g) && g.editionId === editionId ? g : undefined);
  }, [editionId]);
  useEffect(() => { void load(); }, [load]);

  // Host waiting for the opponent: ask the server every few seconds whether their army has arrived.
  const [notice, setNotice] = useState('');
  const waitCode = game?.waiting && !game.joined ? game.shareCode : undefined;
  useEffect(() => {
    if (!waitCode || !game) return;
    let live = true, busy = false;
    const check = async () => {
      if (busy) return; busy = true;
      try {
        const text = await takeReply(waitCode);
        if (!text || !live) return;
        const p = await decodePack(text);
        if (p.type !== 'list') return;
        if (p.editionId !== game.editionId) { setNotice('Your opponent sent an army from a different game or edition, so it was ignored.'); return; }
        const g2: Game = { ...game, guest: p.army, books: mergeBooks(game.books, p.books), waiting: false };
        await db.meta.put({ key: KEY, value: g2 });
        if (live) { setNotice(''); setGame(g2); }
      } catch { /* try again on the next tick */ } finally { busy = false; }
    };
    void check();
    const t = window.setInterval(() => { void check(); }, 3000);
    return () => { live = false; window.clearInterval(t); };
  }, [waitCode, game]);

  const tree = useMemo(() => missionTree(index?.rules.values() ?? []), [index]);
  const go = (v: View) => { setView(v); setMsg(''); setCode(''); setMode(v === 'host' ? 'join' : ''); setOpponent(undefined); scrollToTop(); };

  if (!editionId || !index) return <div className="empty">Import a rules file first.</div>;

  // The books an army (and mission) draws on, so the other phone can check it has them.
  const needed = (a: Army, missionId?: string) => {
    const ids = new Set<string>();
    const addEntity = (id?: string) => { const e = id ? ents.get(id) : undefined; if (e) ids.add(e.sourceId); };
    a.units.forEach((u) => { addEntity(u.entityId); u.copies.forEach((c) => c.gear.forEach((g) => addEntity(g.entityId))); });
    if (missionId) Object.keys(index.bookPages.get(missionId) ?? {}).forEach((id) => ids.add(id));
    return booksFor(ids, sources);
  };
  const guard = async (job: () => Promise<void>) => { setMsg(''); try { await job(); } catch (e) { setMsg((e as Error).message || 'Something went wrong.'); } };
  const keep = async (g: Game, hosted = false) => { await db.meta.put({ key: KEY, value: g }); setGame(g); setFresh(hosted); go('home'); };

  // Join: the army is already chosen. Scanning the game code fetches the game, sends the army to the host and starts the game here.
  const join = (text: string) => guard(async () => {
    const a = armies.find((x) => x.id === mine);
    if (!a) throw new Error('Choose your army first.');
    if (!isShort(text)) throw new Error('That isn’t a game code. Scan or type the host’s game code, which starts CDC2.');
    const short = text.trim().toUpperCase().replace(/^CDC2\./i, 'CDC2.');
    const p = await decodePack(await getShare(short));
    if (p.type !== 'game') throw new Error('That is a list code. Scan the host’s game code.');
    if (p.editionId !== editionId) throw new Error('That game is for a different game or edition. Switch edition at the top, or import it first.');
    if (expired(p)) throw new Error('That game code is more than a day old. Ask the host to make a new one.');
    const army = trimArmy(a), books = needed(a);
    await replyShare(short, await encodePack({ v: 1, type: 'list', editionId, books, army }));
    await keep({ ...p, guest: army, books: mergeBooks(p.books, books), shareCode: short, joined: true });
  });
  const solo = mode === 'solo';
  const inviting = mode === 'join';
  // A game can't start until its mission is locked in (unless the library has no missions at all).
  const missionSet = tree.length === 0 || (!!mission && index.rules.has(mission));
  const ready = !!mine && missionSet && (solo || inviting);
  const make = () => guard(async () => {
    const a = armies.find((x) => x.id === mine);
    if (!a || !ready) return;
    const guest = solo && opponent ? trimArmy(opponent) : undefined;
    const m = index.rules.get(mission);
    const mp = m && map ? findMap(index.rules.values(), map) : undefined;
    const g: Game = {
      v: 1, type: 'game', editionId, createdAt: Date.now(),
      books: mergeBooks(needed(a, m?.id), mp ? booksFor(Object.keys(index.bookPages.get(mp.id) ?? {}), sources) : [], guest ? needed(guest) : []),
      mission: m && { ruleId: m.id, name: m.name }, map: mp && { ruleId: mp.id, name: mp.name }, variant: m?.mission?.variants?.includes(variant) ? variant : undefined,
      host: trimArmy(a), guest, solo: solo || undefined,
    };
    if (inviting) {
      const code = await putShare(await encodePack(g), GAME_MINUTES);
      if (!code) throw new Error('Inviting an opponent needs a connection. Connect and try again, or choose Entered here.');
      g.shareCode = code; g.waiting = true;
    }
    await keep(g, !solo);
  });

  const pickArmy = (value: string, onChange: (id: string) => void, label = 'Your army') => (
    <label className="field">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {armies.map((a) => <option key={a.id} value={a.id}>{armySummary(a)}</option>)}
      </select>
    </label>
  );
  const back = <button className="back" onClick={() => go('home')}>‹ Game</button>;
  const note = msg && <div className="note" role="alert">{msg}</div>;

  if (view === 'host') {
    // Side by side: armies on the left, the mission on the right, the same as once the game is running.
    const missionStep = (
      <>
        <h3>{wide ? 'Mission' : '2. Mission'}</h3>
        <MissionPicker tree={tree} value={mission} onChange={setMission} map={map} onMap={setMap} variant={variant} onVariant={setVariant} index={index} open={open} />
      </>
    );
    return (
      <div className="pad game">{top(<>{back}<h2>Host a game</h2></>)}
        <h3>{wide ? 'Armies' : '1. Armies'}</h3>
        {armies.length ? pickArmy(mine, setMine) : <p className="muted">Read a list on the Army tab first.</p>}
        <div className="fieldlabel">Opponent’s army</div>
        <div className="bgrid">
          <button className={`small-btn${inviting ? ' on' : ''}`} aria-pressed={inviting} onClick={() => { setMode('join'); setMsg(''); }}>Scan Codecii Code</button>
          <button className={`small-btn${solo ? ' on' : ''}`} aria-pressed={solo} onClick={() => { setMode('solo'); setMsg(''); oppFile.current?.click(); }}>Upload Here</button>
        </div>
        <input ref={oppFile} type="file" multiple hidden accept="application/pdf,image/*,.txt,text/plain"
          onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void guard(async () => setOpponent(buildOpponent(await readArmyFiles(f, () => {}), editionId, ents, index, f[0].name))); }} />
        {inviting && <p className="muted small">They tap <b>Join</b>, pick their army and scan the code you get below. Their army then appears here.</p>}
        {solo && <p className="muted small">Upload their list, or paste it below.</p>}
        {solo && <OpponentList value={opponent} onChange={setOpponent} armies={armies} editionId={editionId} ents={ents} index={index} />}
        {!wide && missionStep}
        {note}
        {!missionSet && <p className="muted small">Choose a mission to begin.</p>}
        <button className="primary" disabled={!ready} onClick={make}>{solo ? (opponent ? 'Start game' : 'Start without their list') : 'Make game and show code'}</button>
        {wide && right(missionStep)}
      </div>
    );
  }

  if (view === 'join') return (
    <div className="pad game">{top(<>{back}<h2>Join a game</h2></>)}
      <h3>{wide ? 'Your army' : '1. Your army'}</h3>
      {armies.length ? pickArmy(armies.some((a) => a.id === mine) ? mine : '', setMine, 'Army') : <p className="muted">Read a list on the Army tab first.</p>}
      <h3>{wide ? 'Host’s game code' : '2. Host’s game code'}</h3>
      {armies.some((a) => a.id === mine)
        ? <Scanner label="Scan game code to join" onCode={join} />
        : <><p className="muted small">Choose your army first. Scanning the code sends it to the host.</p><button className="primary" disabled>Scan game code to join</button></>}
      {note}
    </div>
  );

  return (
    <div className="pad game">
      {top(<>
        <h2>Game</h2>
        {!game && (   // once a game is running there is nothing to host or join; End game brings the buttons back
          <div className="bgrid">
            <button className="small-btn" onClick={() => go('host')}>Host</button>
            <button className="small-btn" onClick={() => go('join')}>Join</button>
          </div>
        )}
      </>)}
      {game
        ? <GameView key={game.createdAt} right={right} notice={notice} wide={!!wide} showCode={fresh} game={game} ents={ents} sources={sources} index={index} open={open}
            onEnd={async () => { if (confirm('End this game? It is cleared from this phone and its game code stops working.')) { await dropShare(game.shareCode); await db.meta.delete(KEY); setGame(undefined); } }} />
        : <p className="muted">The host picks a mission and their army, then shows a game code. The other player taps Join, picks their army and scans it. Both phones then show the same game. No second device? Host and run it all on this one.</p>}
    </div>
  );
}

function GameView({ game, ents, sources, index, open, onEnd, showCode, right, wide, notice }: {
  notice: string;
  right: (n: ReactNode) => ReactNode; wide: boolean; showCode: boolean; game: Game; ents: Map<string, Entity>; sources: Source[]; index: EditionIndex; open: (n: string) => void; onEnd: () => void;
}) {
  const [side, setSide] = useState<'host' | 'guest'>(game.joined ? 'guest' : 'host'); // a joining player sees their own army first
  const [show, setShow] = useState(showCode);
  const wasWaiting = useRef(!!game.waiting);
  useEffect(() => { if (wasWaiting.current && !game.waiting) setShow(false); wasWaiting.current = !!game.waiting; }, [game.waiting]); // their army arrived: the code is done with
  const [code, setCode] = useState('');
  useEffect(() => {
    if (game.solo) return;
    if (game.shareCode) { setCode(game.shareCode); return; }
    if (!game.guest) return;
    void encodePack({ ...game, guest: game.guest }).then(setCode); // no short code (offline when made): the long one still works
  }, [game]);
  // Side by side, the first army group (e.g. Command) and the Maps heading sit on the same row.
  const alignKey = `${side}|${show}|${notice}|${game.waiting}|${game.mission?.ruleId}`;
  useLayoutEffect(() => {
    if (!wide) return;
    const find = () => ({
      l: document.querySelector<HTMLElement>('.split .pane:first-child .rolehead'),
      r: document.querySelector<HTMLElement>('.aside [data-align="maps"]'),
      aside: document.querySelector<HTMLElement>('.aside'),
    });
    const reset = () => { const { l, r } = find(); if (l) l.style.marginTop = ''; if (r) r.style.marginTop = ''; };
    const align = () => {
      const { l, r } = find();
      if (!l || !r) return;
      reset();
      const d = Math.round(l.getBoundingClientRect().top - r.getBoundingClientRect().top);
      if (d > 0 && d < 160) r.style.marginTop = `calc(1.2rem + ${d}px)`;
      else if (d < 0 && d > -160) l.style.marginTop = `calc(1.2rem + ${-d}px)`;
    };
    align();
    const ro = new ResizeObserver(align);
    const { l, aside } = find();
    if (l?.parentElement) ro.observe(l.parentElement);
    if (aside) ro.observe(aside);
    return () => { ro.disconnect(); reset(); };
  }, [wide, alignKey]);
  const look = useMemo(() => makeLookup([...ents.values()], [...index.rules.values()]), [ents, index]);
  const army = game[side];
  const warnings = checkBooks(game.books, sources);
  const missionBlock = (
    <>
      <h3>Mission</h3>
      {game.mission
        ? index.rules.has(game.mission.ruleId)
          ? <p className="rolled"><b>{game.mission.name}</b>{game.variant ? <span className="muted"> · played as {game.variant}</span> : null}</p>
          : <div className="note">{game.mission.name} isn’t in your library.</div>
        : <p className="muted small">No mission chosen.</p>}
      {game.mission && (
        <>
          <h3 data-align="maps">Maps</h3>
          <MapSection missionId={game.mission.ruleId} index={index} open={open}
            deployment={game.map && index.rules.has(game.map.ruleId) ? { id: game.map.ruleId, name: game.map.name } : undefined} />
          {game.map && !index.rules.has(game.map.ruleId) && <div className="note">{game.map.name} isn’t in your library.</div>}
          {index.rules.has(game.mission.ruleId) && (
            <>
              <h3>Mission details</h3>
              <MissionBody ruleId={game.mission.ruleId} index={index} open={open} />
            </>
          )}
        </>
      )}
    </>
  );
  const status = (
    <>
      {warnings.map((w) => <div className="note" key={w}>{w}</div>)}
      {notice && <div className="note" role="alert">{notice}</div>}
      {game.waiting && <div className="note">Waiting for your opponent’s army…</div>}
      {game.solo
        ? <div className="note">Running on this device only. Pass it across when your opponent needs it.</div>
        : game.joined || game.waiting === false // joined from a scan, or the opponent has already sent their army: no code needed
          ? null
          : show && code
            ? <section className="gamecode">
                <h3>Game code</h3>
                <p>Opponent: open <b>Game</b>, tap <b>Join</b> and scan this.{game.waiting ? ' They pick their army on their own device and it appears here.' : ' You will both have the same mission and lists.'}</p>
                <QrCode code={code} />
                <button className="primary" onClick={() => setShow(false)}>{game.waiting ? 'Hide code' : 'Opponent has it'}</button>
              </section>
            : <button className="primary" onClick={() => setShow(true)}>Show game code to opponent</button>}
    </>
  );
  return (
    <>
      {wide && right(missionBlock)}
      {!wide && status}
      {!wide && missionBlock}
      <h3>Armies</h3>
      <div className="bgrid">
        {(['host', 'guest'] as const).map((s) => (
          <button key={s} className={`small-btn${side === s ? ' on' : ''}`} onClick={() => setSide(s)}>{game[s] ? `${game[s].name} · ${points(game[s])} pts` : game.waiting ? 'Opponent · waiting…' : 'Opponent · no list'}</button>
        ))}
      </div>
      {wide && status}
      {!army && !game.waiting && <p className="muted">No list for your opponent. You still have the mission and your army.</p>}
      {army && groupByRole(army.units, ents).map((g) => (
        <section key={side + g.role}>
          <h3 className="rolehead">{g.role}<span>{g.units.length} · {g.pts} pts</span></h3>
          {g.units.map((u) => (
            <UnitCard key={side + u.id} readOnly unit={u} entity={u.entityId ? ents.get(u.entityId) : undefined} look={look} index={index} open={open}
              edit={false} fold={{ n: 0, folded: true }} onChange={() => {}} />
          ))}
        </section>
      ))}
      <button className="small-btn wide danger endgame" onClick={onEnd}>End game</button>
    </>
  );
}
