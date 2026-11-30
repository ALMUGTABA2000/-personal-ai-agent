-- Add a covering index for the owner foreign key used by OAuth state ownership checks.
-- This also keeps auth.users deletion cascades efficient.
CREATE INDEX IF NOT EXISTS integration_oauth_states_owner_id_idx
  ON public.integration_oauth_states (owner_id);
