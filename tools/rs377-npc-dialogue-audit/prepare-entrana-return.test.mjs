import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareEntranaReturn } from './prepare-entrana-return.mjs';

const source = '[opnpc1,shipmonk2]\n~chatnpc("fixture");\ndef_int $option = ~p_choice2("one", 1, "two", 2);\nif($option = 1){\n  ~set_sail("fixture");\n}\n';
const canonical = [{type:'opnpc1',target:'shipmonk2'}];
const proc = 'joshrs_entrana_return_dialogue';
const names = ['shipmonk2','shipmonk2_b','shipmonk2_c'];

test('three NPCs delegate to the same unchanged existing conversation and sailing call', () => {
  const result = prepareEntranaReturn(source,canonical);
  for (const name of names) assert.ok(result.includes(`[opnpc1,${name}]\n~${proc};`));
  assert.ok(result.endsWith(source.split('\n').slice(1).join('\n')));
  assert.equal(result.split('~set_sail(').length,2);
});
for (const [label,headers] of [
  ['existing direct alias',[...canonical,{type:'opnpc1',target:names[1]}]],
  ['existing approach alias',[...canonical,{type:'apnpc1',target:names[2]}]],
  ['duplicate canonical',[...canonical,...canonical]],
  ['procedure collision',[...canonical,{type:'proc',target:proc}]]
]) test('reject '+label,()=>assert.throws(()=>prepareEntranaReturn(source,headers)));
test('reject changed canonical structure',()=>assert.throws(()=>prepareEntranaReturn('[opnpc1,shipmonk2]\n~chatnpc("fixture");\n',canonical)));
test('reject additional script trigger',()=>assert.throws(()=>prepareEntranaReturn(source+'\n[proc,other]\n',canonical)));
