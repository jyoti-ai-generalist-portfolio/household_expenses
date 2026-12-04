//components/SettingsProvider.jsx

'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, CATEGORIES } from '@/lib/masterData';

const FALLBACK_SETTINGS = {
  ...DEFAULT_SETTINGS,
  household_id: null,
  is_customized: false,
};

const SettingsContext = createContext({
  ...FALLBACK_SETTINGS,
  categoryNames: Object.keys(CATEGORIES),
  refreshSettings: async () => {},
});

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/settings', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && !data.error) {
        setSettings({
          ...FALLBACK_SETTINGS,
          ...data,
          defaults: {
            ...FALLBACK_SETTINGS.defaults,
            ...(data.defaults || {}),
          },
        });
      }
    } catch {
      // Keep fallback settings if network fails
    }
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  const categoryNames = Object.keys(settings.categories || {});

  return (
    <SettingsContext.Provider value={{ ...settings, categoryNames, refreshSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);

