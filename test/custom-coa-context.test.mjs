import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {prepareWorkspaceSync, CUSTOM_POLICY} from '../scripts/custom-coa-context.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'custom-coa-context-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const app = path.join(root, 'app'), workspace = path.join(root, 'workspace');
  for (const base of [app, workspace]) {
    fs.mkdirSync(path.join(base, 'skills', 'tegridy-coa-lookup'), {recursive:true});
    fs.mkdirSync(path.join(base, 'skills', 'other'), {recursive:true});
    fs.writeFileSync(path.join(base, 'AGENTS.md'), base === app ? 'Packaged rules' : 'Live owner concise reply rules');
    fs.writeFileSync(path.join(base, 'LORE.md'), base === app ? 'Packaged lore' : 'Live owner lore');
    fs.writeFileSync(path.join(base, 'skills', 'tegridy-coa-lookup', 'SKILL.md'), '---\nname: tegridy-coa-lookup\n---\n\n# Telegram COA Lookup\nLive custom style');
    fs.writeFileSync(path.join(base, 'skills', 'other', 'SKILL.md'), base === app ? 'Packaged unrelated skill' : 'Live unrelated skill');
  }
  fs.writeFileSync(path.join(workspace, 'MEMORY.md'), 'Preserve memory');
  fs.writeFileSync(path.join(workspace, 'knowledge_base.json'), '{"version":999}');
  function sync() {
    const finish = prepareWorkspaceSync(workspace, app);
    for (const p of ['AGENTS.md', 'LORE.md', 'skills']) fs.cpSync(path.join(app, p), path.join(workspace, p), {recursive:true,force:true});
    finish();
  }
  return {app, workspace, sync, read:p=>fs.readFileSync(path.join(workspace,p),'utf8')};
}

test('first migration preserves live owner rules, lore, skills, memory and KB', t => {
  const f = fixture(t);
  f.sync();
  assert.match(f.read('AGENTS.md'), /Live owner concise reply rules/);
  assert.ok(f.read('AGENTS.md').startsWith(CUSTOM_POLICY));
  assert.equal(f.read('LORE.md'), 'Live owner lore');
  assert.equal(f.read('skills/other/SKILL.md'), 'Live unrelated skill');
  assert.equal(f.read('MEMORY.md'), 'Preserve memory');
  assert.equal(f.read('knowledge_base.json'), '{"version":999}');
  assert.equal(fs.readdirSync(path.join(f.workspace,'backups')).length, 1);
});

test('repeat deploy preserves later owner edits and never stacks custom rules', t => {
  const f = fixture(t);
  f.sync();
  fs.appendFileSync(path.join(f.workspace,'AGENTS.md'), '\nNew live preference');
  f.sync();
  f.sync();
  assert.match(f.read('AGENTS.md'), /New live preference/);
  assert.equal((f.read('AGENTS.md').match(/custom-coa-policy:start/g)||[]).length, 1);
  assert.equal((f.read('skills/tegridy-coa-lookup/SKILL.md').match(/custom-coa-skill:start/g)||[]).length, 1);
});

test('skill frontmatter remains first and custom lookup requires explicit intent', t => {
  const f = fixture(t);
  f.sync();
  const skill = f.read('skills/tegridy-coa-lookup/SKILL.md');
  assert.ok(skill.startsWith('---\nname: tegridy-coa-lookup\n---\n'));
  assert.match(skill, /Only when the user explicitly asks/);
  assert.match(skill, /custom <product>/);
  assert.match(f.read('AGENTS.md'), /A GB clarification is not a request for customs/);
});

test('an intentional packaged change still updates that specific file', t => {
  const f = fixture(t);
  f.sync();
  fs.writeFileSync(path.join(f.app,'AGENTS.md'), 'Intentional new packaged behavior');
  f.sync();
  assert.match(f.read('AGENTS.md'), /Intentional new packaged behavior/);
  assert.doesNotMatch(f.read('AGENTS.md'), /Live owner concise reply rules/);
  assert.equal(f.read('skills/other/SKILL.md'), 'Live unrelated skill');
});

test('runtime image includes the context module imported by the wrapper', () => {
  const docker = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(docker, /^COPY scripts\/custom-coa-context\.mjs \/app\/scripts\/custom-coa-context\.mjs$/m);
});
