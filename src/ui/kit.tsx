import { type CSSProperties, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { formatLength, parseLength } from '@/model/units';
import { useStore } from '@/store/store';

type Kids = { children?: ReactNode };

export function Button({ children, onClick, kind = '', small, wide, icon, disabled, title, type = 'button' }: Kids & {
  onClick?: () => void; kind?: '' | 'primary' | 'danger'; small?: boolean; wide?: boolean; icon?: ReactNode; disabled?: boolean; title?: string; type?: 'button' | 'submit';
}) {
  return (
    <button type={type} className={`btn ${kind} ${small ? 'small' : ''} ${wide ? 'wide' : ''}`} onClick={onClick} disabled={disabled} data-tip={title}>
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, onClick, active, keys, disabled, small }: {
  icon: ReactNode; label: string; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; active?: boolean; keys?: string; disabled?: boolean; small?: boolean;
}) {
  return (
    <button type="button" className={`icon ${active ? 'on' : ''} ${small ? 'small' : ''}`} onClick={onClick} aria-label={label} aria-pressed={active} data-tip={label} data-keys={keys} disabled={disabled}>
      {icon}
    </button>
  );
}

export interface Choice<T extends string | number> {
  value: T;
  label: ReactNode;
  tip?: string;
}

export function Seg<T extends string | number>({ value, options, onChange, wide }: { value: T | undefined; options: readonly Choice<T>[]; onChange: (v: T) => void; wide?: boolean }) {
  return (
    <div className={`seg ${wide ? 'wide' : ''}`} role="group">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} data-tip={o.tip} aria-label={o.tip}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Row({ label, children, stack, tip }: Kids & { label: ReactNode; stack?: boolean; tip?: string }) {
  return (
    <div className={`row ${stack ? 'stack' : ''}`}>
      <span className="lab" data-tip={tip}>{label}</span>
      {children}
    </div>
  );
}

const openState = new Map<string, boolean>();

export function Section({ title, children, action, start = true, id = title }: Kids & { title: string; action?: ReactNode; start?: boolean; id?: string }) {
  const [open, setOpen] = useState(openState.get(id) ?? start);
  return (
    <section className="sec">
      <header>
        <button type="button" className="name" aria-expanded={open} onClick={() => { openState.set(id, !open); setOpen(!open); }}>
          {title}
          <ChevronDown size={14} className="turn" />
        </button>
        {action}
      </header>
      {open && <div className="body">{children}</div>}
    </section>
  );
}

type Unit = 'length' | 'deg' | 'none' | 'percent' | 'int' | 'mm';

/** Number box. Type a value with or without a unit, use the arrow keys, or drag the small letter sideways. */
export function Num({ value, onChange, unit = 'length', min = -Infinity, max = Infinity, step, pre, post, disabled, label }: {
  value: number; onChange: (v: number) => void; unit?: Unit; min?: number; max?: number; step?: number; pre?: string; post?: string; disabled?: boolean; label?: string;
}) {
  const units = useStore((s) => s.project.settings.units);
  const [text, setText] = useState<string | null>(null);
  const inc = step ?? (unit === 'length' ? (units === 'imperial' ? 0.0254 : 0.05) : unit === 'mm' ? 0.005 : 1);
  const show = (v: number): string =>
    unit === 'length' ? formatLength(v, units, { bare: true }) : unit === 'mm' ? (units === 'imperial' ? formatLength(v, units) : String(Math.round(v * 1000))) : unit === 'percent' ? String(Math.round(v * 100)) : unit === 'int' ? String(Math.round(v)) : String(Math.round(v * 100) / 100);
  const read = (t: string): number | null => {
    if (unit === 'length') return parseLength(t, units);
    if (unit === 'mm') return /[a-z'"′″]/i.test(t) || units === 'imperial' ? parseLength(t, units) : Number(t) / 1000;
    const n = Number(t.replace(/[°%,\s]/g, ''));
    return Number.isFinite(n) ? (unit === 'percent' ? n / 100 : n) : null;
  };
  const put = (v: number) => {
    const c = Math.min(max, Math.max(min, v));
    if (Number.isFinite(c) && Math.abs(c - value) > 1e-9) onChange(c);
  };
  const commit = () => {
    if (text !== null) {
      const v = read(text);
      if (v !== null) put(v);
    }
    setText(null);
  };
  const scrub = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = value;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => put(Math.round((v0 + Math.round((m.clientX - x0) / 4) * inc) / inc) * inc);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const suffix = post ?? (unit === 'length' ? (units === 'metric' ? 'm' : '') : unit === 'mm' ? (units === 'metric' ? 'mm' : '') : unit === 'deg' ? '°' : unit === 'percent' ? '%' : '');
  return (
    <div className="field">
      {pre && <span className="pre" onPointerDown={scrub}>{pre}</span>}
      <input
        aria-label={label ?? pre} value={text ?? show(value)} disabled={disabled} spellCheck={false}
        onFocus={(e) => { setText(show(value)); requestAnimationFrame(() => e.target.select()); }}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { commit(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { setText(null); e.currentTarget.blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = Math.round((value + (e.key === 'ArrowUp' ? 1 : -1) * inc * (e.shiftKey ? 10 : 1)) / inc) * inc;
            put(v);
            setText(show(Math.min(max, Math.max(min, v))));
          }
        }}
      />
      {suffix && <span className="post">{suffix}</span>}
    </div>
  );
}

export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, show, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; show?: (v: number) => string; label?: string }) {
  return (
    <div className="slide">
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{show ? show(value) : value}</output>
    </div>
  );
}

export function Toggle({ label, value, onChange, tip }: { label: string; value: boolean; onChange: (v: boolean) => void; tip?: string }) {
  const id = useId();
  return (
    <div className="row" style={{ gridTemplateColumns: '1fr auto' }}>
      <label htmlFor={id} data-tip={tip}>{label}</label>
      <input id={id} type="checkbox" className="switch" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}

export function Select<T extends string>({ value, options, onChange, label, disabled }: { value: T; options: readonly (readonly [T, string])[] | readonly { group: string; items: readonly (readonly [T, string])[] }[]; onChange: (v: T) => void; label?: string; disabled?: boolean }) {
  const one = ([v, l]: readonly [T, string]) => <option key={v} value={v}>{l}</option>;
  return (
    <div className="field">
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => ('group' in o ? <optgroup key={o.group} label={o.group}>{o.items.map(one)}</optgroup> : one(o as readonly [T, string])))}
      </select>
    </div>
  );
}

