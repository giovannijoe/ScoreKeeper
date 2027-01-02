// Run from the repository root with the workflow_dispatch event and a report path.
// Only the encrypted report leaves the runner. Keep the matching RSA key outside GitHub.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = 'giovannijoe/ScoreKeeper';
const owner = 'giovannijoe';
const projectArgs = ['1', '--owner', '@me', '--format', 'json'];
const fieldTypes = new Map([
  ['Status', 'ProjectV2SingleSelectField'],
  ['Priority', 'ProjectV2SingleSelectField'],
  ['Size', 'ProjectV2SingleSelectField'],
  ['Decision refs', 'ProjectV2Field'],
  ['Legacy ID', 'ProjectV2Field'],
  ['Spec', 'ProjectV2Field'],
]);
const issueUrl = issue => `https://github.com/${repo}/issues/${issue}`;

// Never pass private API output, CLI arguments, or tool diagnostics into public CI logs.
function run(command, args, failure, input) {
  const result = spawnSync(command, args, { input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) {
    // Capture CLI errors for the encrypted report only. The public error names the phase.
    let details = result.stderr?.trim() || result.error?.message || '';
    if (process.env.GH_TOKEN) details = details.replaceAll(process.env.GH_TOKEN, '[redacted]');
    throw new Error(details ? `${failure}\n${details.slice(0, 1500)}` : failure);
  }
  return result.stdout + (command === 'gh' && args[0] === 'auth' ? result.stderr : '');
}

function ghJson(args) {
  return JSON.parse(run('gh', args, `GitHub CLI ${args.slice(0, 2).join(' ')} failed.`));
}

function readUpdates(input) {
  const updates = JSON.parse(input);
  if (!Array.isArray(updates) || updates.length === 0) throw new Error('Provide a non-empty update array.');
  const seen = new Set();
  for (const update of updates) {
    if (!Number.isSafeInteger(update?.issue) || update.issue < 1 || seen.has(update.issue) ||
        (update.add !== undefined && typeof update.add !== 'boolean') ||
        !update.fields || typeof update.fields !== 'object' || Array.isArray(update.fields) ||
        Object.keys(update.fields).length === 0) {
      throw new Error('Each update needs a unique positive issue number, a fields object, and an optional boolean add flag.');
    }
    seen.add(update.issue);
    for (const [name, value] of Object.entries(update.fields)) {
      const isText = fieldTypes.get(name) === 'ProjectV2Field';
      if (!fieldTypes.has(name) || !(typeof value === 'string' && value.trim() || isText && value === null)) {
        throw new Error(`Invalid field or value for #${update.issue}: ${name}.`);
      }
    }
  }
  return updates;
}

function readItems() {
  const { items, totalCount } = ghJson(['project', 'item-list', ...projectArgs, '--limit', '5000']);
  if (!Array.isArray(items) || items.length !== totalCount) throw new Error('Did not read every Project item.');
  return new Map(items.filter(item => item.content?.type === 'Issue').map(item => [item.content.url, item]));
}

function fieldValue(item, name) {
  return item?.[name[0].toLowerCase() + name.slice(1)] ?? null;
}

function prepare(updates, fields, items, skipped) {
  return updates.map(update => {
    const item = items.get(issueUrl(update.issue));
    if (!item && !update.add) throw new Error(`Issue #${update.issue} is missing from the Project.`);
    if (!item && ghJson(['issue', 'view', issueUrl(update.issue), '--json', 'url']).url !== issueUrl(update.issue)) {
      throw new Error(`Could not verify issue #${update.issue}.`);
    }
    const changes = [];
    for (const [name, value] of Object.entries(update.fields)) {
      const field = fields.find(f => f.name === name);
      if (!field && name === 'Spec') {
        skipped.push({ issue: update.issue, field: name, reason: 'Spec field does not exist.' });
        continue;
      }
      if (!field || field.type !== fieldTypes.get(name)) throw new Error(`Missing field or unexpected field type: ${name}.`);
      const option = field.options?.find(candidate => candidate.name === value);
      if (field.type === 'ProjectV2SingleSelectField' && !option) {
        throw new Error(`Issue #${update.issue}: ${name} has no option named ${JSON.stringify(value)}.`);
      }
      const flag = option ? ['--single-select-option-id', option.id] : value === null ? ['--clear'] : ['--text', value];
      changes.push({ name, value, fieldId: field.id, flag });
    }
    return { issue: update.issue, item, changes };
  });
}

function applyUpdate(entry, projectId) {
  const pending = entry.changes.filter(change => fieldValue(entry.item, change.name) !== change.value);
  const [status] = pending;
  // The existing status command looks up the option and adds the issue if needed.
  // Use the pre-resolved option ID for names its jq selector cannot safely quote.
  if (pending.length === 1 && status.name === 'Status' && !/["\\\x00-\x1f]/.test(status.value)) {
    run('bash', ['scripts/ops/gh-set-status.sh', status.value, String(entry.issue)], `Status update failed for #${entry.issue}.`);
    return;
  }
  if (entry.item && pending.length === 0) return;
  const itemId = entry.item?.id ?? ghJson(['project', 'item-add', ...projectArgs, '--url', issueUrl(entry.issue)]).id;
  if (!itemId) throw new Error(`No Project item ID returned for #${entry.issue}.`);
  for (const change of pending) {
    run('gh', ['project', 'item-edit', '--id', itemId, '--project-id', projectId, '--field-id', change.fieldId, ...change.flag],
      `${change.name} update failed for #${entry.issue}.`);
  }
}

function updateProject(input, report) {
  const updates = readUpdates(input);
  if (!process.env.GH_TOKEN) throw new Error('The project-ops environment has no GH_PROJECT_TOKEN.');
  const auth = run('gh', ['auth', 'status', '--hostname', 'github.com'], 'GitHub rejected the Project credential.');
  const scopes = auth.match(/Token scopes:\s*([^\n]+)/)?.[1].split(',').map(scope => scope.trim().replace(/^'|'$/g, ''));
  if (!scopes?.includes('project')) throw new Error('gh auth status does not list the project scope.');
  const viewer = run('gh', ['api', '--hostname', 'github.com', 'user', '--jq', '.login'], 'Could not verify the Project credential owner.').trim();
  if (viewer !== owner) throw new Error(`The Project credential must belong to ${owner}.`);
  process.env.SK_PROJECT_OWNER = '@me';
  const project = ghJson(['project', 'view', ...projectArgs]);
  if (project.title !== 'Diamond Ledger' || !project.id) throw new Error('Could not identify the Diamond Ledger Project.');
  const { fields, totalCount } = ghJson(['project', 'field-list', ...projectArgs, '--limit', '500']);
  if (!Array.isArray(fields) || fields.length !== totalCount) throw new Error('Did not read all Project fields.');
  const plan = prepare(updates, fields, readItems(), report.skipped);

  report.phase = 'apply';
  for (const entry of plan) applyUpdate(entry, project.id);
  report.phase = 'verify';
  const readback = readItems();
  report.items = plan.map(entry => {
    const item = readback.get(issueUrl(entry.issue));
    if (!item || entry.changes.some(change => fieldValue(item, change.name) !== change.value)) {
      throw new Error(`Readback did not match the request for #${entry.issue}.`);
    }
    return { issue: entry.issue, fields: Object.fromEntries([...fieldTypes.keys()].map(name => [name, fieldValue(item, name)])) };
  });
  report.phase = 'verified';
}

const directory = mkdtempSync(join(tmpdir(), 'project-ops-'));
const certificate = join(directory, 'recipient.pem');
const [, , eventPath, reportPath] = process.argv;
const report = { phase: 'preflight', skipped: [] };
function encrypt(value, path) {
  run('openssl', ['cms', '-encrypt', '-binary', '-aes-256-gcm', '-outform', 'DER', '-recip', certificate,
    '-keyopt', 'rsa_padding_mode:oaep', '-keyopt', 'rsa_oaep_md:sha256', '-out', path],
    'The readback certificate could not encrypt a report.', JSON.stringify(value));
}

try {
  const { inputs } = JSON.parse(readFileSync(eventPath, 'utf8'));
  writeFileSync(certificate, inputs.report_certificate, { mode: 0o600 });
  encrypt({}, join(directory, 'probe.der'));
  try {
    updateProject(inputs.updates, report);
  } catch (error) {
    report.error = error.message;
  }
  encrypt(report, reportPath);
  if (report.error) {
    console.error(`Project update stopped during ${report.phase}. See the encrypted report.`);
    process.exitCode = 1;
  } else {
    console.log(`Verified ${report.items.length} Project items. See the encrypted report.`);
  }
} catch {
  console.error('Could not prepare or publish the encrypted Project report.');
  process.exitCode = 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
