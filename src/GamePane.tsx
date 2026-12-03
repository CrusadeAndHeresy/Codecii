// The Game tab: two players share lists and a mission by QR code, or the host runs the whole game on one device.
// A short code lets the QR stay small: the pack waits briefly on the server and is removed when the game ends.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { db } from './db';
import type { Entity, Source } from './model';
import type { EditionIndex } from './search';
import { groupByRole, makeLookup, unitPoints, type Army } from './army';
import { UnitCard } from './ArmyPane';
import { QrCode, Scanner } from './Qr';
import { booksFor, checkBooks, decodePack, encodePack, expired, mergeBooks, trimArmy, type GamePack, type ListPack } from './pack';
import { scrollToTop } from './scroll';
import { GAME_MINUTES, LIST_MINUTES, dropShare, getShare, isShort, putShare, replyShare, takeReply } from './shares';
import MissionPicker from './MissionPicker';
import MissionBody from './MissionBody';
import MapSection from './MapSection';
import { useKept } from './useKept';
import OpponentList, { armySummary } from './OpponentList';
import { findMap, missionTree } from './missions';

type View = 'home' | 'share' | 'host' | 'join';
type Mode = '' | 'join' | 'app' | 'solo'; // how the opponent takes part: scans the game code and sends their army, a list they already shared, or this phone only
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
  const [theirs, setTheirs] = useKept<ListPack | undefined>('game.theirs', undefined);
  const [mode, setMode] = useKept<Mode>('game.mode', '');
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
  const go = (v: View) => { setView(v); setMsg(''); setCode(''); setTheirs(undefined); setMode(v === 'host' ? 'join' : ''); setOpponent(undefined); scrollToTop(); };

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

  // The guest picks an army and sends it back to the host.
  const sendArmy = (id: string) => guard(async () => {
    const a = armies.find((x) => x.id === id);
    if (!a || !game?.shareCode) throw new Error('This game can’t take an army from here. Ask the host to make a new game.');
    const mine = trimArmy(a);
    const books = needed(a);
    await replyShare(game.shareCode, await encodePack({ v: 1, type: 'list', editionId, books, army: mine }));
    const g2: Game = { ...game, guest: mine, books: mergeBooks(game.books, books) };
    await db.meta.put({ key: KEY, value: g2 });
    setGame(g2);
  });

  const share = (id: string) => guard(async () => {
    setMine(id); setCode('');
    const a = armies.find((x) => x.id === id);
    if (a) {
      const long = await encodePack({ v: 1, type: 'list', editionId, books: needed(a), army: trimArmy(a) });
      setCode((await putShare(long, LIST_MINUTES)) ?? long);
    }
  });
  const scanned = (want: 'list' | 'game') => (text: string) => guard(async () => {
    const short = isShort(text) ? text.trim().toUpperCase().replace(/^CDC2\./i, 'CDC2.') : undefined;
    const p = await decodePack(short ? await getShare(short) : text);
    if (p.type !== want) throw new Error(want === 'list' ? 'That is a game code. Scan your opponent’s list code.' : 'That is a list code. Scan the host’s game code.');
    if (p.editionId !== editionId) throw new Error('That code is for a different game or edition. Switch edition at the top, or import it first.');
    if (p.type === 'list') { setTheirs(p); setMode('app'); }
    else {
      if (expired(p)) throw new Error('That game code is more than a day old. Ask the host to make a new one.');
      await keep({ ...p, shareCode: short, joined: true });
    }
  });
  const solo = mode === 'solo';
  const inviting = mode === 'join';
  const ready = !!mine && (solo || inviting || (mode === 'app' && !!theirs));
  const make = () => guard(async () => {
    const a = armies.find((x) => x.id === mine);
    if (!a || !ready) return;
    const guest = solo ? opponent && trimArmy(opponent) : theirs?.army;
    const m = index.rules.get(mission);
    const mp = m && map ? findMap(index.rules.values(), map) : undefined;
    const g: Game = {
      v: 1, type: 'game', editionId, createdAt: Date.now(),
      books: mergeBooks(needed(a, m?.id), mp ? booksFor(Object.keys(index.bookPages.get(mp.id) ?? {}), sources) : [], solo ? (guest ? needed(guest) : []) : (theirs?.books ?? [])),
      mission: m && { ruleId: m.id, name: m.name }, map: mp && { ruleId: mp.id, name: mp.name }, variant: m?.mission?.variants?.includes(variant) ? variant : undefined,
      host: trimArmy(a), guest, solo: solo || undefined,
    };
    if (inviting) {
      const code = await putShare(await encodePack(g), GAME_MINUTES);
      if (!code) throw new Error('Inviting an opponent needs a connection. Connect and try again, or choose This device.');
      g.shareCode = code; g.waiting = true;
    } else if (!solo && guest) g.shareCode = await putShare(await encodePack({ ...g, guest } as GamePack), GAME_MINUTES);
    await keep(g, !solo);
  });

  const pickArmy = (value: string, onChange: (id: string) => void) => (
    <label className="field">Your army
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {armies.map((a) => <option key={a.id} value={a.id}>{armySummary(a)}</option>)}
      </select>
    </label>
  );
  const back = <button className="back" onClick={() => go('home')}>‹ Game</button>;
  const note = msg && <div className="note" role="alert">{msg}</div>;

  if (view === 'share') return (
    <div className="pad game">{top(<>{back}<h2>Share my list</h2></>)}
      {armies.length ? pickArmy(mine, share) : <p className="muted">Read a list on the Army tab first.</p>}
      {note}
      {code && <><p>Show this to the host.</p><QrCode code={code} /></>}
    </div>
  );

  if (view === 'host') {
    // Side by side: armies on the left, the mission on the right, the same as once the game is running.
    const missionStep = (
      <>
        <h3>{wide ? 'Mission' : '1. Mission'}</h3>
        <MissionPicker tree={tree} value={mission} onChange={setMission} map={map} onMap={setMap} variant={variant} onVariant={setVariant} index={index} open={open} />
      </>
    );
    return (
      <div className="pad game">{top(<>{back}<h2>Host a game</h2></>)}
        {!wide && missionStep}
        <h3>{wide ? 'Armies' : '2. Armies'}</h3>
        {armies.length ? pickArmy(mine, setMine) : <p className="muted">Read a list on the Army tab first.</p>}
        <div className="fieldlabel">Opponent’s army</div>
        <div className="bgrid">
          <button className={`small-btn${mode !== 'solo' ? ' on' : ''}`} aria-pressed={mode !== 'solo'} onClick={() => { setMode(theirs ? 'app' : 'join'); setMsg(''); }}>Opponent scans QR</button>
          <button className={`small-btn${solo ? ' on' : ''}`} aria-pressed={solo} onClick={() => { setMode('solo'); setMsg(''); }}>This device</button>
        </div>
        {inviting && <p className="muted small">Make the game and show the game code. Your opponent scans it with <b>Game › Join</b>, picks their army on their own device, and it appears here.</p>}
        {inviting && (
          <details className="dd">
            <summary>They already shared a list? Scan it instead</summary>
            <div className="ddbody"><Scanner label="Scan opponent’s list" onCode={scanned('list')} /></div>
          </details>
        )}
        {mode === 'app' && theirs && <div className="note">{armySummary(theirs.army)} <button className="small-btn" onClick={() => { setTheirs(undefined); setMode('join'); }}>Remove</button></div>}
        {mode === 'app' && theirs && checkBooks(theirs.books, sources).map((w) => <div className="note" key={w}>{w}</div>)}
        {solo && <OpponentList value={opponent} onChange={setOpponent} armies={armies} editionId={editionId} ents={ents} index={index} />}
        {note}
        <button className="primary" disabled={!ready} onClick={make}>{solo ? (opponent ? 'Start game' : 'Start without their list') : inviting ? 'Make game and show code' : 'Lock lists and make game'}</button>
        {wide && right(missionStep)}
      </div>
    );
  }

  if (view === 'join') return (
    <div className="pad game">{top(<>{back}<h2>Join a game</h2></>)}
      <p className="muted">Scan the host’s game code.</p>
      <Scanner label="Scan game code" onCode={scanned('game')} />
      {note}
    </div>
  );

  return (
    <div className="pad game">
      {top(<>
        <h2>Game</h2>
        <div className="bgrid">
          <button className="small-btn" onClick={() => go('share')}>Share my list</button>
          <button className="small-btn" onClick={() => go('host')}>Host</button>
          <button className="small-btn" onClick={() => go('join')}>Join</button>
        </div>
      </>)}
      {game
        ? <GameView key={game.createdAt} right={right} armies={armies} onSend={sendArmy} notice={notice} msg={msg} wide={!!wide} showCode={fresh} game={game} ents={ents} sources={sources} index={index} open={open}
            onEnd={async () => { if (confirm('End this game? It is cleared from this phone and its game code stops working.')) { await dropShare(game.shareCode); await db.meta.delete(KEY); setGame(undefined); } }} />
        : <p className="muted">One player shares their list, the other hosts. The host then shows a game code for the first player to scan. If your opponent doesn’t have Codecii, host and run it all on this device.</p>}
    </div>
  );
}

