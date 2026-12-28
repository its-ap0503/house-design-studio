import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Dices, Search, Star, X } from 'lucide-react';
import { ANY, SIZES, TIER_LABELS, type Wish, features, findDesigns, isAny, loadDesigns, styleOptions } from '@/design/library';
import type { Design } from '@/design/generate';
import { facadeStyle, facadeVariant, interiorStyle } from '@/catalog/styles';
import { getState, setPrefs, useStore } from '@/store/store';
import { DesignSheet } from './DesignSheet';
import { Seg, Select } from './kit';
import { designPicture, swatchStyle } from './pictures';

const STEP = 72;
/** Search and place in the list last through a visit to the drawing board. */
const kept: { wish: Wish; open: string | null; shown: number; top: number } = { wish: ANY, open: null, shown: STEP, top: 0 };

export const count = (n: number): string => n.toLocaleString('en-IN');

export function toggleSaved(id: string): void {
  const { saved } = getState().prefs;
  setPrefs({ saved: saved.includes(id) ? saved.filter((x) => x !== id) : [id, ...saved] });
}

/** Everything the library holds, with ways to find the right house in it. */
export function Gallery() {
  const [all, setAll] = useState<Design[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [wish, setWish] = useState(kept.wish);
  const [open, setOpen] = useState<string | null>(kept.open);
  const [shown, setShown] = useState(kept.shown);
  const saved = useStore((s) => s.prefs.saved);
  const wanted = useDeferredValue(wish);
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => void loadDesigns().then(setAll, () => setFailed(true)), []);

  const list = useMemo(() => (all ? findDesigns(all, wanted, saved) : []), [all, wanted, wanted.saved ? saved : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const tags = useMemo(() => (all ? features(all) : []), [all]);
  const set = (w: Partial<Wish>): void => {
    kept.wish = { ...kept.wish, ...w };
    kept.shown = STEP;
    setWish(kept.wish);
    setShown(STEP);
    scroller.current?.scrollTo({ top: 0 });
  };
  const show = (id: string | null): void => {
    kept.open = id;
    setOpen(id);
  };

  useEffect(() => {
    const el = scroller.current;
    if (all && el) el.scrollTop = kept.top;
  }, [all]);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const watch = new IntersectionObserver((e) => {
      if (e.some((x) => x.isIntersecting)) setShown((n) => (kept.shown = n + STEP));
    }, { root: scroller.current, rootMargin: '900px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [list, shown]);

  const design = open ? all?.find((d) => d.id === open) : undefined;
  const totals = useMemo(() => {
    const n = { modest: 0, medium: 0, luxury: 0 };
    for (const d of all ?? []) n[d.tier]++;
    return n;
  }, [all]);

  return (
    <section className="start-main" aria-label="Design ideas">
      <header className="find" inert={!!design}>
        <div className="find-line">
          <h1>Design ideas</h1>
          <span className="note">{all ? `${count(all.length)} furnished homes. Open one and change anything in it.` : ' '}</span>
          <span style={{ flex: 1 }} />
          <label className="field find-text"><Search size={15} /><input type="search" aria-label="Search designs" placeholder="Search: brick 3 bed courtyard" value={wish.text} onChange={(e) => set({ text: e.target.value })} /></label>
          <button type="button" className="btn" disabled={!list.length} onClick={() => show(list[Math.floor(Math.random() * list.length)]!.id)}><Dices size={16} />Surprise me</button>
        </div>
        <div className="find-line wraps">
          <Seg value={wish.tier} onChange={(tier) => set({ tier })} options={[{ value: 'all', label: 'All' }, ...(['modest', 'medium', 'luxury'] as const).map((t) => ({ value: t, label: <>{TIER_LABELS[t]} <small>{count(totals[t])}</small></> }))]} />
          <Select label="Bedrooms" value={String(wish.beds)} onChange={(v) => set({ beds: Number(v) })} options={[['0', 'Any bedrooms'], ['1', '1 bedroom'], ['2', '2 bedrooms'], ['3', '3 bedrooms'], ['4', '4 bedrooms'], ['5', '5 or more']]} />
          <Select label="Floors" value={String(wish.floors)} onChange={(v) => set({ floors: Number(v) })} options={[['0', 'Any floors'], ['1', '1 floor'], ['2', '2 floors'], ['3', '3 or more']]} />
          <Select label="Size" value={wish.size} onChange={(size) => set({ size })} options={[['', 'Any size'], ...SIZES.map((s) => [s.id, s.label] as [string, string])]} />
          <Select label="Outside style" value={wish.facade} onChange={(facade) => set({ facade })} options={[['', 'Any outside'], ...styleOptions('facade', 'all')[0]!.items]} />
          <Select label="Inside style" value={wish.interior} onChange={(interior) => set({ interior })} options={[['', 'Any inside'], ...styleOptions('interior', 'all')[0]!.items]} />
          <span style={{ flex: 1 }} />
          <ArrowDownUp size={14} style={{ color: 'var(--ink-3)', flex: 'none' }} />
          <Select label="Order" value={wish.sort} onChange={(sort) => set({ sort })} options={[['mixed', 'Mixed'], ['small', 'Smallest first'], ['large', 'Largest first'], ['name', 'By name']]} />
        </div>
        <div className="find-line tags">
          <button type="button" className="chip" aria-pressed={wish.saved} onClick={() => set({ saved: !wish.saved })}><Star size={12} fill={wish.saved ? 'currentColor' : 'none'} /> Starred{saved.length ? ` ${saved.length}` : ''}</button>
          {tags.map((t) => <button key={t} type="button" className="chip" aria-pressed={wish.has.includes(t)} onClick={() => set({ has: wish.has.includes(t) ? wish.has.filter((x) => x !== t) : [...wish.has, t] })}>{t}</button>)}
        </div>
      </header>
      <div className="scroll" ref={scroller} inert={!!design} onScroll={(e) => { kept.top = e.currentTarget.scrollTop; }}>
        {!isAny(wanted) && all && (
          <p className="found">
            {list.length === 1 ? '1 design' : `${count(list.length)} designs`}
            <button type="button" className="link" onClick={() => set({ ...ANY, sort: wish.sort })}><X size={13} />Clear the search</button>
          </p>
        )}
        {all && !list.length && <p className="empty">{wish.saved && !saved.length ? 'Star a design and you will find it here.' : 'No design has all of this. Take away one of the choices.'}</p>}
        {failed && <p className="empty" role="alert">The designs could not be read. Installing the app again puts them back.</p>}
        <div className="cards">
          {list.slice(0, shown).map((d) => <Card key={d.id} design={d} saved={saved.includes(d.id)} onOpen={show} />)}
        </div>
        {shown < list.length && <div ref={end} style={{ height: 1 }} />}
      </div>
      {design && all && <DesignSheet key="sheet" design={design} all={all} list={list} onShow={show} onLike={(d) => { show(null); set({ ...ANY, facade: d.facade }); }} />}
    </section>
  );
}

export const facts = (d: Design): string => `${d.beds} bed · ${d.floors === 1 ? '1 floor' : `${d.floors} floors`} · ${count(d.area)} m²`;

/** The picture of a design. Its colours stand in for it while the picture is missing. */
export function DesignPicture({ design, eager }: { design: Design; eager?: boolean }) {
  const [gone, setGone] = useState(false);
  useEffect(() => setGone(false), [design.id]);
  if (gone) {
    const { facade } = facadeVariant(facadeStyle(design.facade)!, design.scheme);
    return <span className="stand-in">{[facade.wall, facade.accent, facade.plinth, facade.frame, facade.door].map((r, i) => <i key={i} style={{ ...swatchStyle(r), flex: i ? 1 : 3 }} />)}</span>;
  }
  return <img src={designPicture(design.id)} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} onError={() => setGone(true)} />;
}

const Card = memo(function Card({ design: d, saved, onOpen }: { design: Design; saved: boolean; onOpen: (id: string) => void }) {
  return (
    <article className="card">
      <button type="button" className="card-main" onClick={() => onOpen(d.id)}>
        <span className="shot"><DesignPicture design={d} /></span>
        <b>{d.name}</b>
        <span>{facts(d)}</span>
        <span className="styles">{facadeStyle(d.facade)!.name}, {interiorStyle(d.interior)!.name}</span>
      </button>
      <button type="button" className={`star ${saved ? 'on' : ''}`} aria-pressed={saved} aria-label={saved ? `Take the star off ${d.name}` : `Star ${d.name}`} onClick={() => toggleSaved(d.id)}><Star size={16} fill={saved ? 'currentColor' : 'none'} /></button>
    </article>
  );
});
