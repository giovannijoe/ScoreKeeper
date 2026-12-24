#!/usr/bin/env node
// Migrates docs/project/backlog.md to GitHub Issues and the "Diamond Ledger" GitHub Project (D-74).
// Plan: scripts/ops/github-migration/plan.json (titles and planning metadata). Descriptions are read verbatim from the
// pinned source commit in the plan, so a rerun produces the same issues.
//
// Usage (from a worktree of this repository; needs gh with the repo and project scopes):
//   node scripts/ops/gh-migrate-backlog.mjs                 dry run: reads GitHub, prints what it would change
//   node scripts/ops/gh-migrate-backlog.mjs --apply         creates what is missing; resumable, never duplicates
//   node scripts/ops/gh-migrate-backlog.mjs --verify [--map docs/project/github-migration-map.md]
//                                                          read-only reconciliation; optionally writes the mapping
//   node scripts/ops/gh-migrate-backlog.mjs --preview B-221  prints one rendered issue body; no GitHub calls
//   --resync (with --apply) also resets titles, milestones and project fields to the plan. Only for the migration
//   itself: after the hand-over, issues and the Project are edited by people and agents, and --resync would undo that.
//
// Idempotency: every migrated issue carries <!-- sk-legacy-id: KEY --> in its body; the script lists all issues and
// matches on that marker, never on search (which lags). Bodies are written once with <!-- sk-links-pending --> and
// rewritten with issue links on the next pass; afterwards the script leaves bodies alone. Labels are only added,
// project fields only filled when empty (unless --resync), dependencies and comments only added when missing.
// Log: ${SK_LOG_DIR:-/tmp/sk-ops}/gh-migrate-backlog.log
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const VERIFY = args.includes('--verify');
const RESYNC = args.includes('--resync');
const MAP = args.includes('--map') ? args[args.indexOf('--map') + 1] : null;
const here = dirname(fileURLToPath(import.meta.url));
const plan = JSON.parse(readFileSync(resolve(here, 'github-migration/plan.json'), 'utf8'));
const R = plan.repo;
const LOG = `${process.env.SK_LOG_DIR || '/tmp/sk-ops'}/gh-migrate-backlog.log`;
mkdirSync(dirname(LOG), { recursive: true });
writeFileSync(LOG, '');
const log = s => { writeFileSync(LOG, s + '\n', { flag: 'a' }); };
const die = s => { log('STOP ' + s); console.error('STOP ' + s + ` (log: ${LOG})`); process.exit(1); };
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const MIGRATED_ON = '2026-12-23';
log(`START gh-migrate-backlog ${new Date().toISOString()} mode=${APPLY ? 'apply' : VERIFY ? 'verify' : 'dry-run'}${RESYNC ? '+resync' : ''}`);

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
const blockers = n => { const v = JSON.parse(gh(['issue', 'view', String(n), '-R', R, '--json', 'blockedBy'])).blockedBy;
  return (Array.isArray(v) ? v : v?.nodes || []).map(x => x.number); };
const lines = argv => gh(argv).split('\n').filter(Boolean).map(l => JSON.parse(l));
let changes = 0;
const act = (what, fn) => { changes++; log((APPLY ? 'DO   ' : 'WOULD ') + what); if (APPLY) return fn(); };

// ---------- source ----------
const src = (() => {
  let text;
  try { text = execFileSync('git', ['show', `${plan.source.ref}:${plan.source.path}`], { encoding: 'utf8' }); }
  catch { die(`cannot read ${plan.source.path} at ${plan.source.ref} (git fetch origin ${plan.source.branch})`); }
  const tables = { '## Backlog': ['id', 'item', 'type', 'size', 'schedule'], '## Open questions for Giovanni': ['id', 'item', 'question'],
    '## Evidence requested from Giovanni': ['id', 'requested', 'evidence', 'purpose'] };
  const rows = {}; let cols = null; let kind = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) { cols = tables[line.trim()] || null; kind = line.trim(); continue; }
    if (!cols || !line.startsWith('| ') || line.startsWith('| ID ') || line.startsWith('|---')) continue;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(' | ').map(c => c.trim());
    if (cells.length !== cols.length) die(`row ${cells[0]}: ${cells.length} cells, expected ${cols.length}`);
    const row = Object.fromEntries(cols.map((c, i) => [c, cells[i]]));
    row.kind = kind;
    if (rows[row.id]) die(`duplicate source row ${row.id}`);
    rows[row.id] = row;
  }
  return rows;
})();
log(`source ${plan.source.path}@${plan.source.ref.slice(0, 7)}: ${Object.keys(src).length} rows`);

