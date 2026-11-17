-- The plugin's tables without org_id, each with the reason; tools/check-rls.sql
-- reads them. A tenant_key names the column the table's tenant policy keys on
-- (core_enable_tenant_rls's second argument).
insert into no_org_id (table_name, tenant_key, reason) values
  ('tms_rate_limits', null, 'Request counts per API key, traveller or client address, shared by every replica, before any organisation is known.');
