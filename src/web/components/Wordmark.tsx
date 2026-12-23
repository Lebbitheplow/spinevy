import { Link } from 'wouter';

/** The logo: a clothbound book with ivy growing across it in the shape of an S. The vine grows once, when the app opens. */
export const Wordmark = () => (
  <Link href="/" className="wordmark"><img src="/logo.svg" alt="" width="38" height="38" />Spinevy</Link>
);
