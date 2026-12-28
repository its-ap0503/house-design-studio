import { useEffect, useState } from 'react';
import { message } from '@/store/files';
import { type Picture, filmBytes } from './engine';

/** A finished film with the player's own buttons. */
export function FilmPlayer({ picture: p }: { picture: Picture }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let made = '';
    let on = true;
    setUrl(null);
    setError(null);
    filmBytes(p).then((b) => {
      if (!on) return;
      made = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'video/mp4' }));
      setUrl(made);
    }, (e) => { if (on) setError(message(e)); });
    return () => {
      on = false;
      if (made) URL.revokeObjectURL(made);
    };
    // Its name may change without another film.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);
  if (error) return <p className="empty">The film could not be shown. {error}</p>;
  if (!url) return <span className="spin corner" aria-label="Loading the film" />;
  return <video className="film-player" src={url} aria-label={p.name} controls autoPlay loop playsInline onError={() => setError('The file may be damaged.')} />;
}
