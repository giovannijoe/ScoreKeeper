begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data) values
 ('11000000-0000-4000-8000-000000000001', 'templates-admin@example.com', now(), 'authenticated', 'authenticated', now(), now(), '{"is_app_admin":true}', '{}'),
 ('11000000-0000-4000-8000-000000000002', 'templates-delegate@example.com', now(), 'authenticated', 'authenticated', now(), now(), '{}', '{}'),
 ('11000000-0000-4000-8000-000000000003', 'templates-other@example.com', now(), 'authenticated', 'authenticated', now(), now(), '{}', '{}');
insert into public.league_admins (user_id) values ('11000000-0000-4000-8000-000000000002');
select set_config('test.template', '{"profileId":"template-test","name":"Test League","version":1,"provenance":"Example","status":"draft","fieldStatus":{},"notes":{},"extraErrorRbi":"on","roeConfigured":true,"gameplay":{"innings":7,"runCap":5,"openLastInning":false,"fence":{},"absence":{},"reentry":"unconfirmed","coed":{},"time":{},"mercy":{},"calledScore":"unconfirmed","roeEnabled":true}}', true);

select set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.publish_rule_template(current_setting('test.template')::jsonb)$$, '42501', 'FORBIDDEN', 'league admin without an assignment cannot publish');
select throws_ok($$select public.set_rule_template_publisher('template-test', 'templates-other@example.com', true)$$, '42501', 'FORBIDDEN', 'league admin cannot delegate publishing');
reset role;

select set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.publish_rule_template(current_setting('test.template')::jsonb)->>'created', 'true', 'app admin can publish');
select is(public.publish_rule_template(current_setting('test.template')::jsonb)->>'created', 'false', 'same version and body may be retried');
select is(public.publish_rule_template(current_setting('test.template')::jsonb || '{"name":"Changed"}'::jsonb)->>'code', 'PROFILE_VERSION_EXISTS', 'different body cannot replace a prior version');
select lives_ok($$select public.set_rule_template_publisher('template-test', 'templates-delegate@example.com', true)$$, 'app admin can assign an active league admin');
reset role;

select set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.rule_template_access()->'template_ids', '["template-test"]'::jsonb, 'delegate sees its exact scope');
select throws_ok($$select public.publish_rule_template(current_setting('test.template')::jsonb || '{"profileId":"template-another"}')$$, '42501', 'FORBIDDEN', 'grant is restricted to the assigned template');
select is(public.publish_rule_template(current_setting('test.template')::jsonb || '{"version":2}') ->> 'created', 'true', 'delegate can publish a new version for its template');
select is(public.create_team('template-test-team','Template test team')->>'ok', 'true', 'test team created');
select is(public.update_team_with_roe('template-test-team', 1, 'Template test team', '[]', null, null, '', true)->>'ok', 'true', 'captain saves ROE default in the team update');
select is((select roe_default from public.teams where id = 'template-test-team'), true, 'ROE default is read from the team');
reset role;

set local role anon;
select is((select array_agg(version order by version) from public.rule_templates where template_id = 'template-test'), array[1,2], 'guest can read published history');
select is((select body #>> '{gameplay,roeEnabled}' from public.rule_templates where template_id = 'template-test' and version = 1), 'false', 'publishing strips source ROE settings');
reset role;
update public.league_admins set active = false, revoked_at = now() where user_id = '11000000-0000-4000-8000-000000000002';
set local role authenticated;
select throws_ok($$select public.publish_rule_template(current_setting('test.template')::jsonb || '{"version":3}')$$, '42501', 'FORBIDDEN', 'revoking League Admin disables its publishing assignment');
reset role;

select * from finish();
rollback;
