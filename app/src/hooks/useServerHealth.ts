import { useEffect, useState } from 'react';
import { getServerHealth, subscribeServerHealth, type ServerHealth } from '../utils/serverHealth';

export function useServerHealth(): { health: ServerHealth; browserOnline: boolean } {
  const [health, setHealth] = useState<ServerHealth>(getServerHealth);
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const syncHealth = () => setHealth(getServerHealth());
    const syncNetwork = () => setBrowserOnline(navigator.onLine);
    syncHealth();
    const unsubscribe = subscribeServerHealth(syncHealth);
    window.addEventListener('online', syncNetwork);
    window.addEventListener('offline', syncNetwork);
    return () => {
      unsubscribe();
      window.removeEventListener('online', syncNetwork);
      window.removeEventListener('offline', syncNetwork);
    };
  }, []);
  return { health, browserOnline };
}
