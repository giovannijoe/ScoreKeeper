import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'project-ops-test-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const cert = join(temp, 'recipient.pem');
const key = join(temp, 'recipient.key');
const keygen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-days', '1',
  '-subj', '/CN=Project test recipient', '-keyout', key, '-out', cert]);
assert.equal(keygen.status, 0, 'generate encryption test certificate');

const stub = String.raw`#!/usr/bin/env node
const fs = require('node:fs');
const file = process.env.FAKE_GH_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const [domain, command] = args;
const value = flag => args[args.indexOf(flag) + 1];
const write = data => console.log(JSON.stringify(data));
const save = () => fs.writeFileSync(file, JSON.stringify(state));
if (domain === 'project' && args.includes('--owner') && value('--owner') !== '@me') {
  console.error('Expected the authenticated user as the Project owner');
  process.exit(1);
}
if (domain === 'auth') {
  console.error("  - Token scopes: '" + state.scope + "'");
} else if (domain === 'api') {
  console.log(state.viewer ?? 'giovannijoe');
} else if (domain === 'issue') {
  write({ url: args[2] });
} else if (command === 'view') {
  if (state.viewError) {
    console.error(state.viewError);
    process.exit(1);
  }
  write({ title: 'Diamond Ledger', id: 'project-test' });
} else if (command === 'field-list') {
  if (args.includes('--jq')) {
    const query = value('--jq');
    if (query.endsWith(' | .id') && !query.includes('.options[]')) console.log('status');
    else console.log('awaiting-release');
  } else {
    write({ fields: state.fields, totalCount: state.fields.length });
  }
} else if (command === 'item-list') {
  write({ items: state.items, totalCount: state.items.length });
} else if (command === 'item-add') {
  const url = value('--url');
  const saved = state.items.find(item => item.content.url === url);
  const outputItem = item => args.includes('--jq') ? console.log(item.id) : write(item);
  if (saved) {
    outputItem(saved);
  } else {
    const item = { id: url.split('/').at(-1), content: { type: 'Issue', url } };
    state.items.push(item);
    state.writes.push(['add', item.id]);
    save();
    outputItem(item);
  }
} else if (command === 'item-edit') {
  const item = state.items.find(candidate => candidate.id === value('--id'));
  const field = state.fields.find(candidate => candidate.id === value('--field-id'));
  const fieldKey = field.name[0].toLowerCase() + field.name.slice(1);
  if (args.includes('--clear')) delete item[fieldKey];
  else if (args.includes('--text')) item[fieldKey] = value('--text');
  else item[fieldKey] = field.options.find(option => option.id === value('--single-select-option-id')).name;
  state.writes.push([item.id, field.name]);
  save();
} else {
  process.exit(2);
}
`;
writeFileSync(join(temp, 'gh'), stub, { mode: 0o700 });

function select(id, name, options) {
  return { id, name, type: 'ProjectV2SingleSelectField', options: options.map(([optionId, label]) => ({ id: optionId, name: label })) };
}

function fixture() {
  return {
    scope: 'project',
    writes: [],
    fields: [
      select('status', 'Status', [['awaiting-release', 'Awaiting release'], ['triage', 'Triage']]),
      select('priority', 'Priority', [['p3', 'P3']]),
      select('size', 'Size', [['s', 'S']]),
      { id: 'decision', name: 'Decision refs', type: 'ProjectV2Field' },
      { id: 'legacy', name: 'Legacy ID', type: 'ProjectV2Field' },
    ],
    items: [{ id: '1', content: { type: 'Issue', url: 'https://github.com/giovannijoe/ScoreKeeper/issues/1' },
      status: 'Triage', priority: 'P3', size: 'S', 'decision refs': 'Private existing decision' }],
  };
}

const updates = [
  { issue: 1, fields: { Status: 'Awaiting release' } },
  { issue: 2, add: true, fields: { Status: 'Triage', Priority: 'P3', Size: 'S', 'Decision refs': 'Private new decision',
    'Legacy ID': null, Spec: 'example-spec' } },
];

