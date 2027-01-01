// JR-037.05 pinned-source metadata analysis only. Never run or publish upstream scripts.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, lstatSync, realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
const PIN='44eab09081ef0f6c5f3eaabd1897a588ad7d9e50';
function maskRuneScript(input) {
  let out='', state='code';
  for (let i=0;i<input.length;i++) {
    const c=input[i], n=input[i+1];
    if(state==='line'){if(c==='\n'){out+='\n';state='code';}else out+=' ';continue;}
    if(state==='block'){if(c==='*'&&n==='/'){out+='  ';i++;state='code';}else out+=c==='\n'?'\n':' ';continue;}
    if(state==='string'){if(c==='\\'&&n!==undefined){out+=' '+(n==='\n'?'\n':' ');i++;}else if(c==='"'){out+='"';state='code';}else out+=c==='\n'?'\n':' ';continue;}
    if(c==='/'&&n==='/'){out+='  ';i++;state='line';}
    else if(c==='/'&&n==='*'){out+='  ';i++;state='block';}
    else if(c==='"'){out+='"';state='string';}
    else out+=c;
  }
  if(state==='string'||state==='block')throw Error('Unterminated source token');
  return out;
}
function parseRuneScripts(input,path) {
  const text=maskRuneScript(input.replace(/^\uFEFF/,''));
  const result=[];let active=null;
  const lines=text.split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
    const line=lines[i], m=line.match(/^\s*\[\s*([a-zA-Z][a-zA-Z0-9_]*)(?:\s*,\s*([^\]\r\n]+?))?\s*\](.*)$/);
    if(m){active={kind:m[1].toLowerCase(),target:(m[2]||'').trim().toLowerCase(),path,line:i+1,body:m[3]+'\n'};result.push(active);}
    else {if(/^\s*\[\s*(?:opnpc|apnpc)/i.test(line))throw Error('Unparsed NPC header at '+path+':'+(i+1));if(active)active.body+=line+'\n';}
  }
  return result;
}
function bodyClass(entry, definitions, stack=new Set()) {
  const body=entry.body.trim();
  if(!body||/^(?:return(?:\(\))?\s*;\s*)+$/.test(body))return 'LITERAL_NOOP';
  if(/~(?:chatnpc|chatplayer|p_choice\d*|mesbox|chatplayer_name|chatnpc_name)\s*\(/i.test(body))return 'DIALOGUE_CALL';
  const call=body.match(/^([~@])([a-zA-Z0-9_]+)(?:\s*\(\s*\))?\s*;\s*(?:return\s*;\s*)?$/);
  if(call){const key=(call[1]==='~'?'proc':'label')+','+call[2].toLowerCase();const next=definitions.get(key)||[];
    if(next.length!==1||stack.has(key))return 'DELEGATE_UNRESOLVED';
    const visited=new Set(stack);visited.add(key);
    const nested=bodyClass(next[0],definitions,visited);
    return nested==='LITERAL_NOOP'||nested==='DELEGATED_NOOP'?'DELEGATED_NOOP':nested==='DIALOGUE_CALL'||nested==='DELEGATED_DIALOGUE'?'DELEGATED_DIALOGUE':'DELEGATE_UNRESOLVED';
  }
  return 'OTHER_LOGIC';
}
function chooseHandler(index, kind, symbol, category) {
  for(const [scope,key] of [['TYPE',symbol],['CATEGORY',category?'_'+category:''],['GLOBAL','_']]){
    if(!key)continue;
    const hits=index.get(kind+','+key)||[];
    if(hits.length)return {scope,collision:hits.length>1,refs:hits.map(h=>({path:h.path,line:h.line,kind:h.kind,target:h.target,body:bodyClass(h,index)}))};
  }
  return null;
}
function indexScripts(records) {
  const idx=new Map();
  for(const e of records){const key=e.kind+','+((/^([ao]p)npc[1-5]$/.test(e.kind)&&!e.target)?'_':e.target);if(!idx.has(key))idx.set(key,[]);idx.get(key).push(e);}
  return idx;
}
function selfTest() {
  const src='// [opnpc1,ghost]\n[opnpc1,a] ~dialogue;\n[proc,dialogue]\n~chatnpc("look // not a comment [opnpc1,ghost]");\n[opnpc1,_shop] return;\n[apnpc1] // global approach\n~empty;\n[proc,empty] return;\n[opnpc1,c] ~cycle;\n[proc,cycle] ~cycle;\n[opnpc1,d]\n/* comment */\n[opnpc1,d] return;\n[opnpc2,a] ~openshop;\n';
  const idx=indexScripts(parseRuneScripts(src,'fixture.rs2'));
  const asserts=[
    [chooseHandler(idx,'opnpc1','a','shop').scope==='TYPE','type takes precedence'],
    [chooseHandler(idx,'opnpc1','a','shop').refs[0].body==='DELEGATED_DIALOGUE','delegate dialogue'],
    [chooseHandler(idx,'opnpc1','b','shop').refs[0].body==='LITERAL_NOOP','category literal no-op'],
    [chooseHandler(idx,'apnpc1','b','shop').scope==='GLOBAL','global approach'],
    [chooseHandler(idx,'apnpc1','b','shop').refs[0].body==='DELEGATED_NOOP','delegate no-op'],
    [chooseHandler(idx,'opnpc1','c','').refs[0].body==='DELEGATE_UNRESOLVED','cycle not falsely resolved'],
    [chooseHandler(idx,'opnpc1','d','').collision===true,'collision'],
    [chooseHandler(idx,'opnpc1','ghost','')===null,'comment and quoted fake header ignored'],
    [chooseHandler(idx,'opnpc2','a','').refs[0].body==='DELEGATE_UNRESOLVED','alternate option tracked'],
    [chooseHandler(idx,'opnpc1','unknown','')===null,'missing not fabricated']
  ];
  if(asserts.some(a=>!a[0]))throw Error('Fixture failure: '+JSON.stringify(asserts));
  return asserts.length;
}

function main(){
 const {values:v}=parseArgs({options:{content:{type:'string'},audit:{type:'string'},output:{type:'string'},'self-test':{type:'boolean'}}});
 console.log('JR037 fixture assertions passed: '+selfTest());
 if(v['self-test'])return;
 if(!v.content||!v.audit||!v.output)throw Error('Require --content --audit --output');
 const root=realpathSync(v.content);
 const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',maxBuffer:20*1024*1024}).trim();
 if(git('rev-parse','HEAD')!==PIN)throw Error('Wrong pinned Content revision');
 const tree=git('ls-tree','-r','-z','HEAD','--','scripts','pack/npc.pack').split('\0').filter(Boolean).map(s=>{const m=s.match(/^(\d+) blob ([a-f0-9]{40})\t([\s\S]+)$/);if(!m)throw Error('Unexpected tracked tree record');return {mode:m[1],hash:m[2],path:m[3]};});
 const scripts=tree.filter(e=>e.path.endsWith('.rs2'));
 const configs=tree.filter(e=>e.path.endsWith('.npc')).sort((a,b)=>Number(!a.path.includes('/_unpack/'))-Number(!b.path.includes('/_unpack/'))||a.path.localeCompare(b.path));
 if(scripts.length!==1381||configs.length!==21)throw Error('Pinned source coverage mismatch');
 let nonUtf8=0;
 function read(e){const p=join(root,e.path);if(e.mode!=='100644'&&e.mode!=='100755')throw Error('Unsafe tracked source mode');if(!lstatSync(p).isFile()||realpathSync(p)!==p)throw Error('Unsafe source path');const bytes=readFileSync(p);if(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==e.hash)throw Error('Source blob mismatch: '+e.path);try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{nonUtf8++;return bytes.toString('latin1');}}
 const npcs=new Map();
 for(const f of configs){let current=null;for(const raw of read(f).split(/\r?\n/)){const line=raw.trim(),head=line.match(/^\[([a-zA-Z0-9_]+)\]$/);if(head){const key=head[1].toLowerCase();current=npcs.get(key)||{ops:{},category:''};npcs.set(key,current);continue;}if(!current)continue;const m=line.match(/^(op[1-5]|category)=(.*)$/);if(m){if(m[1]==='category')current.category=m[2].trim().toLowerCase();else current.ops[m[1]]=m[2].trim();}}}
 const packEntry=tree.find(e=>e.path==='pack/npc.pack');if(!packEntry)throw Error('Missing NPC pack');
 const pack=new Map(read(packEntry).split(/\r?\n/).map(s=>s.trim().match(/^(\d+)=(\S+)$/)).filter(Boolean).map(m=>[m[2].toLowerCase(),Number(m[1])]));
 const records=[];for(const f of scripts)records.push(...parseRuneScripts(read(f),f.path));
 const index=indexScripts(records);
 const audit=JSON.parse(readFileSync(v.audit,'utf8')).unhandled_npcs;
 if(audit.length!==673||new Set(audit.map(n=>n.debugname)).size!==673)throw Error('Candidate denominator mismatch');
 const rows=[];const totals={};const bodyTotals={};
 for(const n of audit){const symbol=n.debugname.toLowerCase();const c=npcs.get(symbol);if(!c||pack.get(symbol)!==n.id||c.ops.op1?.toLowerCase()!=='talk-to')throw Error('Pinned NPC identity/option mismatch: '+symbol);
 const op=chooseHandler(index,'opnpc1',symbol,c.category),ap=chooseHandler(index,'apnpc1',symbol,c.category);
 const alternatives=[];for(let i=2;i<=5;i++){if(c.ops['op'+i]&&!/^hidden$/i.test(c.ops['op'+i])){const o=chooseHandler(index,'opnpc'+i,symbol,c.category),p=chooseHandler(index,'apnpc'+i,symbol,c.category);if(o||p)alternatives.push({option:i,op:o,ap:p});}}
 const status=op?.collision||ap?.collision?'COLLISION':op&&ap?'OP_AND_AP':op?'OP_ONLY':ap?'AP_ONLY':'NO_MATCHING_PINNED_OP1_AP1';
 totals[status]=(totals[status]||0)+1;for(const h of [op,ap])if(h)for(const ref of h.refs)bodyTotals[ref.body]=(bodyTotals[ref.body]||0)+1;
 rows.push({id:n.id,symbol,category:c.category||null,status,op,ap,alternatives});}
 const globalKeys=[...index.keys()].filter(k=>/^[ao]pnpc[1-5],_$/.test(k)).sort();
 const summary={pin:PIN,scriptFiles:scripts.length,configFiles:configs.length,nonUtf8Files:nonUtf8,scriptHeaders:records.length,distinctKeys:index.size,globalKeys,candidates:rows.length,totals,bodyTotals,alternateCandidates:rows.filter(r=>r.alternatives.length).length};
 const report={schema:'joshrs-jr037-pinned-handler-metadata-v1',summary,rows};
 writeFileSync(v.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log('JR037_SUMMARY '+JSON.stringify(summary));
 // Compact metadata only: every nonempty Talk-to result, plus per-candidate alternate option indexes.
 for(const r of rows){if(r.op||r.ap||r.alternatives.length)console.log('JR037_ROW '+JSON.stringify(r));}
 console.log('JR037_ALL_673 '+createHash('sha256').update(rows.map(r=>r.id+':'+r.symbol).join('\n')).digest('hex'));
}
main();
