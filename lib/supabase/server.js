import { createTenantServerClient } from './tenantServer';

export async function createClient() {
  const { supabase } = await createTenantServerClient();
  return supabase;
}