// Every source row needs a destination, and every plan item a source row.
for (const id of Object.keys(src)) if (!plan.items[id] && !plan.retired[id]) die(`source row ${id} has no plan entry`);
for (const [k, it] of Object.entries(plan.items)) if (!it.split && !src[k]) die(`plan item ${k} is not in the source`);

const ID_RE = /\b(B-\d{3}|JF-\d|Q-\d{2}|E-\d{2}|SK-\d{2})\b/g;
const D_RE = /\bD-\d{2}\b/g;
const uniq = a => [...new Set(a)];
function model(key) {
  const it = plan.items[key]; const row = src[key] || {};
  const description = it.description || row.item;
  const text = [description, row.schedule, row.question, row.evidence, row.purpose, ...(it.notes || [])].filter(Boolean).join(' ');
  const blockedBy = Object.entries(plan.items).filter(([, o]) => (o.blocks || []).includes(key)).map(([k]) => k);
  const size = it.size || (row.size && row.size !== '—' ? row.size : null);
  const schedule = it.schedule || row.schedule || (row.question ? 'Question for Giovanni' : row.requested ? `Requested ${row.requested}` : '');
  return { key, it, row, description, size, schedule, blockedBy, blocks: it.blocks || [],
    decisions: uniq(text.match(D_RE) || []).sort(), related: uniq((text.match(ID_RE) || []).filter(x => x !== key && x !== it.split)),
    legacy: it.legacy || key, title: it.split ? it.title : `[${key}] ${it.title}` };
}
const models = Object.keys(plan.items).map(model);

function renderBody(m, num, pending) {
  const ref = id => num[id] ? `#${num[id]} (${id})` : id;
  const { it, row } = m; const L = [`<!-- sk-legacy-id: ${m.key} -->`];
  if (pending) L.push('<!-- sk-links-pending -->');
  const meta = [`**Legacy ID:** \`${m.legacy}\``];
  if (row.type) meta.push(`**Type:** ${row.type}`);
  if (m.size) meta.push(`**Size:** ${m.size}`);
  L.push(meta.join(' · '), '');
  if (row.kind === '## Open questions for Giovanni') {
    L.push('### Question', row.question, '', `**Concerns:** ${ref(row.item)}`);
  } else if (row.kind === '## Evidence requested from Giovanni') {
    L.push(`**Requested:** ${row.requested}`, '', '### Evidence needed', row.evidence, '', '### Purpose', row.purpose);
  } else {
    L.push(`**Schedule when (from the backlog):** ${m.schedule}`, '', '### Description', m.description, '', '### Acceptance criteria',
      it.spec ? `See \`${it.spec}requirements.md\` on \`feature/v1.1-pilot-feedback\`.`
        : 'None recorded separately in the backlog; the description states the expected behaviour. Write testable criteria in the release spec when this is scheduled (`.kiro/steering/specs.md`).');
  }
  if (it.notes?.length) L.push('', '### Migration notes', ...it.notes.map(n => `- ${n}`));
  L.push('', '### References');
  if (m.decisions.length) L.push(`- Decisions: ${m.decisions.join(', ')} (\`docs/project/decisions.md\`)`);
  if (m.related.length) L.push(`- Related: ${m.related.map(ref).join(', ')}`);
  if (m.blocks.length) L.push(`- Blocks: ${m.blocks.map(ref).join(', ')}`);
  if (m.blockedBy.length) L.push(`- Blocked by: ${m.blockedBy.map(ref).join(', ')}`);
  if (it.split) L.push(`- Split from: ${ref(it.split)}`);
  L.push(`- Source: \`${plan.source.path}\` at \`${plan.source.ref.slice(0, 7)}\` (\`${plan.source.branch}\`)${it.split ? '' : `, row ${m.key}`}. Migrated ${MIGRATED_ON} (D-74).`);
  return L.join('\n');
}

