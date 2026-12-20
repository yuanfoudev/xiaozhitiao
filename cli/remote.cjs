'use strict';
// URLs enter via stdin only. Never print failed URLs, paths or auth parameters.
const {batch,inspect}=require('../src/remote-images');
async function run() {
  const download=batch();
  let input='', pixels=48000000;
  process.stdin.setEncoding('utf8');
  for await(const part of process.stdin)input+=part;
  const results=[];
  for(const url of JSON.parse(input)){
    try {
      const bytes=await download(url);
      const {w,h,type}=inspect(bytes,pixels);
      pixels-=w*h;
      results.push({src:'data:'+type+';base64,'+bytes.toString('base64'),pixels:w*h});
    } catch {results.push(null);}
  }
  process.stdout.write(JSON.stringify(results));
}
run().catch(()=>{process.exitCode=1;});
