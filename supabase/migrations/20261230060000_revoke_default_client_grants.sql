-- 20260728120500_grants.sql assumed that tables start with no client grants.
-- That depends on the Supabase version: some stacks give anon and
-- authenticated every privilege on each new table in public, which leaves RLS
-- as the only thing stopping a delete on bf_benches. Clear whatever the stack
-- handed out, then grant the intended list again.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- read-only public data
grant select on osm_features to anon, authenticated;
grant select on bf_benches to anon, authenticated;
grant select on bench_details to anon, authenticated;
grant select on bench_ratings to anon, authenticated;
grant select on user_profiles to anon, authenticated;

-- authenticated contributions (own-row enforcement lives in RLS policies)
grant insert, update on bf_benches to authenticated;
grant insert, update, delete on bench_ratings to authenticated;
grant select, insert, update on bench_confirmations to authenticated;
grant select, insert, delete on bench_favorites to authenticated;
grant update on user_profiles to authenticated;

-- audit log is read-only for clients; rows come from definer functions.
grant select on moderation_events to authenticated;

-- Tables added later start closed and need their own grants.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
