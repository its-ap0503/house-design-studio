import { useMemo, useState } from 'react';
import { Copy, ImagePlus, Plus, Search, Trash2 } from 'lucide-react';
import { harmonies } from '@/catalog/colour';
import { CATEGORY_LABELS, MATERIALS, PAINTS, PAINT_FINISHES, type PaintFinish, material, paint, paintFinishLabel } from '@/catalog/materials';
import { newId } from '@/model/ids';
import type { Material, MaterialCategory, MaterialRef, TexturePattern } from '@/model/types';
import { desktop } from '@/store/desktop';
import { edit, getState, useStore } from '@/store/store';
import { Button, IconButton, Num, Row, Section, Select, Slider, Text } from '../kit';
import { swatchStyle, useSwatches } from '../pictures';

type Shelf = MaterialCategory | 'mine' | 'house';

const ORDER: MaterialCategory[] = ['paint', 'wood', 'stone', 'tile', 'fabric', 'wallcovering', 'masonry', 'concrete', 'metal', 'glass', 'roofing', 'ground', 'plastic', 'special'];
const HIDE = new Set(['wall-core', 'flame', 'bulb', 'screen', 'screen-off', 'water']);

function Swatch({ m, on, onPick, onDrag }: { m: Material; on: boolean; onPick: () => void; onDrag?: () => void }) {
  const project = useStore((s) => s.project);
  return <button type="button" className={`swatch ${on ? 'on' : ''}`} style={swatchStyle(m.id, project)} data-tip={m.name} aria-label={m.name} aria-pressed={on} onClick={onPick} onPointerDown={onDrag} />;
}

/** Every finish the project uses, so that the same ones are easy to reach again. */
function used(p: ReturnType<typeof getState>['project']): MaterialRef[] {
  const out = new Map<MaterialRef, number>();
  const add = (r: unknown): void => {
    if (typeof r === 'string' && r && !r.startsWith('facade:') && !HIDE.has(r)) out.set(r, (out.get(r) ?? 0) + 1);
  };
  Object.values(p.facade).forEach(add);
  for (const e of Object.values(p.entities)) {
    if (e.kind === 'room') [e.floor, e.wall, e.ceiling, e.accent, e.dadoMaterial].forEach(add);
    else if (e.kind === 'wall') [e.finishLeft, e.finishRight].forEach(add);
    else if (e.kind === 'item') Object.values(e.materials ?? {}).forEach(add);
    else if ('material' in e) add(e.material);
  }
  return [...out].sort((a, b) => b[1] - a[1]).map(([r]) => r).slice(0, 60);
}

function PaintShelf({ value, pick, drag, query }: { value: MaterialRef; pick: (r: MaterialRef) => void; drag?: (r: MaterialRef) => void; query: string }) {
  const [, hex0, finish0] = value.startsWith('paint:') ? value.split(':') : [];
  const [finish, setFinish] = useState<PaintFinish>((finish0 as PaintFinish) ?? 'matt');
  const hex = hex0 ?? '#e8e2d6';
  const near = useMemo(() => Object.entries(harmonies(hex)), [hex]);
  const names: Record<string, string> = { complement: 'Opposite', neighbour1: 'Neighbour', neighbour2: 'Neighbour', triad1: 'Triad', triad2: 'Triad', tint: 'Lighter', shade: 'Darker', neutral: 'Muted' };
  return (
    <>
      <div style={{ padding: '0 12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="seg wide" role="group" aria-label="Sheen">
          {PAINT_FINISHES.map((f) => (
            <button key={f} type="button" aria-pressed={f === finish} style={{ padding: '3px 4px' }} onClick={() => { setFinish(f); if (hex0) pick(paint(hex, f)); }}>{paintFinishLabel(f)}</button>
          ))}
        </div>
        <Row label="Any colour">
          <div className="field">
            <input type="color" aria-label="Any colour" value={hex} style={{ padding: 2, width: 40, flex: 'none' }} onChange={(e) => pick(paint(e.target.value, finish))} />
            <input aria-label="Colour code" key={hex} defaultValue={hex.toUpperCase()} spellCheck={false} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => { const v = e.target.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{6}$/i.test(v)) pick(paint(v, finish)); }} />
          </div>
        </Row>
      </div>
      {hex0 && !query && (
        <div style={{ padding: '0 12px 12px' }}>
          <p className="note" style={{ marginBottom: 6 }}>Goes well with it</p>
          <div style={{ display: 'flex', gap: 5 }}>
            {near.map(([k, c]) => <button key={k} type="button" className="swatch" style={{ background: c, flex: 1 }} data-tip={`${names[k]}: ${c.toUpperCase()}`} aria-label={names[k]} onClick={() => pick(paint(c, finish))} />)}
          </div>
        </div>
      )}
      {PAINTS.map((g) => {
        const list = g.colours.filter(([n]) => !query || `${n} ${g.family}`.toLowerCase().includes(query));
        return list.length ? (
          <div key={g.family}>
            <p className="note" style={{ padding: '0 12px 5px' }}>{g.family}</p>
            <div className="swatches">{list.map(([n, c]) => <Swatch key={c} m={{ ...material(paint(c, finish)), name: n }} on={paint(c, finish) === value} onPick={() => pick(paint(c, finish))} onDrag={drag && (() => drag(paint(c, finish)))} />)}</div>
          </div>
        ) : null;
      })}
    </>
  );
}

