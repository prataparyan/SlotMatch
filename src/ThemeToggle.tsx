import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const preference = 'slotmatch-theme';

export function ThemeToggle() {
  // The page head restores the preference before the first paint.
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');

  function apply(isDark: boolean) {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    setDark(isDark);
  }

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === preference || event.key === null) apply(event.newValue === 'dark');
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function toggle() {
    apply(!dark);
    try {
      localStorage.setItem(preference, dark ? 'light' : 'dark');
    } catch {
      // Storage may be disabled. Keep the choice for this page session.
    }
  }

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button type="button" className="themeToggle" title={label} aria-label={label} onClick={toggle}>
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}