export function Text({ value, onChange, placeholder, label, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string; autoFocus?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => {
    if (text !== null && text !== value) onChange(text);
    setText(null);
  };
  return (
    <div className="field">
      <input aria-label={label} autoFocus={autoFocus} value={text ?? value} placeholder={placeholder} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={done}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(null); } }} />
    </div>
  );
}

export function Dialog({ title, children, footer, onClose, width }: Kids & { title: string; footer?: ReactNode; onClose: () => void; width?: number | string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key !== 'Tab') return;
      const f = [...(box.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex="0"]') ?? [])].filter((x) => !x.hasAttribute('disabled'));
      const edge = e.shiftKey ? f[0] : f.at(-1);
      if (document.activeElement === edge || document.activeElement === box.current) {
        e.preventDefault();
        (e.shiftKey ? f.at(-1) : f[0])?.focus();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
    // The handler only needs the first onClose; dialogs do not swap theirs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal aria-label={title} ref={box} tabIndex={-1} style={{ width }}>
        <header>
          <h2>{title}</h2>
          <IconButton icon={<X size={17} />} label="Close" onClick={onClose} />
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export type MenuEntry = '-' | { heading: string } | { label: string; run: () => void; icon?: ReactNode; keys?: string; disabled?: boolean; danger?: boolean; checked?: boolean };

export function Menu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const b = ref.current!.getBoundingClientRect();
    setPos({ x: Math.max(4, Math.min(at.x, innerWidth - b.width - 6)), y: Math.max(4, Math.min(at.y, innerHeight - b.height - 6)) });
    ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [at]);
  useEffect(() => {
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      e.stopPropagation();
      const f = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
      const i = f.indexOf(document.activeElement as HTMLElement);
      f[(i + (e.key === 'ArrowDown' ? 1 : -1) + f.length) % f.length]?.focus();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  return (
    <div className="menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y }}>
      {items.map((it, i) =>
        it === '-' ? <hr key={i} /> : 'heading' in it ? <h3 key={i}>{it.heading}</h3> : (
          <button key={i} type="button" role="menuitem" disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => { onClose(); it.run(); }}>
            {it.icon ?? (it.checked !== undefined ? <b style={{ width: 15 }}>{it.checked ? '✓' : ''}</b> : null)}
            <span>{it.label}</span>
            {it.keys && <kbd>{it.keys}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}

/** Opens a menu under the button that was pressed. */
export function useMenu(): [ReactNode, (e: { currentTarget: Element } | { x: number; y: number }, items: MenuEntry[]) => void] {
  const [state, setState] = useState<{ at: { x: number; y: number }; items: MenuEntry[] } | null>(null);
  const close = useCallback(() => setState(null), []);
  const open = useCallback((e: { currentTarget: Element } | { x: number; y: number }, items: MenuEntry[]) => {
    if ('x' in e) setState({ at: { x: e.x, y: e.y }, items });
    else {
      const b = e.currentTarget.getBoundingClientRect();
      setState({ at: { x: b.left, y: b.bottom + 4 }, items });
    }
  }, []);
  return [state ? <Menu at={state.at} items={state.items} onClose={close} /> : null, open];
}

/** One tooltip for the whole window, fed by `data-tip` and `data-keys`. */
export function Tips() {
  const [tip, setTip] = useState<{ text: string; keys?: string; x: number; y: number; up: boolean } | null>(null);
  useEffect(() => {
    let timer = 0;
    let warm = 0;
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null;
      clearTimeout(timer);
      if (!el || !el.dataset.tip) {
        setTip(null);
        return;
      }
      timer = window.setTimeout(() => {
        const b = el.getBoundingClientRect();
        const low = b.bottom > innerHeight - 60;
        warm = Date.now();
        setTip({ text: el.dataset.tip!, keys: el.dataset.keys, x: b.left + b.width / 2, y: low ? b.top - 6 : b.bottom + 6, up: low });
      }, Date.now() - warm < 700 ? 60 : 480);
    };
    const gone = () => { clearTimeout(timer); setTip(null); };
    window.addEventListener('pointerover', over);
    window.addEventListener('pointerdown', gone, true);
    window.addEventListener('keydown', gone, true);
    return () => {
      window.removeEventListener('pointerover', over);
      window.removeEventListener('pointerdown', gone, true);
      window.removeEventListener('keydown', gone, true);
    };
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const w = ref.current.offsetWidth;
    ref.current.style.left = `${Math.max(6, Math.min(tip.x - w / 2, innerWidth - w - 6))}px`;
  }, [tip]);
  if (!tip) return null;
  return (
    <div className="tip" role="tooltip" ref={ref} style={{ left: tip.x, top: tip.y, transform: tip.up ? 'translateY(-100%)' : undefined }}>
      {tip.text}
      {tip.keys && <kbd>{tip.keys}</kbd>}
    </div>
  );
}

/** Drags a divider between two panels. */
export function Grip({ onMove, onEnd, across }: { onMove: (delta: number, at: number) => void; onEnd?: () => void; across?: boolean }) {
  const [on, setOn] = useState(false);
  return (
    <div
      className={`grip ${across ? 'across' : ''} ${on ? 'on' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const place = (p: { clientX: number; clientY: number }): number => (across ? p.clientY : p.clientX);
        let last = place(e);
        setOn(true);
        const move = (m: PointerEvent) => { onMove(place(m) - last, place(m)); last = place(m); };
        const up = () => { setOn(false); el.removeEventListener('pointermove', move); onEnd?.(); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up, { once: true });
        el.addEventListener('pointercancel', up, { once: true });
      }}
    />
  );
}
