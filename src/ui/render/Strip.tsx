import { useLayoutEffect, useRef } from 'react';
import { FolderDown, Play, Rotate3d, TriangleAlert } from 'lucide-react';
import { useStore } from '@/store/store';
import { Button } from '../kit';
import { type Picture, saveAll, stopAll, useRender } from './engine';
import { clock } from './Timeline';

function Face({ image }: { image: ImageBitmap }) {
  const c = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = c.current!;
    el.width = 200;
    el.height = Math.round((200 * image.height) / image.width);
    el.getContext('2d')!.drawImage(image, 0, 0, el.width, el.height);
  }, [image]);
  return <canvas ref={c} />;
}

function Thumb({ p, open }: { p: Picture; open: boolean }) {
  const working = p.state === 'working' || p.state === 'waiting';
  return (
    <button type="button" className={`strip-shot ${open ? 'on' : ''}`} aria-current={open ? 'true' : undefined} onClick={() => useRender.setState({ open: p.id, beside: null })}
      style={{ width: Math.round(Math.min(150, Math.max(54, (84 * p.width) / p.height))) }} data-tip={p.name}>
      <span className="face">
        {p.thumb ? <img src={p.thumb} alt="" draggable={false} /> : p.face && <Face image={p.face} />}
        {p.state === 'failed' && <TriangleAlert size={18} />}
        {p.kind === 'panorama' && p.state === 'done' && <Rotate3d size={16} className="mark" />}
        {p.kind === 'film' && p.state === 'done' && <span className="length"><Play size={10} fill="currentColor" />{clock(p.film!.length)}</span>}
        {working && <em>{p.state === 'waiting' ? 'Waiting' : `${Math.floor(p.done * 100)} %`}</em>}
        {p.state === 'working' && <i className="bar"><i style={{ width: `${p.done * 100}%` }} /></i>}
      </span>
      <span className="name">{p.name}</span>
    </button>
  );
}

/** Pictures of this house, newest first. */
export function Strip() {
  const house = useStore((s) => s.project.id);
  const pictures = useRender((s) => s.pictures).filter((p) => p.house === house);
  const open = useRender((s) => s.open);
  const done = pictures.filter((p) => p.state === 'done');
  const more = pictures.filter((p) => p.state === 'waiting' || p.state === 'working').length;
  const box = useRef<HTMLDivElement>(null);
  if (!pictures.length) return null;
  return (
    <div className="strip" aria-label="Finished pictures">
      <div className="strip-row" ref={box} onWheel={(e) => { if (box.current && !e.shiftKey) box.current.scrollLeft += e.deltaY; }}>
        {pictures.map((p) => <Thumb key={p.id} p={p} open={open === p.id} />)}
      </div>
      <div className="strip-more">
        {more > 1 && <Button small onClick={stopAll}>Stop all {more}</Button>}
        {done.length > 1 && <Button small icon={<FolderDown size={14} />} onClick={() => void saveAll(done)}>Save all {done.length}</Button>}
      </div>
    </div>
  );
}
