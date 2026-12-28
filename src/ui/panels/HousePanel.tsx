import { useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { levelGeom } from '@/geometry/level';
import { regionArea, ringArea } from '@/geometry/polygon';
import type { Facade, Project, Site, SkyKind } from '@/model/types';
import { dayToDate, formatArea, formatHour } from '@/model/units';
import { sunHours } from '@/render/sky';
import { edit, openDialog, setState, useStore } from '@/store/store';
import { FinishRow, LengthRow, SelectRow, plural } from '../fields';
import { Button, Num, Row, Section, Slider, Text, Toggle } from '../kit';

export const SKIES: [SkyKind, string][] = [['clear', 'Clear'], ['hazy', 'Hazy'], ['cloudy', 'Fair-weather clouds'], ['overcast', 'Overcast'], ['golden', 'Golden hour'], ['dusk', 'Dusk'], ['night', 'Night'], ['studio', 'Studio']];

/** Cities to pick from. Anywhere else can be typed in as latitude and longitude. */
const PLACES: [string, number, number][] = [
  ['Agra', 27.18, 78.01], ['Ahmedabad', 23.03, 72.58], ['Amritsar', 31.63, 74.87], ['Bengaluru', 12.97, 77.59], ['Bhopal', 23.26, 77.41], ['Bhubaneswar', 20.3, 85.82], ['Chandigarh', 30.73, 76.78], ['Chennai', 13.08, 80.27],
  ['Coimbatore', 11.02, 76.96], ['Dehradun', 30.32, 78.03], ['Goa', 15.49, 73.83], ['Guwahati', 26.14, 91.74], ['Hyderabad', 17.39, 78.49], ['Indore', 22.72, 75.86], ['Jaipur', 26.91, 75.79], ['Jodhpur', 26.24, 73.02], ['Kochi', 9.93, 76.27],
  ['Kolkata', 22.57, 88.36], ['Lucknow', 26.85, 80.95], ['Mumbai', 19.08, 72.88], ['Mysuru', 12.3, 76.64], ['Nagpur', 21.15, 79.09], ['Nashik', 20.0, 73.79], ['New Delhi', 28.61, 77.21], ['Patna', 25.59, 85.14], ['Pune', 18.52, 73.86],
  ['Raipur', 21.25, 81.63], ['Ranchi', 23.34, 85.31], ['Shimla', 31.1, 77.17], ['Srinagar', 34.08, 74.8], ['Surat', 21.17, 72.83], ['Thiruvananthapuram', 8.52, 76.94], ['Udaipur', 24.58, 73.71], ['Varanasi', 25.32, 82.97], ['Visakhapatnam', 17.69, 83.22],
  ['Kathmandu', 27.72, 85.32], ['Colombo', 6.93, 79.86], ['Dhaka', 23.81, 90.41], ['Dubai', 25.2, 55.27], ['Singapore', 1.35, 103.82], ['London', 51.51, -0.13], ['New York', 40.71, -74.01], ['San Francisco', 37.77, -122.42], ['Toronto', 43.65, -79.38],
  ['Sydney', -33.87, 151.21], ['Melbourne', -37.81, 144.96], ['Berlin', 52.52, 13.4], ['Paris', 48.86, 2.35], ['Tokyo', 35.68, 139.69], ['Johannesburg', -26.2, 28.05],
];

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
        <SelectRow label="City" value={PLACES.some(([n]) => n === set.place.name) ? set.place.name : ''} options={[...(PLACES.some(([n]) => n === set.place.name) ? [] : [['', set.place.name || 'Somewhere else'] as const]), ...PLACES.map(([n]) => [n, n] as const)]} onChange={(n) => { const q = PLACES.find((c) => c[0] === n); if (q) change('Change place', (s) => { s.place = { name: q[0], lat: q[1], lon: q[2] }; }); }} />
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

function stretch(s: Site, kx: number, ky: number): void {
  const x0 = Math.min(...s.boundary.map((q) => q.x));
  const y0 = Math.min(...s.boundary.map((q) => q.y));
  s.boundary = s.boundary.map((q) => ({ x: x0 + (q.x - x0) * kx, y: y0 + (q.y - y0) * ky }));
}
