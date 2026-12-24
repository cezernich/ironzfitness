-- Stop holding Strava activities on the server.
--
-- Strava's API Policy (June 2026) caps caching at 7 days (6.2) and bars
-- showing a user's data to anyone else (2.3). The app now keeps imports on the
-- athlete's own device, so this adds the per-user purge used by the
-- strava-disconnect function and removes what was already stored.
--
-- PERMANENTLY DELETES: every strava_activities row, every workouts row with
-- source = 'strava', and Strava entries inside user_data. Activities on
-- Strava are untouched and come back on the next sync (last 30 days).
-- Workouts logged in IronZ are untouched. strava_tokens is untouched.
--
-- Run after the matching client is live, or an old client can re-upload rows.
-- Safe to run again.
BEGIN;

CREATE OR REPLACE FUNCTION public.purge_user_strava_data(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required';
  END IF;

  DELETE FROM public.strava_activities WHERE user_id = p_user_id;
  DELETE FROM public.workouts WHERE user_id = p_user_id AND source = 'strava';

  UPDATE public.user_data d
  SET data_value = coalesce((
        SELECT jsonb_agg(e.v ORDER BY e.n)
        FROM jsonb_array_elements(d.data_value) WITH ORDINALITY AS e(v, n)
        WHERE e.v->>'source' IS DISTINCT FROM 'strava'), '[]'::jsonb),
      updated_at = now()
  WHERE d.user_id = p_user_id AND d.data_key = 'workouts'
    AND jsonb_typeof(d.data_value) = 'array'
    AND d.data_value @> '[{"source":"strava"}]'::jsonb;

  UPDATE public.user_data d
  SET data_value = coalesce((
        SELECT jsonb_object_agg(e.key, e.value)
        FROM jsonb_each(d.data_value) AS e
        WHERE NOT (starts_with(e.key, 'session-log-strava-')
                   OR (jsonb_typeof(e.value) = 'object' AND e.value->>'source' IS NOT DISTINCT FROM 'strava'))), '{}'::jsonb),
      updated_at = now()
  WHERE d.user_id = p_user_id AND d.data_key = 'completedSessions'
    AND jsonb_typeof(d.data_value) = 'object'
    AND d.data_value::text LIKE '%strava%';
END;
$$;

-- Takes any user id, so only the server may call it.
REVOKE ALL ON FUNCTION public.purge_user_strava_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_user_strava_data(uuid) TO service_role;

SELECT public.purge_user_strava_data(u.id) FROM auth.users u;

COMMIT;
