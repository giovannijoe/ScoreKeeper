#!/usr/bin/env node
// Applies an approved issue plan to GitHub Issues and the "Diamond Ledger" Project (D-74): creates new issues with their
// labels and Project fields, blocked-by and sub-issue links, and comments on existing issues.
// Plans live in scripts/ops/github-issues/*.json. In a plan, {{N1}} is replaced by the number GitHub assigns to item N1.
//
// Usage (from a worktree of this repository; needs gh with the repo and project scopes):
//   node scripts/ops/gh-apply-issue-plan.mjs --plan <file>            dry run: reads GitHub, logs what it would change
//   node scripts/ops/gh-apply-issue-plan.mjs --plan <file> --apply    creates what is missing; resumable, never duplicates
//   node scripts/ops/gh-apply-issue-plan.mjs --plan <file> --verify   read-only check that GitHub matches the plan
//   node scripts/ops/gh-apply-issue-plan.mjs --plan <file> --preview N1   prints one rendered body; no GitHub calls
//
// Idempotency: each created issue carries <!-- sk-plan-id: PLAN/KEY --> and each comment <!-- sk-comment: PLAN/#N-i -->;
// the script lists all issues and comments and matches on those markers, never on search. Bodies are written with
// <!-- sk-links-pending --> and rewritten with issue numbers once every item exists; afterwards bodies are left alone.
// Labels are only added and Project fields only filled when empty, so later edits by people and agents survive a rerun.
// Milestones are never set (Giovanni schedules).
// Log: ${SK_LOG_DIR:-/tmp/sk-ops}/gh-apply-issue-plan.log
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const opt = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const APPLY = args.includes('--apply');
const VERIFY = args.includes('--verify');
const LOG = `${process.env.SK_LOG_DIR || '/tmp/sk-ops'}/gh-apply-issue-plan.log`;
mkdirSync(dirname(LOG), { recursive: true });
writeFileSync(LOG, '');
const log = s => writeFileSync(LOG, s + '\n', { flag: 'a' });
const die = s => { log('STOP ' + s); console.error('STOP ' + s + ` (log: ${LOG})`); process.exit(1); };
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const planPath = opt('--plan') || die('--plan <file> is required');
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const R = plan.repo;
log(`START gh-apply-issue-plan ${new Date().toISOString()} plan=${planPath} mode=${APPLY ? 'apply' : VERIFY ? 'verify' : 'dry-run'}`);

// ---------- plan checks ----------
const keys = new Set();
for (const it of plan.issues) {
  if (keys.has(it.key)) die(`duplicate plan key ${it.key}`);
  keys.add(it.key);
  if (it.labels.filter(l => l.startsWith('type:')).length !== 1) die(`${it.key}: needs exactly one type: label`);
  if (!it.status || !it.priority) die(`${it.key}: Status and Priority are required`);
}
const refsIn = s => [...String(s ?? '').matchAll(/\{\{(N\d+)\}\}/g)].map(m => m[1]);
for (const it of plan.issues) for (const k of [...refsIn(JSON.stringify(it)), ...(it.blockedBy || [])]) if (!keys.has(k)) die(`${it.key}: unknown reference ${k}`);
for (const c of plan.comments || []) for (const k of refsIn(c.body)) if (!keys.has(k)) die(`comment on #${c.issue}: unknown reference ${k}`);

// ---------- rendering ----------
const TYPE = { bug: 'Bug', finding: 'Finding', design: 'Design', wording: 'Wording', hardening: 'Hardening', planned: 'Planned',
  investigation: 'Investigation', question: 'Question', evidence: 'Evidence' };
