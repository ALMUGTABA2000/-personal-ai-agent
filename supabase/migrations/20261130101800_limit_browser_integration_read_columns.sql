-- Expose only the non-sensitive integration status fields to browser sessions.
-- Keep owner_id, external_account_id, metadata, and secret_reference server-only.
REVOKE SELECT ON TABLE public.integrations FROM authenticated;
GRANT SELECT (id, provider, display_name, status, granted_scopes, updated_at)
ON TABLE public.integrations TO authenticated;
