// Bundle the same CommonJS modules the Node tests use. No separate engine checkout.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../',import.meta.url));
const read = file=>readFile(resolve(root,file),'utf8');
const manifest = JSON.parse(await read('manifest.json'));
// The community verifier expects main.js beside manifest.json.
const out = process.argv.includes('--root') ? root : resolve(root,'.build',manifest.id);
const modules = ['obsidian/i18n','src/themes','src/layout','src/engine','src/controls','src/pager','obsidian/math','obsidian/inline','obsidian/tables','src/remote-images','obsidian/images','src/pdf','obsidian/support','obsidian/render','obsidian/selection','obsidian/settings','obsidian/assets','obsidian/main'];
const native = new Set(['obsidian','electron','node:path','node:os','node:fs/promises','node:net','node:dns','node:http','node:https']);
const parts = ['/*!\n'+(await read('LICENSE')).trim()+'\n*/','"use strict";','const xztModules = Object.create(null);'];
// Use the product artwork and real controls, including the same size selector.
const html = await read('src/index.html');
const part = (pattern,label) => {
  const match=html.match(pattern);
  if (!match) throw Error('Missing mini tool component: '+label);
  return match[0];
};
const assets = {
  crane: part(/<svg class="mark"[\s\S]*?<\/svg>/,'crane'),
  toggle: part(/<button id="readerToggle"[\s\S]*?<\/button>/,'reader toggle'),
  panel: part(/<section id="readerPanel"[\s\S]*?<\/section>/,'reader panel')
};
parts.push('xztModules["obsidian/assets"] = '+JSON.stringify(assets)+';');
for (const id of modules) {
  if(id==='obsidian/assets') continue;
  let source=await read(id+'.js');
  // Only the desktop bundle translates the decorative Notes header.
  if(id==='src/themes')source=source.replace("'〈 备忘录'",'"〈 "+xztModules["obsidian/i18n"].t("备忘录")');
  const code = source.replace(/require\('([^']+)'\)/g,(call,spec)=>{
    if(native.has(spec)) return call;
    const dep = relative(root,resolve(root,dirname(id),spec)).replaceAll('\\','/');
    if(!modules.slice(0,modules.indexOf(id)).includes(dep)) throw Error('Unknown dependency '+spec);
    return 'xztModules['+JSON.stringify(dep)+']';
  });
  parts.push('xztModules['+JSON.stringify(id)+'] = (function(module){\n'+code+'\nreturn module.exports;\n})({exports:{}});');
}
parts.push("module.exports = xztModules['obsidian/main'];");
let css = await read('obsidian/styles.css');
// Compile a scoped subset of the mobile stylesheet. No global selectors or
// app-wide button styles are injected into the vault.
const mobile = await read('src/style.css');
function slice(from,to) {
  const i=mobile.indexOf(from),j=mobile.indexOf(to,i+from.length);
  if(i<0 || j<0) throw Error('Missing shared stylesheet section: '+from);
  return mobile.slice(i,j);
}
const common=[
  slice('.swatches { margin:', '#result:not([hidden])'),
  slice('#dots { flex:', '#viewport {'),
  slice('#readerToggle {','#outputActions #save'),
  slice('#readerPanel {','#reflowHint {'),
  slice('@media (prefers-reduced-motion: no-preference) {\n  button', '@media (prefers-reduced-motion: reduce) {\n  .switch'),
  slice('#crane {\n', '  #rewardSheet[aria-hidden=false] #rewardMark')+'}',
  slice('@keyframes crane-lift','@keyframes crane-arrive'),
].join('\n').replace(/#(dots|readerToggle|readerPanel|previewThemes|panelGrip|fontSizes|size-small|size-medium|size-large|crane|rewardMark)\b/g,'.xzt-$1')
 .replaceAll('crane-', 'xzt-crane-').replaceAll('reader-in','xzt-reader-in');
css='.xzt-modal {\n'+common+'\n}\n'+css;
const fontRoot='src/assets/fonts/';
css+='\n/* '+(await read(fontRoot+'OFL.json')).replaceAll('*/','* /')+' */\n';
for (const [weight,name] of [[500,'Medium'],[700,'Bold']]) {
  const font=await readFile(resolve(root,fontRoot+'NotoSerifSC-'+name+'.subset.woff2'));
  css+='@font-face{font-family:XztSerif;font-weight:'+weight+';src:url(data:font/woff2;base64,'+font.toString('base64')+') format("woff2")}\n';
}
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'main.js'),parts.join('\n'));
await writeFile(resolve(out,'styles.css'),css);
if (out !== root) await copyFile(resolve(root,'manifest.json'),resolve(out,'manifest.json'));
console.log(out);
