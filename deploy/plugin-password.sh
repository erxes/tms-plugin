#!/bin/sh
# Sets erxes_plugin_tms's password to deploy/.env's TMS_DATA_PASSWORD.
# The role and its grants are core's (dist/plugin-role.js); this only sets the password.
set -eu
psql -v ON_ERROR_STOP=1 -v pw="$TMS_DATA_PASSWORD" <<'SQL'
SELECT format('ALTER ROLE erxes_plugin_tms LOGIN PASSWORD %L', :'pw') \gexec
SQL