if (args.includes('--preview')) { // print one rendered body and stop; no GitHub calls
  const k = args[args.indexOf('--preview') + 1]; const m = models.find(x => x.key === k) || die(`no plan item ${k}`);
  console.log(m.title + '\n\n' + renderBody(m, {}, false)); process.exit(0);
}

// ---------- GitHub state ----------
const issues = lines(['api', '--paginate', `repos/${R}/issues?state=all&per_page=100`, '--jq',
  '.[] | select(.pull_request | not) | {number, id, node_id, title, body, state, state_reason, html_url, labels: [.labels[].name], milestone: .milestone.title}']);
const byKey = {};
for (const i of issues) {
  const k = /<!-- sk-legacy-id: ([^ ]+) -->/.exec(i.body || '')?.[1];
  if (!k) continue;
  if (byKey[k]) die(`duplicate issues for ${k}: #${byKey[k].number} and #${i.number}`);
  byKey[k] = i;
}
log(`github: ${issues.length} issues, ${Object.keys(byKey).length} migrated`);
const problems = [];
const check = (ok, msg) => { if (!ok) { problems.push(msg); log('FAIL ' + msg); } };

// ---------- labels and milestones ----------
const haveLabels = new Set(lines(['api', '--paginate', `repos/${R}/labels?per_page=100`, '--jq', '.[] | {name}']).map(l => l.name));
for (const l of plan.labels) {
  if (VERIFY) check(haveLabels.has(l.name), `label ${l.name} missing`);
  else if (!haveLabels.has(l.name)) act(`create label ${l.name}`, () => rest('POST', `repos/${R}/labels`, l));
}
const milestones = Object.fromEntries(lines(['api', '--paginate', `repos/${R}/milestones?state=all&per_page=100`, '--jq', '.[] | {title, number, state}']).map(m => [m.title, m]));
for (const m of plan.milestones) {
  if (VERIFY) { check(milestones[m.title]?.state === m.state, `milestone ${m.title} missing or not ${m.state}`); continue; }
  if (!milestones[m.title]) act(`create milestone ${m.title}`, () => { milestones[m.title] = rest('POST', `repos/${R}/milestones`, { title: m.title, description: m.description }); });
}

// ---------- issues ----------
for (const m of models) {
  const it = m.it; const cur = byKey[m.key];
  if (VERIFY) {
    if (!cur) { check(false, `${m.key}: no issue`); continue; }
    check(cur.title === m.title, `${m.key}: title differs`);
    check(!cur.body.includes('sk-links-pending'), `${m.key}: links not yet written`);
    check(!m.description || cur.body.includes(m.description), `${m.key}: description not verbatim`);
    if (m.row.question) check(cur.body.includes(m.row.question), `${m.key}: question not verbatim`);
    if (m.row.evidence) check(cur.body.includes(m.row.evidence) && cur.body.includes(m.row.purpose), `${m.key}: evidence not verbatim`);
    for (const l of it.labels) check(cur.labels.includes(l), `${m.key}: label ${l} missing`);
    check((cur.milestone || null) === (it.milestone || null), `${m.key}: milestone ${cur.milestone} != ${it.milestone}`);
    check(cur.state === (it.close ? 'closed' : 'open'), `${m.key}: state ${cur.state}`);
    continue;
  }
  if (!cur) {
    act(`create issue ${m.title}`, () => {
      const ms = it.milestone ? milestones[it.milestone]?.number : undefined;
      byKey[m.key] = rest('POST', `repos/${R}/issues`, { title: m.title, body: renderBody(m, {}, true), labels: it.labels, ...(ms ? { milestone: ms } : {}) });
      byKey[m.key].labels = it.labels; byKey[m.key].milestone = it.milestone;
      sleep(1500);
    });
    continue;
  }
  const missing = it.labels.filter(l => !cur.labels.includes(l));
  if (missing.length) act(`#${cur.number} add labels ${missing}`, () => rest('POST', `repos/${R}/issues/${cur.number}/labels`, { labels: missing }));
  const patch = {};
  if (RESYNC && cur.title !== m.title) patch.title = m.title;
  if (it.milestone && (RESYNC ? cur.milestone !== it.milestone : !cur.milestone)) patch.milestone = milestones[it.milestone]?.number;
  if (Object.keys(patch).length) act(`#${cur.number} patch ${Object.keys(patch)}`, () => rest('PATCH', `repos/${R}/issues/${cur.number}`, patch));
}
const num = Object.fromEntries(Object.entries(byKey).map(([k, i]) => [k, i.number]));

