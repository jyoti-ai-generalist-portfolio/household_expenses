// components/TenantProvider.jsx
'use client';

import { createContext, useContext, useMemo } from 'react';
import { createBrowserClient } from '@supabase/ssr';

const TenantContext = createContext(null);

export function TenantProvider({ tenant, children }) {
  const value = useMemo(() => {
    if (!tenant?.supabaseUrl || !tenant?.supabaseAnonKey) return null;
    const supabase = createBrowserClient(tenant.supabaseUrl, tenant.supabaseAnonKey, {
      db: { schema: tenant.dbSchema || 'household_expenses' },
    });
    return { tenant, supabase };
  }, [tenant]);

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenantSupabase() {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenantSupabase() must be used inside an authenticated <TenantProvider>.');
  }
  return ctx;
}