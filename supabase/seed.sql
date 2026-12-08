-- Local development only (supabase start / db reset). Never run against a hosted project.
-- The bootstrap owner who may create the first account without an invitation.
insert into private.signup_allowlist (email, note)
values ('owner@scorekeeper.test', 'local development bootstrap owner')
on conflict (email) do nothing;