if (!VERIFY) {
  // Second pass: links, dependencies, comments, closing.
  for (const m of models) {
    const cur = byKey[m.key]; if (!cur) continue;
    if ((cur.body || '').includes('sk-links-pending') && models.every(x => num[x.key]))
      act(`#${cur.number} write links`, () => rest('PATCH', `repos/${R}/issues/${cur.number}`, { body: renderBody(m, num, false) }));
    for (const b of m.blockedBy) {
      if (!num[b]) continue;
      const have = blockers(cur.number);
      if (!have.includes(num[b])) act(`#${cur.number} blocked by #${num[b]} (${b})`, () => gh(['issue', 'edit', String(cur.number), '-R', R, '--add-blocked-by', String(num[b])]));
    }
    (m.it.comments || []).forEach((c, i) => {
      const marker = `<!-- sk-comment: ${m.key}#${i} -->`;
      const have = lines(['api', '--paginate', `repos/${R}/issues/${cur.number}/comments?per_page=100`, '--jq', '.[] | {body}']).some(x => x.body.includes(marker));
      if (!have) act(`#${cur.number} add comment ${i}`, () => rest('POST', `repos/${R}/issues/${cur.number}/comments`, { body: `${marker}\n${c}` }));
    });
    if (m.it.close && cur.state !== 'closed') act(`#${cur.number} close as completed`, () => rest('PATCH', `repos/${R}/issues/${cur.number}`, { state: 'closed', state_reason: 'completed' }));
  }
  for (const m of plan.milestones) {
    const cur = milestones[m.title];
    if (m.state === 'closed' && cur && cur.state !== 'closed') act(`close milestone ${m.title}`, () => rest('PATCH', `repos/${R}/milestones/${cur.number}`, { state: 'closed' }));
  }
} else {
  // Verify dependencies and comments.
  for (const m of models) {
    const cur = byKey[m.key]; if (!cur) continue;
    if (m.blockedBy.length) {
      const have = blockers(cur.number);
      for (const b of m.blockedBy) check(have.includes(num[b]), `${m.key}: not blocked by ${b}`);
    }
    if (m.it.comments?.length) {
      const bodies = lines(['api', '--paginate', `repos/${R}/issues/${cur.number}/comments?per_page=100`, '--jq', '.[] | {body}']).map(x => x.body);
      m.it.comments.forEach((_, i) => check(bodies.some(b => b.includes(`<!-- sk-comment: ${m.key}#${i} -->`)), `${m.key}: comment ${i} missing`));
    }
  }
}

