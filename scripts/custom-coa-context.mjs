// Preserve live owner edits when a deployment has not changed the packaged file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const CUSTOM_POLICY = "<!-- custom-coa-policy:start -->\nCUSTOM COAs - PRIORITY\nOrdinary COA requests return main Tegridy reports only. Never mention or link custom COAs unless the current or immediately pending user request explicitly asks for them. A GB clarification is not a request for customs. Mentions in captions or previous bot replies do not authorize adding customs. For explicit custom requests require GB and product, query \"custom <product>\", and return only the matching collection's Telegram link. Certificates and names are not indexed; do not offer a name lookup or interpret custom results.\n<!-- custom-coa-policy:end -->\n\n";
export const CUSTOM_SKILL = "<!-- custom-coa-skill:start -->\n## Custom certificate collection locations\n\nFor an ordinary COA request, including a reply that only supplies its GB, use\nthe product-only query and return main Tegridy reports. Do not append custom\nCOA links or mention that custom COAs exist.\n\nOnly when the user explicitly asks for custom COAs, use the same helper with\n`--query \"custom <product>\" --gb \"<GB>\"`. Preserve any explicitly requested\nlaboratory in this custom query. A request pending GB clarification retains its\noriginal main/custom intent; a bare GB answer never changes that intent.\n\nFor `custom_locations`, return one short sentence identifying the product/GB\nand the exact matching collection post/album link, asking the member to find\ntheir name there. These are collection locations, not individual certificates.\nDo not ask for their name, claim to have found their certificate, quote results,\nor substitute main reports. `needs_product` requires a short product question.\nIf the collection is not found, say that briefly; do not claim it does not\nexist, especially while historical discovery is incomplete. These rules take\nprecedence over the generic link format for explicit custom requests only.\n<!-- custom-coa-skill:end -->\n\n";
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

function managedFiles(root) {
  const found = ['AGENTS.md', 'LORE.md'].filter(p => fs.existsSync(path.join(root, p)));
  function walk(relative) {
    const target = path.join(root, relative);
    if (!fs.existsSync(target)) return;
    for (const entry of fs.readdirSync(target, {withFileTypes:true})) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) found.push(child);
    }
  }
  walk('skills');
  return found;
}

function withBlock(text, block, kind) {
  const pattern = new RegExp('<!-- custom-coa-' + kind + ':start -->[\\s\\S]*?<!-- custom-coa-' + kind + ':end -->\\s*', 'g');
  const clean = text.replace(pattern, '');
  if (kind === 'skill' && clean.startsWith('---\n')) {
    const end = clean.indexOf('\n---\n', 4);
    if (end >= 0) return clean.slice(0, end + 5) + '\n' + block + clean.slice(end + 5).trimStart();
  }
  return block + clean;
}

export function prepareWorkspaceSync(workspace, packagedRoot) {
  const statePath = path.join(workspace, '.managed-file-baselines.json');
  let prior = null;
  if (fs.existsSync(statePath)) prior = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const packaged = {}, preserved = [];
  for (const relative of managedFiles(packagedRoot)) {
    const digest = hash(fs.readFileSync(path.join(packagedRoot, relative)));
    packaged[relative] = digest;
    const destination = path.join(workspace, relative);
    if (fs.existsSync(destination) && (!prior || prior[relative] === digest)) {
      preserved.push({relative, data:fs.readFileSync(destination)});
    }
  }
  // Back up before the wrapper copies packaged files over the workspace.
  if (!prior && preserved.length) {
    const backup = path.join(workspace, 'backups', 'custom-coa-context-' + new Date().toISOString().replace(/[:.]/g, '-'));
    for (const item of preserved) {
      const destination = path.join(backup, item.relative);
      fs.mkdirSync(path.dirname(destination), {recursive:true});
      fs.writeFileSync(destination, item.data, {mode:0o600});
    }
  }
  return function finishManagedSync() {
    for (const item of preserved) {
      const destination = path.join(workspace, item.relative);
      fs.mkdirSync(path.dirname(destination), {recursive:true});
      fs.writeFileSync(destination, item.data);
    }
    for (const [relative, block, kind] of [
      ['AGENTS.md', CUSTOM_POLICY, 'policy'],
      ['skills/tegridy-coa-lookup/SKILL.md', CUSTOM_SKILL, 'skill'],
    ]) {
      const destination = path.join(workspace, relative);
      const text = fs.readFileSync(destination, 'utf8');
      const next = withBlock(text, block, kind);
      if (text !== next) fs.writeFileSync(destination, next);
    }
    const temporary = statePath + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(packaged), {mode:0o600});
    fs.renameSync(temporary, statePath);
  };
}

