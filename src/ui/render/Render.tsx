import { useEffect } from 'react';
import { getState, setPrefs, useStore } from '@/store/store';
import { Button, Grip, Seg } from '../kit';
import { fetchPictures, turnTo, useRender } from './engine';
import { pause, play } from './films';
import { PictureStage } from './PictureStage';
import { Scenes } from './Scenes';
import { Settings } from './Settings';
import { Strip } from './Strip';
import { Timeline } from './Timeline';
import { Viewport, toDesign } from './Viewport';
import { Views } from './ViewList';

/** The picture studio: views on the left, the set in the middle, light, lens and size on the right, finished pictures below. */
export function Render() {
  const id = useStore((s) => s.project.id);
  const empty = useStore((s) => Object.keys(s.project.entities).length === 0);
  const left = useStore((s) => s.prefs.leftWidth);
  const right = useStore((s) => s.prefs.rightWidth);
  const pictures = useRender((s) => s.pictures);
  const open = useRender((s) => s.open);
  const beside = useRender((s) => s.beside);
  const mode = useRender((s) => s.mode);
  useEffect(() => void fetchPictures(id), [id]);
  useEffect(() => {
    const back = (e: KeyboardEvent): void => {
      const s = useRender.getState();
      if (e.key === ' ' && s.mode === 'film' && !s.open && !(e.target instanceof HTMLElement && e.target.closest('input, textarea, select, button, [role=menu]')) && getState().project.film?.scenes.length) {
        e.preventDefault();
        return s.playing ? pause() : play(s.playhead ?? 0);
      }
      if (e.key !== 'Escape' || e.defaultPrevented || !(s.open || s.focusing || s.playhead !== null)) return;
      useRender.setState(s.playhead !== null && !s.open ? { playhead: null, playing: false } : s.focusing ? { focusing: false } : s.beside ? { beside: null } : { open: null });
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, []);
  const picture = pictures.find((p) => p.id === open && p.house === id);
  if (empty && !pictures.some((p) => p.house === id)) return <div className="stage paper"><div className="empty" style={{ margin: 'auto' }}><p style={{ marginBottom: 12 }}>There is no house to take pictures of yet.</p><Button onClick={toDesign}>Go to the design</Button></div></div>;
  return (
    <div className="cols">
      <aside className="side left" style={{ width: Math.max(220, left - 40) }} aria-label={mode === 'film' ? 'Film' : 'Views'}>
        <div className="studio-mode"><Seg wide value={mode} onChange={turnTo} options={[{ value: 'pictures', label: 'Pictures', tip: 'Photos, 360° pictures and floors from above' }, { value: 'film', label: 'Film', tip: 'A tour of the house as a video' }]} /></div>
        {mode === 'film' ? <Scenes /> : <Views />}
      </aside>
      <Grip onMove={(dx) => setPrefs({ leftWidth: Math.min(460, Math.max(250, left + dx)) })} />
      <main className="studio">
        {picture ? <PictureStage picture={picture} beside={pictures.find((p) => p.id === beside)} /> : <Viewport />}
        {mode === 'film' && !picture && <Timeline />}
        <Strip />
      </main>
      <Grip onMove={(dx) => setPrefs({ rightWidth: Math.min(440, Math.max(290, right - dx)) })} />
      <aside className="side right" style={{ width: Math.max(300, right) }} aria-label={picture ? 'This picture' : 'Settings'}><Settings picture={picture} /></aside>
    </div>
  );
}