/** Materials to choose from, by kind. Used both as a library and to change one finish. */
export function MaterialBrowser({ value, pick, drag, first }: { value: MaterialRef; pick: (r: MaterialRef) => void; drag?: (r: MaterialRef) => void; first?: MaterialCategory[] }) {
  useSwatches();
  const project = useStore((s) => s.project);
  const mine = Object.values(project.materials);
  const [shelf, setShelf] = useState<Shelf>(() => (value.startsWith('paint:') ? 'paint' : project.materials[value] ? 'mine' : (material(value).id === value ? material(value).category : (first?.[0] ?? 'paint'))));
  const [text, setText] = useState('');
  const query = text.trim().toLowerCase();
  const order = first ? [...first, ...ORDER.filter((c) => !first.includes(c))] : ORDER;
  const list = MATERIALS.filter((m) => !HIDE.has(m.id) && (query ? `${m.name} ${CATEGORY_LABELS[m.category]} ${(m.tags ?? []).join(' ')}`.toLowerCase().includes(query) : m.category === shelf));
  const now = value ? material(value, project) : null;
  return (
    <>
      <div className="search">
        <div className="field">
          <Search size={15} />
          <input placeholder="Search materials" aria-label="Search materials" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </div>
      </div>
      {!query && (
        <div className="chips">
          {order.map((c) => <button key={c} type="button" className="chip" aria-pressed={shelf === c} onClick={() => setShelf(c)}>{CATEGORY_LABELS[c]}</button>)}
          <button type="button" className="chip" aria-pressed={shelf === 'house'} onClick={() => setShelf('house')}>In this house</button>
          <button type="button" className="chip" aria-pressed={shelf === 'mine'} onClick={() => setShelf('mine')}>My own</button>
        </div>
      )}
      <div className="scroll">
        {(query || shelf === 'paint') && <PaintShelf value={value} pick={pick} drag={drag} query={query} />}
        {!query && shelf === 'house' && <div className="swatches">{used(project).map((r) => <Swatch key={r} m={{ ...material(r, project), id: r }} on={r === value} onPick={() => pick(r)} onDrag={drag && (() => drag(r))} />)}</div>}
        {!query && shelf === 'mine' && (
          <>
            <div className="swatches">{mine.map((m) => <Swatch key={m.id} m={m} on={m.id === value} onPick={() => pick(m.id)} onDrag={drag && (() => drag(m.id))} />)}</div>
            <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {!mine.length && <p className="note">Copy any material to change it, or bring in a picture of a real one.</p>}
              <Button icon={<ImagePlus size={15} />} onClick={() => void bringPicture(pick)}>Material from a picture</Button>
            </div>
          </>
        )}
        {(query || (shelf !== 'paint' && shelf !== 'mine' && shelf !== 'house')) && <div className="swatches">{list.map((m) => <Swatch key={m.id} m={m} on={m.id === value} onPick={() => pick(m.id)} onDrag={drag && (() => drag(m.id))} />)}</div>}
      </div>
      {now && now.id !== 'missing' && <MaterialCard m={now} refId={value} pick={pick} />}
    </>
  );
}

async function bringPicture(pick: (r: MaterialRef) => void): Promise<void> {
  const f = await desktop.openFile([{ label: 'Picture', ext: ['jpg', 'jpeg', 'png', 'webp'] }], 'Choose a picture of the material');
  if (!f) return;
  const url = await shrink(f.bytes, f.name, 1024);
  const id = newId('m');
  const name = f.name.replace(/\.\w+$/, '');
  edit('Add material', (p) => { p.materials[id] = { id, name, category: 'special', pattern: 'image', image: url, color: '#c8c2b8', roughness: 0.6, metalness: 0, scale: 1 }; });
  pick(id);
}

/** Reads a picture and returns it no larger than needed, as a data address. */
export async function shrink(bytes: Uint8Array, name: string, max: number): Promise<string> {
  const type = /png$/i.test(name) ? 'image/png' : /webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
  const img = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL(type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88);
}

const PATTERNS: [TexturePattern, string][] = [
  ['none', 'Plain'], ['plaster', 'Plaster'], ['wood', 'Wood grain'], ['planks', 'Planks'], ['herringbone', 'Herringbone'], ['chevron', 'Chevron'], ['parquet', 'Parquet'], ['marble', 'Marble'], ['travertine', 'Travertine'],
  ['granite', 'Granite'], ['terrazzo', 'Terrazzo'], ['tile', 'Square tiles'], ['hex', 'Hexagon tiles'], ['subway', 'Brick tiles'], ['mosaic', 'Mosaic'], ['moroccan', 'Cement tiles'], ['checker', 'Chequers'], ['brick', 'Brick'],
  ['stone', 'Rubble stone'], ['ledge', 'Ledge stone'], ['slate', 'Slate'], ['concrete', 'Concrete'], ['board-concrete', 'Board-marked concrete'], ['fabric', 'Fabric'], ['linen', 'Linen'], ['velvet', 'Velvet'], ['leather', 'Leather'],
  ['carpet', 'Carpet'], ['cane', 'Cane'], ['cladding', 'Cladding'], ['brushed', 'Brushed'], ['hammered', 'Hammered'], ['wallpaper', 'Wallpaper'], ['stripe', 'Stripes'], ['grasscloth', 'Grasscloth'], ['fluted', 'Fluted'], ['image', 'Picture'],
];