function execute(state, batch = updates) {
  const work = mkdtempSync(join(temp, 'run-'));
  const stateFile = join(work, 'state.json');
  const event = join(work, 'event.json');
  const report = join(work, 'report.der');
  writeFileSync(stateFile, JSON.stringify(state));
  writeFileSync(event, JSON.stringify({ inputs: { updates: JSON.stringify(batch), report_certificate: readFileSync(cert, 'utf8') } }));
  const run = spawnSync(process.execPath, ['scripts/ops/project-ops.mjs', event, report], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, PATH: `${temp}${delimiter}${process.env.PATH}`, GH_TOKEN: 'test-token',
      SK_LOG_DIR: work, FAKE_GH_STATE: stateFile },
  });
  const decoded = spawnSync('openssl', ['cms', '-decrypt', '-inform', 'DER', '-in', report,
    '-recip', cert, '-inkey', key], { encoding: 'utf8' });
  assert.equal(decoded.status, 0, run.stderr || decoded.stderr);
  assert.doesNotMatch(run.stdout + run.stderr, /Private|test-token/);
  return { status: run.status, state: JSON.parse(readFileSync(stateFile)), report: JSON.parse(decoded.stdout) };
}

test('sets exact values, preserves untouched fields, and reports optional Spec absence privately', () => {
  const result = execute(fixture());
  assert.equal(result.status, 0, result.report.error);
  assert.equal(result.report.phase, 'verified');
  assert.deepEqual(result.state.writes, [['1', 'Status'], ['add', '2'], ['2', 'Status'], ['2', 'Priority'], ['2', 'Size'], ['2', 'Decision refs']]);
  assert.equal(result.report.items[0].fields['Decision refs'], 'Private existing decision');
  assert.equal(result.report.items[1].fields['Legacy ID'], null);
  assert.deepEqual(result.report.skipped, [{ issue: 2, field: 'Spec', reason: 'Spec field does not exist.' }]);
  result.state.writes = [];
  assert.deepEqual(execute(result.state).state.writes, [], 'a retry makes no additional writes');
});

test('checks every option before any writes', () => {
  const bad = structuredClone(updates);
  bad[1].fields.Size = 'Unknown size';
  const result = execute(fixture(), bad);
  assert.equal(result.status, 1);
  assert.equal(result.report.phase, 'preflight');
  assert.match(result.report.error, /Size has no option named "Unknown size"/);
  assert.deepEqual(result.state.writes, []);
});

test('sets Spec when present and clears a populated Legacy ID', () => {
  const state = fixture();
  state.items[0]['legacy ID'] = 'EXAMPLE-1';
  state.fields.push({ id: 'spec', name: 'Spec', type: 'ProjectV2Field' });
  const result = execute(state, [{ issue: 1, fields: { 'Legacy ID': null, Spec: 'example-spec' } }]);
  assert.equal(result.status, 0, result.report.error);
  assert.deepEqual(result.state.writes, [['1', 'Legacy ID'], ['1', 'Spec']]);
  assert.equal(result.report.items[0].fields['Legacy ID'], null);
  assert.equal(result.report.items[0].fields.Spec, 'example-spec');
});

test('stops when the credential only has read scope', () => {
  const state = fixture();
  state.scope = 'read:project';
  const result = execute(state);
  assert.equal(result.status, 1);
  assert.equal(result.report.phase, 'preflight');
  assert.match(result.report.error, /does not list the project scope/);
  assert.deepEqual(result.state.writes, []);
});

test('rejects another token owner before writing', () => {
  const state = fixture();
  state.viewer = 'other-account';
  const result = execute(state);
  assert.equal(result.status, 1);
  assert.match(result.report.error, /must belong to giovannijoe/);
  assert.deepEqual(result.state.writes, []);
});

test('preserves the reason for a lookup failure only in the encrypted report', () => {
  const state = fixture();
  state.viewError = 'Private lookup error, credential: test-token';
  const result = execute(state);
  assert.equal(result.status, 1);
  assert.match(result.report.error, /Private lookup error, credential: \[redacted\]/);
  assert.doesNotMatch(result.report.error, /test-token/);
  assert.deepEqual(result.state.writes, []);
});
