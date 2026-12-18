import { useEffect, useState } from 'react';

/** Reads the mode only from html[data-color-mode], as the spec asks. */
export function useColorMode(): 'light' | 'dark' {
  const read = () => (document.documentElement.getAttribute('data-color-mode') === 'dark' ? 'dark' : 'light');
  const [mode, setMode] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setMode(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    return () => obs.disconnect();
  }, []);
  return mode;
}
