#!/usr/bin/env bash
# Applies the real migration to seeded data: Strava rows go, everything else stays.
set -euo pipefail
cd "$(dirname "$0")/../.."
db="ironz_strava_test_$$"
PSQL=(psql -X -v ON_ERROR_STOP=1 -q -t -A)
"${PSQL[@]}" -d postgres -c "CREATE DATABASE $db"
trap '"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $db" >/dev/null' EXIT
q() { "${PSQL[@]}" -d "$db" -c "$1"; }
eq() { [[ "$2" == "$3" ]] || { echo "FAIL: $1: got '$2', expected '$3'"; exit 1; }; }
A=00000000-0000-0000-0000-00000000000a; B=00000000-0000-0000-0000-00000000000b
q "DO \$\$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;
DO \$\$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;
DO \$\$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.strava_activities(id bigint PRIMARY KEY, user_id uuid);
CREATE TABLE public.strava_tokens(user_id uuid PRIMARY KEY);
CREATE TABLE public.workouts(user_id uuid, name text, source text);
CREATE TABLE public.user_data(user_id uuid, data_key text, data_value jsonb NOT NULL, updated_at timestamptz DEFAULT now());
GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
INSERT INTO auth.users VALUES ('$A'),('$B');"
seed() { q "TRUNCATE public.strava_activities, public.strava_tokens, public.workouts, public.user_data;
INSERT INTO public.strava_activities VALUES (1,'$A'),(2,'$B');
INSERT INTO public.strava_tokens VALUES ('$A'),('$B');
INSERT INTO public.workouts SELECT u, n, s FROM (VALUES ('$A'::uuid),('$B'::uuid)) x(u), (VALUES ('own','manual'),('unset',NULL),('ride','strava')) y(n,s);
INSERT INTO public.user_data SELECT u, k, v::jsonb FROM (VALUES ('$A'::uuid),('$B'::uuid)) x(u), (VALUES
 ('workouts','[{\"id\":\"1\"},{\"id\":\"strava-1\",\"source\":\"strava\"},{\"id\":\"2\",\"source\":\"manual\"}]'),
 ('completedSessions','{\"session-log-strava-1\":{\"source\":\"strava\"},\"mine\":{\"workoutId\":\"1\"},\"note\":\"strava\"}'),
 ('meals','[{\"source\":\"strava\"}]')) y(k,v);"; }
KEEP_W='[{"id": "1"}, {"id": "2", "source": "manual"}]'
KEEP_C='{"mine": {"workoutId": "1"}, "note": "strava"}'
blob() { q "SELECT data_value FROM public.user_data WHERE user_id='$1' AND data_key='$2'"; }

seed
for _ in 1 2; do "${PSQL[@]}" -d "$db" -f supabase/migrations/20261224150000_strava_data_removal.sql >/dev/null; done
eq activities "$(q 'SELECT count(*) FROM public.strava_activities')" 0
eq workouts "$(q "SELECT string_agg(name, ',' ORDER BY name) FROM public.workouts WHERE user_id='$A'")" own,unset
eq "workouts blob" "$(blob $A workouts)" "$KEEP_W"
eq "completions blob" "$(blob $A completedSessions)" "$KEEP_C"
eq "other keys" "$(blob $A meals)" '[{"source": "strava"}]'
eq "tokens stay" "$(q 'SELECT count(*) FROM public.strava_tokens')" 2

# One user's disconnect leaves everyone else alone.
seed
q "GRANT USAGE ON SCHEMA auth TO service_role; SET ROLE service_role; SELECT public.purge_user_strava_data('$A');" >/dev/null
eq "only A purged" "$(q 'SELECT string_agg(id::text, $$,$$) FROM public.strava_activities')" 2
eq "B keeps rows" "$(q "SELECT count(*) FROM public.workouts WHERE user_id='$B'")" 3
eq "A blob" "$(blob $A workouts)" "$KEEP_W"
for role in anon authenticated; do
  if q "SET ROLE $role; SELECT public.purge_user_strava_data('$B');" >/dev/null 2>&1; then echo "FAIL: $role could purge another user"; exit 1; fi
done
eq "B still there" "$(q 'SELECT count(*) FROM public.strava_activities')" 1
echo 'PASS: Strava data removed, own workouts kept, purge is per user and server-only'