// ---------- project ----------
const user = gql('query { viewer { id login } }').viewer;
const repoId = gql('query($o:String!,$n:String!){ repository(owner:$o,name:$n){ id } }', { o: R.split('/')[0], n: R.split('/')[1] }).repository.id;
const PQ = `query($login:String!){ user(login:$login){ projectsV2(first:50){ nodes{ id number title public url shortDescription
  repositories(first:10){ nodes{ nameWithOwner } }
  fields(first:50){ nodes{ ... on ProjectV2FieldCommon{ id name dataType } ... on ProjectV2SingleSelectField{ options{ id name } } } }
  items(first:100){ nodes{ id content{ ... on Issue{ number } } fieldValues(first:30){ nodes{
    ... on ProjectV2ItemFieldTextValue{ text field{ ... on ProjectV2FieldCommon{ name } } }
    ... on ProjectV2ItemFieldSingleSelectValue{ name field{ ... on ProjectV2FieldCommon{ name } } } } } } } } } } }`;
const loadProject = () => gql(PQ, { login: plan.owner }).user.projectsV2.nodes.filter(p => p.title === plan.project.title);
let projects = loadProject();
if (projects.length > 1) die(`${projects.length} projects named ${plan.project.title}`);
let P = projects[0];
if (VERIFY) {
  check(!!P, 'project missing');
  if (P) { check(!P.public, 'project is public'); check(P.repositories.nodes.some(r => r.nameWithOwner === R), 'project not linked to the repository'); }
} else if (!P) {
  act(`create private project "${plan.project.title}" linked to ${R}`, () => {
    gql('mutation($o:ID!,$t:String!,$r:ID!){ createProjectV2(input:{ownerId:$o,title:$t,repositoryId:$r}){ projectV2{ id } } }', { o: user.id, t: plan.project.title, r: repoId });
    P = loadProject()[0];
  });
}
if (P && !VERIFY) {
  if (P.public) act('make project private', () => gql('mutation($p:ID!){ updateProjectV2(input:{projectId:$p,public:false}){ projectV2{ id } } }', { p: P.id }));
  if (P.shortDescription !== plan.project.description) act('set project description', () => gql('mutation($p:ID!,$d:String!){ updateProjectV2(input:{projectId:$p,shortDescription:$d}){ projectV2{ id } } }', { p: P.id, d: plan.project.description }));
  if (!P.repositories.nodes.some(r => r.nameWithOwner === R)) act(`link project to ${R}`, () => gql('mutation($p:ID!,$r:ID!){ linkProjectV2ToRepository(input:{projectId:$p,repositoryId:$r}){ repository{ id } } }', { p: P.id, r: repoId }));
  for (const f of plan.fields) {
    const cur = P.fields.nodes.find(x => x.name === f.name);
    const opts = (f.options || []).map(o => ({ name: o.name, color: o.color, description: o.description }));
    if (!cur) act(`create field ${f.name}`, () => gql('mutation($p:ID!,$n:String!,$t:ProjectV2CustomFieldType!,$o:[ProjectV2SingleSelectFieldOptionInput!]){ createProjectV2Field(input:{projectId:$p,name:$n,dataType:$t,singleSelectOptions:$o}){ projectV2Field{ ... on ProjectV2FieldCommon{ id } } } }',
      { p: P.id, n: f.name, t: f.text ? 'TEXT' : 'SINGLE_SELECT', o: f.text ? null : opts }));
    else if (f.options && f.options.map(o => o.name).join('|') !== cur.options.map(o => o.name).join('|'))
      act(`set options of ${f.name}`, () => gql('mutation($f:ID!,$o:[ProjectV2SingleSelectFieldOptionInput!]){ updateProjectV2Field(input:{fieldId:$f,singleSelectOptions:$o}){ projectV2Field{ ... on ProjectV2FieldCommon{ id } } } }', { f: cur.id, o: opts }));
  }
  if (APPLY) P = loadProject()[0];
}
if (P) {
  const fields = Object.fromEntries(P.fields.nodes.filter(f => f.name).map(f => [f.name, f]));
  const items = Object.fromEntries(P.items.nodes.filter(i => i.content?.number).map(i => [i.content.number,
    { id: i.id, values: Object.fromEntries(i.fieldValues.nodes.filter(v => v.field).map(v => [v.field.name, v.text ?? v.name])) }]));
  if (VERIFY) for (const f of plan.fields) {
    check(!!fields[f.name], `field ${f.name} missing`);
    if (f.options && fields[f.name]) check(f.options.map(o => o.name).join('|') === fields[f.name].options.map(o => o.name).join('|'), `field ${f.name} options differ`);
  }
  for (const m of models) {
    const cur = byKey[m.key]; if (!cur) continue;
    const want = { Status: m.it.status, Priority: m.it.priority, Size: m.size, 'Legacy ID': m.legacy, 'Schedule note': m.schedule,
      'Decision refs': m.decisions.join(', ') || null, Spec: m.it.spec || null };
    let item = items[cur.number];
    if (VERIFY) {
      if (!item) { check(false, `${m.key}: not in the project`); continue; }
      for (const [k, v] of Object.entries(want)) if (v) check(item.values[k] === v, `${m.key}: ${k} is ${item.values[k]}, expected ${v}`);
      continue;
    }
    if (!item) act(`add #${cur.number} to the project`, () => {
      const id = gql('mutation($p:ID!,$c:ID!){ addProjectV2ItemById(input:{projectId:$p,contentId:$c}){ item{ id } } }', { p: P.id, c: cur.node_id }).addProjectV2ItemById.item.id;
      item = items[cur.number] = { id, values: {} };
    });
    if (!item && !APPLY) item = { id: null, values: {} };
    for (const [k, v] of Object.entries(want)) {
      if (!v || item.values[k] === v || (item.values[k] && !RESYNC)) continue;
      const f = fields[k]; if (!f && APPLY) die(`field ${k} missing`);
      act(`#${cur.number} ${k} = ${v}`, () => {
        const value = f.options ? { singleSelectOptionId: f.options.find(o => o.name === v)?.id || die(`option ${v} of ${k} missing`) } : { text: v };
        gql('mutation($p:ID!,$i:ID!,$f:ID!,$v:ProjectV2FieldValue!){ updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:$v}){ projectV2Item{ id } } }', { p: P.id, i: item.id, f: f.id, v: value });
      });
    }
  }
}

