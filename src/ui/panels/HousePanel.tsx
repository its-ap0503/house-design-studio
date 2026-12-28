import { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { PLACES } from '@/catalog/places';
import { levelGeom } from '@/geometry/level';
import { regionArea, ringArea } from '@/geometry/polygon';
import type { Facade, Project, Site, SkyKind } from '@/model/types';
import { dayToDate, formatArea, formatHour } from '@/model/units';
import { sunHours } from '@/render/sky';
import { edit, openDialog, setState, useStore } from '@/store/store';
import { FinishRow, LengthRow, SelectRow, plural } from '../fields';
import { Button, Num, Row, Section, Slider, Text, Toggle } from '../kit';

export const SKIES: [SkyKind, string][] = [['clear', 'Clear'], ['hazy', 'Hazy'], ['cloudy', 'Fair-weather clouds'], ['overcast', 'Overcast'], ['golden', 'Golden hour'], ['dusk', 'Dusk'], ['night', 'Night'], ['studio', 'Studio']];

const PARTS: [keyof Facade, string][] = [['wall', 'Walls'], ['accent', 'Accent'], ['plinth', 'Plinth'], ['trim', 'Trims'], ['frame', 'Window frames'], ['door', 'Front door'], ['glass', 'Glass']];

/** Floor area with outside walls, summed over the floors, in square metres. */
export function builtArea(p: Project): number {
  return p.levels.reduce((s, l) => s + levelGeom(p, l.id).footprint.reduce((a, r) => a + regionArea(r), 0), 0);
}

/** Shown when nothing is selected: everything that belongs to the house as a whole. */
export function HousePanel() {
  const project = useStore((s) => s.project);
  const { settings: set, site, facade, levels } = project;
  const area = useMemo(() => builtArea(project), [project]);
  const rooms = Object.values(project.entities).filter((e) => e.kind === 'room').length;
  const plot = ringArea(site.boundary);
  const sun = sunHours(set.place.lat, set.sun.day);
  const change = (label: string, f: (s: Project['settings']) => void, key?: string): void => edit(label, (p) => f(p.settings), { key });
  const land = (label: string, f: (s: Site) => void, key?: string): void => edit(label, (p) => f(p.site), { key });
  const bx = Math.max(...site.boundary.map((q) => q.x)) - Math.min(...site.boundary.map((q) => q.x));
  const by = Math.max(...site.boundary.map((q) => q.y)) - Math.min(...site.boundary.map((q) => q.y));
  return (
    <>
      <div className="head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>{project.name}</h2>
          <p>{area > 0 ? `${formatArea(area, set.units, 0)} built, ${plural(rooms, 'room')}, ${plural(levels.length, 'floor')}` : 'Nothing is built yet'}</p>
        </div>
      </div>
      <Section title="Sun and sky" id="h-sun">
        <Row label="Time"><Slider label="Time of day" min={0} max={24} step={0.25} value={set.sun.hour} show={formatHour} onChange={(v) => change('Change time', (s) => { s.sun = { ...s.sun, hour: v }; }, 'hour')} /></Row>
        <Row label="Date"><Slider label="Date" min={1} max={365} step={1} value={set.sun.day} show={(v) => dayToDate(v).label.replace(/(\d+ \w{3}).*/, '$1')} onChange={(v) => change('Change date', (s) => { s.sun = { ...s.sun, day: v }; }, 'day')} /></Row>
        <SelectRow label="Sky" value={set.sky} options={SKIES} onChange={(v) => change('Change sky', (s) => { s.sky = v; })} />
        <Row label="Brightness"><Slider label="Brightness" min={-3} max={3} step={0.1} value={set.exposure} show={(v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1))} onChange={(v) => change('Change brightness', (s) => { s.exposure = v; }, 'exposure')} /></Row>
        <Toggle label="Lamps on" value={set.lamps} onChange={(v) => change(v ? 'Lamps on' : 'Lamps off', (s) => { s.lamps = v; })} />
        <p className="note">{sun ? `Sunrise ${formatHour(sun.rise)}, sunset ${formatHour(sun.set)}.` : 'The sun does not set or rise that day.'}</p>
      </Section>
      <Section title="Outside finishes" id="h-facade">
        {PARTS.map(([k, label]) => <FinishRow key={k} id={`facade.${k}`} label={label} value={facade[k]} first={k === 'glass' ? ['glass'] : k === 'frame' ? ['metal', 'wood', 'paint'] : k === 'door' ? ['wood', 'paint', 'metal'] : ['paint', 'masonry', 'stone', 'wallcovering', 'concrete']} onChange={(m) => edit('Change outside finish', (p) => { p.facade[k] = m; })} />)}
        <Button small onClick={() => setState({ leftPanel: 'styles' })}>Choose a ready-made style</Button>
      </Section>
      <Section title="Place" id="h-place">
        <CityRow />
        <Row label="Lat and long">
          <div className="pair">
            <Num label="Latitude" unit="none" min={-66} max={66} value={set.place.lat} onChange={(v) => change('Change place', (s) => { s.place = { ...s.place, lat: v, name: 'Own place' }; }, 'lat')} />
            <Num label="Longitude" unit="none" min={-180} max={180} value={set.place.lon} onChange={(v) => change('Change place', (s) => { s.place = { ...s.place, lon: v, name: 'Own place' }; }, 'lon')} />
          </div>
        </Row>
        <Row label="North turned" tip="Clockwise from the top of the plan"><Num label="North" unit="deg" step={5} value={set.north} onChange={(v) => change('Turn north', (s) => { s.north = ((v % 360) + 360) % 360; }, 'north')} /></Row>
      </Section>
      <Section title="Plot" id="h-plot" start={false}>
        <LengthRow label="Width" value={bx} min={3} max={300} onChange={(v) => land('Change plot', (s) => { stretch(s, v / bx, 1); }, 'plotw')} />
        <LengthRow label="Depth" value={by} min={3} max={300} onChange={(v) => land('Change plot', (s) => { stretch(s, 1, v / by); }, 'plotd')} />
        <p className="note"><MapPin size={12} style={{ verticalAlign: -1 }} /> {formatArea(plot, set.units, 0)} of land.</p>
        <SelectRow label="Road on the" value={site.roadSide} options={[['south', 'South, bottom'], ['north', 'North, top'], ['east', 'East, right'], ['west', 'West, left']]} onChange={(v) => land('Move road', (s) => { s.roadSide = v; })} />
        <LengthRow label="Road width" value={site.roadWidth} min={2} max={40} onChange={(v) => land('Change road', (s) => { s.roadWidth = v; }, 'road')} />
        <Row label="Set back, front and rear"><div className="pair">{(['front', 'rear'] as const).map((k) => <Num key={k} label={k} min={0} max={30} value={site.setbacks[k]} onChange={(v) => land('Change set-back', (s) => { s.setbacks[k] = v; }, k)} />)}</div></Row>
        <Row label="Left and right"><div className="pair">{(['left', 'right'] as const).map((k) => <Num key={k} label={k} min={0} max={30} value={site.setbacks[k]} onChange={(v) => land('Change set-back', (s) => { s.setbacks[k] = v; }, k)} />)}</div></Row>
        <SelectRow label="Around it" value={site.surroundings} options={[['open', 'Open country'], ['suburban', 'Suburb'], ['urban', 'City street'], ['hills', 'Hills'], ['desert', 'Desert'], ['coast', 'Coast']]} onChange={(v) => land('Change surroundings', (s) => { s.surroundings = v; })} />
        <FinishRow id="site.ground" label="Ground" value={site.ground} first={['ground']} onChange={(m) => land('Change ground', (s) => { s.ground = m; })} />
      </Section>
      <Section title="Project details" id="h-info" start={false}>
        <Row label="Name"><Text label="Project name" value={project.name} onChange={(v) => edit('Rename project', (p) => { p.name = v; })} /></Row>
        {([['client', 'Client'], ['designer', 'Designed by'], ['address', 'Address'], ['number', 'Drawing number']] as const).map(([k, label]) => <Row key={k} label={label}><Text label={label} value={project.meta[k]} onChange={(v) => edit('Change details', (p) => { p.meta[k] = v; })} /></Row>)}
        <Button small onClick={() => openDialog('settings')}>Units, currency and codes</Button>
      </Section>
    </>
  );
}

/** Choosing a city also brings its earthquake zone and wind speed. Both can be changed afterwards. */
export function CityRow() {
  const place = useStore((s) => s.project.settings.place);
  const known = PLACES.some((c) => c.name === place.name);
  const choose = (name: string): void => {
    const c = PLACES.find((q) => q.name === name);
    if (c) edit('Change place', (p) => {
      p.settings.place = { name: c.name, lat: c.lat, lon: c.lon };
      p.structure.seismicZone = c.zone;
      p.structure.wind = c.wind;
    });
  };
  return <SelectRow label="City" value={known ? place.name : ''} options={[...(known ? [] : [['', place.name || 'Somewhere else'] as const]), ...PLACES.map((c) => [c.name, c.name] as const)]} onChange={choose} />;
}

function stretch(s: Site, kx: number, ky: number): void {
  const x0 = Math.min(...s.boundary.map((q) => q.x));
  const y0 = Math.min(...s.boundary.map((q) => q.y));
  s.boundary = s.boundary.map((q) => ({ x: x0 + (q.x - x0) * kx, y: y0 + (q.y - y0) * ky }));
}