function GameView({ game, ents, sources, index, open, onEnd, showCode, right, wide, armies, onSend, notice, msg }: {
  armies: Army[]; onSend: (id: string) => void; notice: string; msg: string;
  right: (n: ReactNode) => ReactNode; wide: boolean; showCode: boolean; game: Game; ents: Map<string, Entity>; sources: Source[]; index: EditionIndex; open: (n: string) => void; onEnd: () => void;
}) {
  const [side, setSide] = useState<'host' | 'guest'>(game.joined ? 'guest' : 'host'); // a joining player sees their own army first
  const [show, setShow] = useState(showCode);
  const [pick, setPick] = useState('');
  const wasWaiting = useRef(!!game.waiting);
  useEffect(() => { if (wasWaiting.current && !game.waiting) setShow(false); wasWaiting.current = !!game.waiting; }, [game.waiting]); // their army arrived: the code is done with
  const [code, setCode] = useState('');
  useEffect(() => {
    if (game.solo) return;
    if (game.shareCode) { setCode(game.shareCode); return; }
    if (!game.guest) return;
    void encodePack({ ...game, guest: game.guest }).then(setCode); // no short code (offline when made): the long one still works
  }, [game]);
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
          <h3>Maps</h3>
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
  const choosing = !!game.joined && !game.guest && !game.solo;
  const status = (
    <>
      {warnings.map((w) => <div className="note" key={w}>{w}</div>)}
      {notice && <div className="note" role="alert">{notice}</div>}
      {choosing && (
        <section className="gamecode">
          <h3>Your army</h3>
          <p>Pick the army you are playing and send it to the host. They see it straight away.</p>
          {armies.length
            ? <label className="field">Army
                <select value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Choose…</option>
                  {armies.map((a) => <option key={a.id} value={a.id}>{armySummary(a)}</option>)}
                </select>
              </label>
            : <p className="muted">Read a list on the Army tab first.</p>}
          {msg && <div className="note" role="alert">{msg}</div>}
          <button className="primary" disabled={!pick} onClick={() => onSend(pick)}>Send to host</button>
        </section>
      )}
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
          <button key={s} className={`small-btn${side === s ? ' on' : ''}`} onClick={() => setSide(s)}>{game[s] ? `${game[s].name} · ${points(game[s])} pts` : game.waiting ? 'Opponent · waiting…' : choosing ? 'You · pick an army' : 'Opponent · no list'}</button>
        ))}
      </div>
      {wide && status}
      {!army && !game.waiting && !choosing && <p className="muted">No list for your opponent. You still have the mission and your army.</p>}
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