/** Details of the chosen material. The user's own ones can be changed in every respect. */
function MaterialCard({ m, refId, pick }: { m: Material; refId: MaterialRef; pick: (r: MaterialRef) => void }) {
  const own = useStore((s) => Boolean(s.project.materials[refId]));
  const change = (f: (x: Material) => void, key: string): void => edit('Change material', (p) => f(p.materials[refId] as Material), { key: `material:${refId}:${key}` });
  const copy = (): void => {
    const id = newId('m');
    edit('Copy material', (p) => { p.materials[id] = { ...m, id, name: `${m.name} copy` }; });
    pick(id);
  };
  const shine = m.roughness < 0.12 ? 'Mirror-like' : m.roughness < 0.3 ? 'Polished' : m.roughness < 0.5 ? 'Satin' : m.roughness < 0.75 ? 'Soft' : 'Matt';
  return (
    <Section title={own ? 'My material' : m.name} id="material-card" start={own} action={own
      ? <IconButton small icon={<Trash2 size={14} />} label="Remove from this house" onClick={() => edit('Remove material', (p) => { delete p.materials[refId]; })} />
      : <IconButton small icon={<Copy size={14} />} label="Copy to change it" onClick={copy} />}>
      {own ? (
        <div style={{ maxHeight: 300, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 5, margin: '0 -4px', padding: '0 4px' }}>
          <Row label="Name"><Text label="Name" value={m.name} onChange={(v) => change((x) => { x.name = v; }, 'name')} /></Row>
          <Row label="Pattern"><Select label="Pattern" value={m.pattern} options={PATTERNS.filter(([k]) => k !== 'image' || m.image)} onChange={(v) => change((x) => { x.pattern = v; }, 'pattern')} /></Row>
          <Row label="Colours">
            <div style={{ display: 'flex', gap: 6 }}>
              {(['color', 'color2', 'color3'] as const).map((k, i) => (
                <div className="field" key={k} style={{ flex: 1 }}><input type="color" aria-label={`Colour ${i + 1}`} style={{ padding: 2 }} value={m[k] ?? m.color} onChange={(e) => change((x) => { x[k] = e.target.value; }, k)} /></div>
              ))}
            </div>
          </Row>
          <Row label="Shine"><Slider label="Shine" value={1 - m.roughness} onChange={(v) => change((x) => { x.roughness = 1 - v; }, 'shine')} show={() => shine} /></Row>
          <Row label="Relief"><Slider label="Relief" value={m.relief ?? 1} max={2} step={0.05} onChange={(v) => change((x) => { x.relief = v; }, 'relief')} show={(v) => v.toFixed(2)} /></Row>
          <Row label="Variation"><Slider label="Variation" value={m.variation ?? 0.3} step={0.02} onChange={(v) => change((x) => { x.variation = v; }, 'variation')} show={(v) => `${Math.round(v * 100)}%`} /></Row>
          <Row label="Lacquer"><Slider label="Lacquer" value={m.clearcoat ?? 0} step={0.05} onChange={(v) => change((x) => { x.clearcoat = v; }, 'coat')} show={(v) => `${Math.round(v * 100)}%`} /></Row>
          <Row label="Metal"><Slider label="Metal" value={m.metalness} step={0.05} onChange={(v) => change((x) => { x.metalness = v; }, 'metal')} show={(v) => `${Math.round(v * 100)}%`} /></Row>
          <Row label="Repeat size"><Num label="Repeat size" value={m.scale} min={0.02} max={20} onChange={(v) => change((x) => { x.scale = v; }, 'scale')} /></Row>
          <Row label="Turned by"><Num label="Turned by" unit="deg" value={m.rotation ?? 0} step={15} onChange={(v) => change((x) => { x.rotation = v; }, 'turn')} /></Row>
          <Row label="Cost, ₹ / m²"><Num label="Cost" unit="int" value={m.cost ?? 0} min={0} step={50} onChange={(v) => change((x) => { x.cost = v; }, 'cost')} /></Row>
        </div>
      ) : (
        <>
          <p className="note">{CATEGORY_LABELS[m.category]}, {shine.toLowerCase()} finish{m.cost ? `, about ₹${m.cost.toLocaleString('en-IN')} per m² laid` : ''}.</p>
          <Button small icon={<Plus size={14} />} onClick={copy}>Make my own from this</Button>
        </>
      )}
    </Section>
  );
}
