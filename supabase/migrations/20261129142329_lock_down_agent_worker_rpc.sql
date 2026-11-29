-- Restrict the background worker RPC to the server-side service role.
-- The Edge Function authenticates with the private Vault token before calling this RPC.
REVOKE ALL ON FUNCTION public.agent_worker_rpc(text,text,uuid,text,jsonb,text,text,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_worker_rpc(text,text,uuid,text,jsonb,text,text,boolean)
  TO service_role;

-- Only the pg_cron job owner may enqueue the private HTTP worker invocation.
REVOKE ALL ON FUNCTION public.invoke_agent_queue_worker()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invoke_agent_queue_worker()
  TO postgres;
