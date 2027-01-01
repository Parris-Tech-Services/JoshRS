// JRC gameplay lane JR-037/038, issue #36. Private review candidate only.
// No dialogue is embedded in this repository; reuse the reviewed local source.
// Never write into a selected live Content checkout or publish generated output.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, isAbsolute, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export function prepareEntranaReturn(source, headers) {
  const names = ['shipmonk2','shipmonk2_b','shipmonk2_c'];
  const proc = 'joshrs_entrana_return_dialogue';
  const relevant = headers.filter(h => /^(?:opnpc1|apnpc1)$/.test(h.type) && names.includes(h.target));
  if (relevant.length !== 1 || relevant[0].type !== 'opnpc1' || relevant[0].target !== names[0]) throw new Error('Existing or ambiguous NPC trigger; refusing replacement');
  if (headers.some(h => h.target === proc)) throw new Error('Procedure name collision');
  const pattern = /^\[opnpc1,shipmonk2\]\r?\n([\s\S]+)$/;
  const match = source.match(pattern);
  if (!match || /^\s*\[/m.test(match[1]) || !/~set_sail\(/.test(match[1]) || !/~p_choice2\(/.test(match[1])) throw new Error('Unexpected canonical return-handler structure');
  return names.map(name => `[opnpc1,${name}]\n~${proc};\n`).join('\n') + `\n[proc,${proc}]\n` + match[1];
}

const SCRIPT = 'scripts/areas/area_entrana/scripts/monk_of_entrana.rs2';
const SCRIPT_BLOB = 'a1471801efde9639e5aa4676e1c4fc734b53e5f0';
const MAP = 'maps/m44_52.jm2';
const MAP_BLOB = 'a6ffba065de2a3e7de5fcd1daae82e38bc87c02d';

function pinnedFile(root, path, expected) {
  const file = join(root, path);
  if (realpathSync(file) !== file) throw new Error('Source path is not canonical');
  const bytes = readFileSync(file);
  const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  if (hash !== expected) throw new Error('Source differs from reviewed revision: ' + path);
  return bytes.toString('utf8');
}

function scanHeaders(dir, headers = []) {
  if (realpathSync(dir) !== dir) throw new Error('Noncanonical scripts directory; incomplete scan');
  for (const entry of readdirSync(dir, {withFileTypes:true})) {
    const p = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Symlink in scripts; incomplete scan');
    if (entry.isDirectory()) scanHeaders(p, headers);
    else if (entry.isFile() && entry.name.endsWith('.rs2')) {
      for (const line of readFileSync(p,'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*\[([A-Za-z0-9_]+)\s*,\s*([A-Za-z0-9_]+)\s*\]/);
        if (m) headers.push({type:m[1].toLowerCase(),target:m[2].toLowerCase()});
      }
    }
  }
  return headers;
}

function main() {
  const {values:v} = parseArgs({options:{content:{type:'string'},out:{type:'string'},'rights-reviewed':{type:'boolean'},'dispatch-reviewed':{type:'boolean'}}});
  if (!v.content || !v.out || !v['rights-reviewed'] || !v['dispatch-reviewed']) {
    throw new Error('Require --content isolated-source --out private-new-file.rs2 --rights-reviewed --dispatch-reviewed');
  }
  const root = realpathSync(v.content);
  const out = join(realpathSync(dirname(resolve(v.out))), basename(resolve(v.out)));
  const rel = relative(root,out);
  if (!rel || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))) throw new Error('Output must be outside source tree');
  const source = pinnedFile(root,SCRIPT,SCRIPT_BLOB);
  pinnedFile(root,MAP,MAP_BLOB);
  const pack = readFileSync(join(root,'pack/npc.pack'),'utf8').split(/\r?\n/);
  for (const row of ['658=shipmonk2','2730=shipmonk2_b','2731=shipmonk2_c']) {
    if (pack.filter(x=>x.trim()===row).length !== 1) throw new Error('Unexpected NPC mapping');
  }
  const headers = scanHeaders(join(root,'scripts'));
  const result = prepareEntranaReturn(source,headers);
  writeFileSync(out,result,{flag:'wx',mode:0o600});
  console.log('Prepared private review candidate for two Entrana dock NPCs; source unchanged. Compile and playtest in isolated world before promotion.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
