-- Keep integration connection state and secret references server-managed.
-- The browser may read only its own integration status; OAuth workers use service_role.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.integrations FROM authenticated;
DROP POLICY IF EXISTS integrations_insert_own ON public.integrations;
DROP POLICY IF EXISTS integrations_update_own ON public.integrations;
DROP POLICY IF EXISTS integrations_delete_own ON public.integrations;
