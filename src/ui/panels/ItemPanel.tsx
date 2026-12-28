import { itemDef } from '@/catalog/items';
import { mainOption, variantsOf } from '@/catalog/items/variants';
import type { Id, Item, MaterialCategory, Vec3 } from '@/model/types';
import { formatMoney } from '@/model/units';
import { useStore } from '@/store/store';
import { FinishRow, LengthRow, SelectRow, usePatch } from '../fields';
import { Num, Row, Section, Slider, Toggle } from '../kit';
import { itemPicture } from '../pictures';
import { material } from '@/catalog/materials';

const nice = (k: string): string => k.replace(/([a-z])(\d)$/, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** Parts nobody needs to recolour: inner workings, flames and the like. */
const QUIET = new Set(['glow', 'bulb', 'flame', 'soil', 'inner', 'water', 'screen', 'lamp', 'tail', 'keys', 'key', 'hole', 'hob', 'oven', 'vent', 'lens', 'fan', 'grille', 'dark', 'core', 'books', 'mirror', 'log', 'firebox', 'line', 'net', 'pocket']);

export function ItemPanel({ ids, item }: { ids: Id[]; item: Item }) {
  const patch = usePatch(ids, 'item');
  const currency = useStore((s) => s.project.settings.currency);
  const d = itemDef(item.type);
  if (!d) return <p className="empty">This piece comes from a newer version of the app.</p>;
  const main = mainOption(d);
  const styles = variantsOf(d);
  const val = (k: string) => item.options?.[k] ?? d.options![k]!.value;
  const setOption = (k: string, v: string | number | boolean, key?: string): void => patch('Change piece', (e) => { e.options = { ...e.options, [k]: v }; }, key);
  const size = (i: 0 | 1 | 2, v: number): void => patch('Resize', (e) => { const s = [...e.size] as Vec3; s[i] = v; e.size = s; }, `size${i}`);
  const lim = (i: 0 | 1 | 2): [number, number] => [d.min?.[i] ?? d.size[i] * 0.4, d.max?.[i] ?? d.size[i] * 2.5];
  const slots = Object.entries(d.materials).filter(([k]) => !QUIET.has(k));
  const lead = styles.length > 1 && main ? String(val(main)) : null;
  return (
    <>
      {styles.length > 1 && main && (
        <Section title="Style" id="item-style">
          <div className="tiles" style={{ padding: 0 }}>
            {styles.map((v) => {
              const id = String(v.options?.[main]);
              return (
                <button key={v.key} type="button" className={`tile ${id === lead ? 'on' : ''}`} aria-pressed={id === lead} onClick={() => setOption(main, id)}>
                  <div className="pic"><img src={itemPicture(v.key)} alt="" loading="lazy" draggable={false} /></div>
                  <span>{v.style}</span>
                </button>
              );
            })}
          </div>
        </Section>
      )}
      <Section title="Size and place" id="item-size">
        <LengthRow label="Width" value={item.size[0]} min={lim(0)[0]} max={lim(0)[1]} onChange={(v) => size(0, v)} />
        <LengthRow label="Depth" value={item.size[1]} min={lim(1)[0]} max={lim(1)[1]} onChange={(v) => size(1, v)} />
        <LengthRow label="Height" value={item.size[2]} min={lim(2)[0]} max={lim(2)[1]} onChange={(v) => size(2, v)} />
        <LengthRow label={d.mount === 'ceiling' ? 'Below ceiling' : 'Off the floor'} value={item.z} min={d.mount === 'ceiling' ? 0 : -1} max={12} onChange={(v) => patch('Lift', (e) => { e.z = v; }, 'z')} />
        <Row label="Turned"><Num label="Turned" unit="deg" step={15} value={((item.rotation % 360) + 360) % 360} onChange={(v) => patch('Turn', (e) => { e.rotation = ((v % 360) + 360) % 360; }, 'turn')} /></Row>
        <Toggle label="Mirrored" value={Boolean(item.mirrored)} onChange={(v) => patch('Mirror', (e) => { e.mirrored = v; })} />
      </Section>
      {d.options && Object.keys(d.options).some((k) => k !== main) && (
        <Section title="Details" id="item-options">
          {Object.entries(d.options).filter(([k]) => k !== main).map(([k, o]) => o.type === 'toggle'
            ? <Toggle key={k} label={o.label} value={Boolean(val(k))} onChange={(v) => setOption(k, v)} />
            : o.type === 'choice'
              ? <SelectRow key={k} label={o.label} value={String(val(k))} options={o.choices as [string, string][]} onChange={(v) => setOption(k, v)} />
              : <Row key={k} label={o.label}><Slider label={o.label} min={o.min} max={o.max} step={o.step} value={Number(val(k))} onChange={(v) => setOption(k, v, k)} /></Row>)}
        </Section>
      )}
      {slots.length > 0 && (
        <Section title="Finishes" id="item-finish">
          {slots.map(([k, def]) => (
            <FinishRow key={k} id={`item.${k}`} label={d.parts?.[k] ?? nice(k)} value={item.materials?.[k] ?? def} first={near(material(def).category)} onChange={(m) => patch('Change finish', (e) => { e.materials = { ...e.materials, [k]: m }; })} />
          ))}
        </Section>
      )}
      {item.light && (
        <Section title="Light" id="item-light">
          <Toggle label="Switched on" value={item.light.on} onChange={(v) => patch(v ? 'Lamp on' : 'Lamp off', (e) => { if (e.light) e.light.on = v; })} />
          <Row label="Brightness"><Slider label="Brightness" min={50} max={Math.max(3000, (d.light?.lumens ?? 800) * 3)} step={50} value={item.light.lumens} show={(v) => `${v} lm`} onChange={(v) => patch('Change brightness', (e) => { if (e.light) e.light.lumens = v; }, 'lumens')} /></Row>
          <Row label="Colour"><Slider label="Colour of light" min={2000} max={6500} step={100} value={item.light.kelvin} show={(v) => `${v} K`} onChange={(v) => patch('Change light colour', (e) => { if (e.light) e.light.kelvin = v; }, 'kelvin')} /></Row>
        </Section>
      )}
      <p className="note" style={{ padding: '10px 14px' }}>Typical price {formatMoney(d.cost, currency)}.</p>
    </>
  );
}

/** Kinds of material that suit a part, starting with what it is made of now. */
function near(c: MaterialCategory): MaterialCategory[] {
  const sets: Partial<Record<MaterialCategory, MaterialCategory[]>> = {
    wood: ['wood', 'paint', 'metal', 'stone'], metal: ['metal', 'paint', 'wood'], fabric: ['fabric'], paint: ['paint', 'wood', 'metal'], stone: ['stone', 'wood', 'concrete', 'glass'], glass: ['glass', 'metal'], plastic: ['plastic', 'metal', 'paint'], special: ['special', 'plastic'],
  };
  return sets[c] ?? [c];
}
