//components/SettingsProvider.jsx

'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  CURRENCY,
  CATEGORIES,
  PROPERTIES,
  PAYMENT_MODES,
  FAMILY_MEMBERS,
  DEFAULTS,
} from '@/lib/masterData';

const FALLBACK_SETTINGS = {
  currency: CURRENCY,
  categories: CATEGORIES,
  properties: PROPERTIES,
  payment_modes: PAYMENT_MODES,
  family_members: FAMILY_MEMBERS,
  defaults: DEFAULTS,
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
        setSettings(data);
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
