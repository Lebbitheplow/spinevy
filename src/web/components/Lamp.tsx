import { useTheme } from '../theme.ts';

/** The light switch: a hanging lamp. Pull the cord for daylight, pull it again for the evening. */
export function Lamp() {
  const [theme, toggle] = useTheme();
  return (
    <button className="lamp" aria-label={theme === 'dark' ? 'Switch to daylight' : 'Switch to lamplight'} title={theme === 'dark' ? 'Daylight' : 'Lamplight'}
      onClick={(e) => toggle(e.currentTarget)}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <defs>
          <radialGradient id="lamp-light" gradientUnits="userSpaceOnUse" cx="22" cy="24" r="26"><stop offset="0" stopColor="#ffdf9e" /><stop offset=".45" stopColor="#ffc56b" stopOpacity=".35" /><stop offset="1" stopColor="#ffb54d" stopOpacity="0" /></radialGradient>
        </defs>
        <circle className="lamp-glow" cx="22" cy="24" r="26" fill="url(#lamp-light)" />
        <path className="lamp-wire" d="M22 0v9" />
        <path className="lamp-bulb" d="M17.500 24a4.500 4.500 0 0 0 9 0z" />
        <path className="lamp-shade" d="M17 9h10l8 15H9z" />
        <g className="lamp-cord"><path d="M29 24v9" /><circle cx="29" cy="34.500" r="1.900" /></g>
      </svg>
    </button>
  );
}
