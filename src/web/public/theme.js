// Runs before the first paint, so a chosen theme never flashes the other one. Kept apart because inline scripts are not allowed.
try {
  const theme = localStorage.getItem('theme');
  if (theme) {
    document.documentElement.dataset.theme = theme;
    // Installed on a phone, the bar with the clock takes this colour.
    for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = theme === 'dark' ? '#1a110e' : '#e8dccb';
  }
} catch { /* storage is off */ }
