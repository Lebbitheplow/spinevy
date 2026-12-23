import type { CSSProperties, ReactNode, SyntheticEvent } from 'react';
import { hash } from '../format.ts';

export const coverById = (id: number | null, size = 'M') => (id ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : null);

/** Open Library's covers come through this server, which keeps a copy: their own host can take a minute to answer. */
export function coverSrc(url: string | null, size: 'M' | 'L' = 'M'): string | null {
  const id = /^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[SML]\.jpg$/.exec(url ?? '')?.[1];
  return id ? `/api/covers/${id}/${size}` : url;
}

/** Depth as a share of the width. 100 pages make a pamphlet, 1,000 a brick; unknown is an ordinary paperback. */
const thickness = (pages: number | null | undefined) => Math.min(Math.max((pages ?? 320) / 2200, 0.07), 0.42);

/** No two books on a real shelf are quite the same height. */
export const bookStyle = (title: string, pages?: number | null): CSSProperties =>
  ({ '--thick': thickness(pages).toFixed(3), '--tall': (1.44 + (hash(title) % 13) / 100).toFixed(2) }) as CSSProperties;

export const clothOf = (title: string) => `cloth-${hash(title) % 8}`;

const show = (img: HTMLImageElement | null) => { if (img?.complete && img.naturalWidth > 1) img.classList.add('in'); };
const onLoad = (e: SyntheticEvent<HTMLImageElement>) => show(e.currentTarget);

/** The cloth binding is always there underneath, so a slow or missing cover is a plain book and never a hole. */
export function CoverFace({ url, title, size = 'M', eager = false }: { url: string | null; title: string; size?: 'M' | 'L'; eager?: boolean }) {
  const src = coverSrc(url, size);
  return (
    <>
      <span className="binding"><span>{title}</span></span>
      {src && <img key={src} ref={show} src={src} alt="" referrerPolicy="no-referrer" loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} onLoad={onLoad} />}
    </>
  );
}

/** The left edge of the cover, stretched around the back: the spine always matches without inspecting a single pixel. */
export const spineStyle = (url: string | null): CSSProperties => {
  const src = coverSrc(url);
  return src ? { backgroundImage: `url("${encodeURI(src)}")` } : {};
};

interface Props { url: string | null; title: string; pages?: number | null | undefined; className?: string; children?: ReactNode }

/** A book with a front, a spine and a page block, standing slightly turned. All of it is CSS. */
export function Cover({ url, title, pages, className = '', children }: Props) {
  return (
    <span className={`book3d ${clothOf(title)} ${className}`} style={bookStyle(title, pages)} aria-hidden="true">
      <span className="turn">
        <span className="face spine" style={spineStyle(url)}><span>{title}</span></span>
        <span className="face pages" />
        <span className="face front"><CoverFace url={url} title={title} /></span>
        {children}
      </span>
    </span>
  );
}
