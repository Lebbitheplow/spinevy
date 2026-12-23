import type { ReactNode } from 'react';

/** Each moving part is a picture of its own: browsers move whole pictures on the graphics chip, but redraw one whose insides move. */
const Part = ({ name, children }: { name: string; children: ReactNode }) => <svg className={name} viewBox="0 0 170 104">{children}</svg>;

/** Asleep on the shelf. Opens an eye if you bother it. */
export const Cat = () => (
  <span className="cat" aria-hidden="true">
    <Part name="cat-tail"><path d="M134 60c18-2 23 10 18 22-3 8-1 13 5 14" /></Part>
    <Part name="cat-body">
      <path d="M26 72c-9-6-6-22 8-31 14-10 33-14 53-14 33 0 57 15 59 36 0 6-3 9-9 9z" />
      <path className="cat-stripes" d="M82 28c-3 6-3 11-1 16M97 29c-2 6-2 11 0 16M112 33c-1 5-1 10 1 14" />
      <path className="cat-paw" d="M58 72c-1-7 5-10 13-10h12c6 0 8 10 0 10z" />
    </Part>
    <Part name="cat-head">
      <path d="M17 49 15 29c0-3 3-3 5-1l10 9h11l10-9c2-2 5-2 5 1l-2 20c3 14-7 23-19 23S14 63 17 49z" />
      <path className="cat-ear" d="m19 40-1-7 6 6zM52 40l1-7-6 6z" />
      <path className="cat-shut" d="M23 54c2 3 6 3 8 0M40 54c2 3 6 3 8 0" />
      <g className="cat-open"><ellipse cx="27" cy="54" rx="3.6" ry="3.9" /><ellipse cx="44" cy="54" rx="3.6" ry="3.9" /></g>
      <path className="cat-nose" d="m33.5 59 2 2 2-2zM35.5 61v2.5" />
      <path className="cat-whiskers" d="M20 60 8 58M20 63 9 65M51 60l12-2M51 63l11 2" />
    </Part>
    <i className="cat-z">z</i><i className="cat-z cat-z2">z</i>
  </span>
);