const fill = (s, num) => String(s).replace(/\{\{(N\d+)\}\}/g, (_, k) => (num[k] ? `#${num[k]}` : k));
const marker = it => `<!-- sk-plan-id: ${plan.id}/${it.key} -->`;
function renderBody(it, num, pending) {
  const f = s => fill(s, num);
  const type = TYPE[it.labels.find(l => l.startsWith('type:')).slice(5)];
  const L = [marker(it)];
  if (pending) L.push('<!-- sk-links-pending -->');
  L.push([`**Type:** ${type}`, ...(it.size ? [`**Size:** ${it.size}`] : [])].join(' · '), '');
  if (it.kind === 'evidence') L.push(`**${f(it.schedule)}**`, '', '### Evidence needed', f(it.description), '', '### Purpose', f(it.purpose));
  else if (it.kind === 'question') L.push(`**Schedule when:** ${f(it.schedule)}`, '', '### Question', f(it.description));
  else {
    L.push(`**Schedule when:** ${f(it.schedule)}`, '', '### Description', f(it.description));
    for (const [title, text] of it.extra || []) L.push('', `### ${title}`, f(text));
    if (it.kind === 'investigation') L.push('', '### Outcome', f(it.outcome));
    else L.push('', '### Acceptance criteria', ...(it.acceptance || []).map(a => `- ${f(a)}`));
  }
  L.push('', '### References');
  if (it.decisions?.length) L.push(`- Decisions: ${it.decisions.join(', ')} (\`docs/project/decisions.md\`)`);
  if (it.related?.length) L.push(`- Related: ${it.related.map(f).join(', ')}`);
  if (it.blockedBy?.length) L.push(`- Blocked by: ${it.blockedBy.map(k => f(`{{${k}}}`)).join(', ')}`);
  if (it.subIssues?.length) L.push(`- Sub-issues: ${it.subIssues.map(n => `#${n}`).join(', ')}`);
  if (it.auditRefs) L.push(`- Audit: \`${plan.audit}\` (${it.auditRefs}; advisory, its IDs are local to the audit)`);
  L.push(`- Source: ${plan.source}, section "${it.section}"; proposal \`${plan.proposal}\` (${it.key})`);
  return L.join('\n');
}
const fieldsOf = (it, num) => ({ Status: it.status, Priority: it.priority, Size: it.size || null,
  'Schedule note': it.schedule ? fill(it.schedule, num) : null, 'Decision refs': it.decisions?.length ? it.decisions.join(', ') : null });

if (args.includes('--preview')) {
  const it = plan.issues.find(x => x.key === opt('--preview')) || die(`no plan item ${opt('--preview')}`);
  console.log(it.title + '\n' + JSON.stringify(it.labels) + ' ' + JSON.stringify(fieldsOf(it, {})) + '\n\n' + renderBody(it, {}, false));
  process.exit(0);
}

// ---------- gh helpers ----------
function gh(argv, input) {
  try { return execFileSync('gh', argv, { encoding: 'utf8', input, maxBuffer: 64 << 20, stdio: ['pipe', 'pipe', 'pipe'] }); }
  catch (e) { die(`gh ${argv.slice(0, 4).join(' ')}: ${(e.stderr || e.message).toString().trim().slice(0, 400)}`); }
}
const rest = (method, path, body) => {
  const out = gh(['api', '-X', method, path, ...(body ? ['--input', '-'] : [])], body ? JSON.stringify(body) : undefined);
  return out.trim() ? JSON.parse(out) : null;
};
function gql(query, variables = {}) {
  const res = JSON.parse(gh(['api', 'graphql', '--input', '-'], JSON.stringify({ query, variables })));
  if (res.errors) die('graphql: ' + JSON.stringify(res.errors).slice(0, 400));
  return res.data;
}
const lines = argv => gh(argv).split('\n').filter(Boolean).map(l => JSON.parse(l));
const blockers = n => { const v = JSON.parse(gh(['issue', 'view', String(n), '-R', R, '--json', 'blockedBy'])).blockedBy;
  return (Array.isArray(v) ? v : v?.nodes || []).map(x => x.number); };
const subIssues = n => lines(['api', '--paginate', `repos/${R}/issues/${n}/sub_issues?per_page=100`, '--jq', '.[] | {number}']).map(x => x.number);
const commentBodies = n => lines(['api', '--paginate', `repos/${R}/issues/${n}/comments?per_page=100`, '--jq', '.[] | {body}']).map(x => x.body);
let changes = 0;
const problems = [];
const act = (what, fn) => { changes++; log((APPLY ? 'DO   ' : 'WOULD ') + what); if (APPLY) return fn(); };
const check = (ok, msg) => { if (!ok) { problems.push(msg); log('FAIL ' + msg); } };

// ---------- GitHub state ----------
const issues = lines(['api', '--paginate', `repos/${R}/issues?state=all&per_page=100`, '--jq',
  '.[] | select(.pull_request | not) | {number, id, node_id, title, body, state, labels: [.labels[].name], milestone: .milestone.title}']);
const byNumber = Object.fromEntries(issues.map(i => [i.number, i]));
const byKey = {};
for (const i of issues) {
  const k = new RegExp(`<!-- sk-plan-id: ${plan.id}/(N\\d+) -->`).exec(i.body || '')?.[1];
  if (!k) continue;
  if (byKey[k]) die(`duplicate issues for ${k}: #${byKey[k].number} and #${i.number}`);
  byKey[k] = i;
}
log(`github: ${issues.length} issues, ${Object.keys(byKey).length} of ${plan.issues.length} plan items exist`);
const haveLabels = new Set(lines(['api', '--paginate', `repos/${R}/labels?per_page=100`, '--jq', '.[] | {name}']).map(l => l.name));
for (const l of new Set(plan.issues.flatMap(it => it.labels))) if (!haveLabels.has(l)) die(`label ${l} does not exist`);
for (const n of new Set([...(plan.comments || []).map(c => c.issue), ...plan.issues.flatMap(it => it.subIssues || [])]))
  if (!byNumber[n]) die(`existing issue #${n} not found`);

// ---------- issues ----------
for (const it of plan.issues) {
  const cur = byKey[it.key];
  if (VERIFY) {
    if (!cur) { check(false, `${it.key}: no issue`); continue; }
    check(cur.title === it.title, `${it.key}: title differs`);
    check(!cur.body.includes('sk-links-pending'), `${it.key}: links not yet written`);
    for (const l of it.labels) check(cur.labels.includes(l), `${it.key}: label ${l} missing`);
    check(!cur.milestone, `${it.key}: milestone ${cur.milestone} set (the plan leaves it to Giovanni)`);
    continue;
  }
  if (!cur) {
    act(`create issue ${it.key}: ${it.title}`, () => {
      const made = rest('POST', `repos/${R}/issues`, { title: it.title, body: renderBody(it, {}, true), labels: it.labels });
      byKey[it.key] = { ...made, labels: it.labels };
      log(`     ${it.key} = #${made.number}`);
      sleep(1500);
    });
    continue;
  }
  const missing = it.labels.filter(l => !cur.labels.includes(l));
  if (missing.length) act(`#${cur.number} add labels ${missing}`, () => rest('POST', `repos/${R}/issues/${cur.number}/labels`, { labels: missing }));
}
const num = Object.fromEntries(Object.entries(byKey).map(([k, i]) => [k, i.number]));
const allExist = plan.issues.every(it => num[it.key]);

// ---------- bodies, links and comments ----------
for (const it of plan.issues) {
  const cur = byKey[it.key]; if (!cur) continue;
  if (VERIFY) {
    if (it.blockedBy?.length) { const have = blockers(cur.number); for (const b of it.blockedBy) check(have.includes(num[b]), `${it.key}: not blocked by ${b}`); }
    if (it.subIssues?.length) { const have = subIssues(cur.number); for (const s of it.subIssues) check(have.includes(s), `${it.key}: #${s} is not a sub-issue`); }
    continue;
  }
  if ((cur.body || '').includes('sk-links-pending') && allExist)
    act(`#${cur.number} write links`, () => rest('PATCH', `repos/${R}/issues/${cur.number}`, { body: renderBody(it, num, false) }));
  for (const b of it.blockedBy || []) {
    if (!num[b]) { act(`${it.key} blocked by ${b}`, () => {}); continue; }
    if (!blockers(cur.number).includes(num[b])) act(`#${cur.number} blocked by #${num[b]} (${b})`, () => gh(['issue', 'edit', String(cur.number), '-R', R, '--add-blocked-by', String(num[b])]));
  }
  for (const s of it.subIssues || []) {
    if (!subIssues(cur.number).includes(s)) act(`#${cur.number} add sub-issue #${s}`, () => rest('POST', `repos/${R}/issues/${cur.number}/sub_issues`, { sub_issue_id: byNumber[s].id }));
  }
}
(plan.comments || []).forEach((c, i) => {
  const m = `<!-- sk-comment: ${plan.id}/#${c.issue}-${i} -->`;
  const have = commentBodies(c.issue).some(b => b.includes(m));
  if (VERIFY) { check(have, `comment ${i} on #${c.issue} missing`); return; }
  if (have) return;
  if (!refsIn(c.body).every(k => num[k])) { act(`comment ${i} on #${c.issue} (after its issues exist)`, () => {}); return; }
  act(`comment ${i} on #${c.issue}`, () => rest('POST', `repos/${R}/issues/${c.issue}/comments`,
    { body: `${m}\n${fill(c.body, num)}\n\nSource: ${plan.source}; proposal \`${plan.proposal}\`.` }));
});

// ---------- project ----------
const PQ = `query($login:String!,$n:Int!,$after:String){ user(login:$login){ projectV2(number:$n){ id title
  fields(first:50){ nodes{ ... on ProjectV2FieldCommon{ id name } ... on ProjectV2SingleSelectField{ options{ id name } } } }
  items(first:100, after:$after){ pageInfo{ hasNextPage endCursor } nodes{ id content{ ... on Issue{ number } } fieldValues(first:30){ nodes{
    ... on ProjectV2ItemFieldTextValue{ text field{ ... on ProjectV2FieldCommon{ name } } }
    ... on ProjectV2ItemFieldSingleSelectValue{ name field{ ... on ProjectV2FieldCommon{ name } } } } } } } } } }`;
let P = null; const items = {}; let after = null;
do {
  const page = gql(PQ, { login: plan.owner, n: plan.projectNumber, after }).user.projectV2 || die(`project #${plan.projectNumber} not found`);
  P = P || page;
  for (const i of page.items.nodes) if (i.content?.number)
    items[i.content.number] = { id: i.id, values: Object.fromEntries(i.fieldValues.nodes.filter(v => v.field).map(v => [v.field.name, v.text ?? v.name])) };
  after = page.items.pageInfo.hasNextPage ? page.items.pageInfo.endCursor : null;
} while (after);
const fields = Object.fromEntries(P.fields.nodes.filter(f => f.name).map(f => [f.name, f]));
for (const it of plan.issues) for (const [k, v] of Object.entries(fieldsOf(it, {}))) {
  if (!v) continue;
  if (!fields[k]) die(`project field ${k} missing`);
  if (fields[k].options && !fields[k].options.some(o => o.name === v)) die(`${it.key}: ${k} option "${v}" does not exist`);
}
for (const it of plan.issues) {
  const cur = byKey[it.key]; if (!cur) { if (!VERIFY) act(`${it.key}: add to project and set fields`, () => {}); continue; }
  const want = fieldsOf(it, num);
  let item = items[cur.number];
  if (VERIFY) {
    if (!item) { check(false, `${it.key}: not in the project`); continue; }
    for (const [k, v] of Object.entries(want)) if (v) check(item.values[k] === v, `${it.key}: ${k} is ${item.values[k]}, expected ${v}`);
    continue;
  }
  if (!item) act(`add #${cur.number} to the project`, () => {
    const id = gql('mutation($p:ID!,$c:ID!){ addProjectV2ItemById(input:{projectId:$p,contentId:$c}){ item{ id } } }', { p: P.id, c: cur.node_id }).addProjectV2ItemById.item.id;
    item = items[cur.number] = { id, values: {} };
  });
  if (!item) item = { id: null, values: {} };
  for (const [k, v] of Object.entries(want)) {
    if (!v || item.values[k]) continue; // fill only when empty
    if (!allExist && /\{\{N\d+\}\}/.test(it.schedule || '') && k === 'Schedule note') continue;
    act(`#${cur.number} ${k} = ${v}`, () => {
      const f = fields[k];
      const value = f.options ? { singleSelectOptionId: f.options.find(o => o.name === v).id } : { text: v };
      gql('mutation($p:ID!,$i:ID!,$f:ID!,$v:ProjectV2FieldValue!){ updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:$v}){ projectV2Item{ id } } }', { p: P.id, i: item.id, f: f.id, v: value });
    });
  }
}

// ---------- report ----------
const mapping = plan.issues.map(it => `${it.key}=${num[it.key] ? '#' + num[it.key] : '?'}`).join(' ');
log(`map ${mapping}`);
if (VERIFY) {
  if (problems.length) die(`${problems.length} problems`);
  log('DONE verify'); console.log(`VERIFIED ${mapping} (log: ${LOG})`);
} else {
  log(`DONE ${changes} ${APPLY ? 'changes made' : 'changes pending'}`);
  console.log(`${APPLY ? 'APPLIED' : 'DRY RUN'}: ${changes} ${APPLY ? 'changes' : 'pending changes'}; ${mapping} (log: ${LOG})`);
}