// ---------- report ----------
if (VERIFY) {
  const ids = Object.keys(src);
  log(`reconcile: ${ids.length} source rows; ${Object.keys(plan.retired).length} retired; ${models.length} planned issues (${models.filter(m => m.it.split).length} split); ${models.filter(m => m.it.close).length} closed as completed`);
  if (MAP) {
    const out = ['# Backlog migration map', '',
      `\`docs/project/backlog.md\` was migrated to GitHub Issues and the private "${plan.project.title}" Project on ${MIGRATED_ON} (D-74). Source: \`${plan.source.ref.slice(0, 7)}\` on \`${plan.source.branch}\`. Generated by \`node scripts/ops/gh-migrate-backlog.mjs --verify --map ${MAP}\`; regenerate it rather than editing it.`, '',
      `Project: ${P?.url || '(missing)'}`, '',
      '| Legacy ID | Issue | Title | State at migration | Status | Milestone |', '|---|---|---|---|---|---|'];
    for (const m of models) {
      const c = byKey[m.key];
      out.push(`| ${m.legacy} | ${c ? `[#${c.number}](${c.html_url})` : 'missing'} | ${m.it.title.replace(/\|/g, '\\|')} | ${c?.state || '—'} | ${m.it.status} | ${m.it.milestone || '—'} |`);
    }
    for (const [id, why] of Object.entries(plan.retired)) out.push(`| ${id} | none | ${why} | retired | — | — |`);
    writeFileSync(MAP, out.join('\n') + '\n');
    log(`wrote ${MAP}`);
  }
  if (problems.length) die(`${problems.length} reconciliation problems`);
  log('DONE verify: every source row has its destination'); console.log(`VERIFIED (log: ${LOG})`);
} else {
  log(`DONE ${changes} ${APPLY ? 'changes made' : 'changes pending'}`);
  console.log(`${APPLY ? 'APPLIED' : 'DRY RUN'}: ${changes} ${APPLY ? 'changes' : 'pending changes'} (log: ${LOG})`);
}
