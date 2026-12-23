const REST_AFTER = 20_000;

/**
 * The glow, the dust and the cat keep moving only while someone is there. After a while without a touch they
 * hold still, so a page left open draws nothing at all and costs no battery.
 */
export function restWhenIdle(): void {
  const root = document.documentElement;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  const wake = () => {
    const now = performance.now();
    // Moving a mouse fires this hundreds of times a second; once a second is plenty.
    if (now - last < 1000) return;
    last = now;
    delete root.dataset.idle;
    clearTimeout(timer);
    timer = setTimeout(() => { root.dataset.idle = ''; }, REST_AFTER);
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'scroll'] as const) window.addEventListener(type, wake, { passive: true, capture: true });
  wake();
}
