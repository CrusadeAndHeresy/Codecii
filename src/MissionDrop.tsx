// A mission or map entry that opens in place. Nothing navigates away.
import { useEffect, useState } from 'react';
import { db } from './db';
import type { LibImage } from './model';
import type { EditionIndex } from './search';
import { RuleBody } from './RuleDrops';
import MissionBody from './MissionBody';

export function usePics(ruleId: string, wanted: boolean) {
  const [pics, setPics] = useState<LibImage[]>([]);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    (async () => {
      const prints = await db.printings.where('ruleId').equals(ruleId).toArray();
      const found = await db.images.bulkGet([...new Set(prints.flatMap((p) => p.imageIds ?? []))]);
      if (live) setPics([...new Map(found.filter((x): x is LibImage => !!x).map((x) => [x.data, x])).values()]);
    })();
    return () => { live = false; };
  }, [ruleId, wanted]);
  return pics;
}

export function Pics({ pics }: { pics: LibImage[] }) {
  return (
    <>
      {pics.map((im) => (
        <figure className="map" key={im.id}>
          <img src={`data:${im.mimeType};base64,${im.data}`} alt={im.caption} />
          <figcaption className="muted small">{im.caption}</figcaption>
        </figure>
      ))}
    </>
  );
}

// `mission`: show it in sections, without pictures (its maps are in the Maps section).
export default function MissionDrop({ ruleId, name, index, open, mission = false, startOpen = false }: { ruleId: string; name: string; index: EditionIndex; open: (nav: string) => void; mission?: boolean; startOpen?: boolean }) {
  const [opened, setOpened] = useState(startOpen);
  const pics = usePics(ruleId, opened && !mission);
  return (
    <details className="dd" open={startOpen} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true); }}>
      <summary><span>{name}</span></summary>
      <div className="ddbody">
        {opened && (mission
          ? <MissionBody ruleId={ruleId} index={index} open={open} />
          : (
            <>
              <Pics pics={pics} />
              <RuleBody ruleId={ruleId} index={index} open={open} />
            </>
          ))}
      </div>
    </details>
  );
}
