-- Keep the service-role read policy explicit for the private KTUS bridge allowlist.
-- Browser roles remain without table privileges and without policies.

create policy agent_ktus_bridge_allowlist_service_role_select
on public.agent_ktus_bridge_allowlist
for select
to service_role
using (true);
