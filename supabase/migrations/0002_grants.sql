-- New Supabase projects no longer grant API roles access to tables in `public` automatically.
-- Without these grants every query fails with "permission denied for table ...", before RLS
-- is even evaluated. RLS policies (0001) still restrict signed-in users to their own rows.

grant usage on schema public to anon, authenticated, service_role;

-- Signed-in users: full access to their own rows (enforced by RLS).
grant select, insert, update, delete on public.resumes         to authenticated;
grant select, insert, update, delete on public.matches         to authenticated;
grant select, insert, update, delete on public.fix_suggestions to authenticated;
grant select, insert, update, delete on public.applications    to authenticated;

-- Jobs are shared: signed-in users can only read. Writes happen in Edge Functions (service role).
grant select on public.jobs to authenticated;

-- Edge Functions using the service-role key (bypasses RLS, but still needs table privileges).
grant all on public.resumes, public.jobs, public.matches, public.fix_suggestions, public.applications
  to service_role;
