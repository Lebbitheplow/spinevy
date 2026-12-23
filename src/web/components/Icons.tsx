const PATHS = {
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8v8M11 8v8M13.5 8v8M16 8v8',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
  library: 'M4 20h16M6 20V6h3.5v14M9.5 20V4H13v16M14.2 7.6l3.3-.9 3 12.4-3.2.8z',
  authors: 'M20 4c-7 0-11 4-12.5 10L5 20M8 14c5 .5 8.5-2 9.5-5.5M4 20h7',
  you: 'M12 7c-2-1.6-4.6-2-8-2v13c3.400 0 6 .4 8 2 2-1.600 4.600-2 8-2V5c-3.400 0-6 .4-8 2ZM12 7v13',
  shuffle: 'M4 7h3.500c5 0 4 10 9 10H20M4 17h3.500c1.800 0 2.800-1.300 3.500-2.900M13 9.900C13.700 8.300 14.700 7 16.500 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500',
  shelf: 'M4 20h16M6 20V7h4v13M10 20V4h4v16M14 20V9h4v11',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
} as const;

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
