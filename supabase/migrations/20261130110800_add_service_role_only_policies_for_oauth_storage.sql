create policy integration_oauth_states_service_role_all
on public.integration_oauth_states
for all
to service_role
using (true)
with check (true);

create policy integration_credentials_service_role_all
on public.integration_credentials
for all
to service_role
using (true)
with check (true);
