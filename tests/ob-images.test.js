'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {snapshot}=require('../obsidian/selection');
const {input}=require('../obsidian/support');
const {loadImages,dimensions,placeImages}=require('../obsidian/images');

const origin='notes/test.md';
test('only complete selected local embeds survive privacy filtering',()=>{
  const raw='---\nx: ![[meta.jpg]]\n---\n%%![[hidden.jpg]]%%\n![[a.png|400]]\n![x](../pic%20b.webp)\n![[c.jpg]]';
  const s=input(raw,undefined,origin);
  assert.deepEqual(s.attachments.map(a=>a.link),['a.png','../pic b.webp','c.jpg']);
  const start=raw.indexOf('![[a');
  const part=input(raw,[{from:start,to:raw.indexOf('400')}],origin);
  assert.equal(part.attachments,undefined);
  assert.ok(part.warning && !part.text.includes('a.png'));
  assert.equal(input(raw,[{from:start,to:raw.indexOf('\n![x]')}],origin).attachments.length,1);
});
test('code, table, private links and non-image embeds never request files',()=>{
  for(const raw of ['![](file:///a.jpg)','![](%2Ftmp/a.png)','![[x.pdf]]',
    '![[note]]','![[a.svg]]','[![x](foo.png)](hidden)','a|b\n---|---\n![[a.png]]|b',
    '\x60![[a.png]]\x60','~~~\n![[a.png]]\n~~~']){
    const s=input(raw,undefined,origin);
    assert.ok(s.warning);assert.equal(s.attachments,undefined);
  }
});
test('real paths stay inside vault and repeated images decode once',async t=>{
  const dir=await fs.mkdtemp(join(tmpdir(),'xzt55-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const root=join(dir,'vault');
  await fs.mkdir(root);
  await fs.writeFile(join(root,'a.png'),'fixture');
  await fs.writeFile(join(dir,'outside.png'),'private');
  await fs.symlink(join(dir,'outside.png'),join(root,'escape.png'));
  const get=path=>({path,extension:'png'});
  const app={metadataCache:{getFirstLinkpathDest:get},vault:{getAbstractFileByPath:get,adapter:{getBasePath:()=>root}}};
  let calls=0;
  const s=await loadImages(input('![[a.png]]\n![](../a.png)\n![[escape.png]]\n![](../../outside.png)\n![[missing.png]]',undefined,origin),app,async file=>{
    calls++;assert.equal(file,await fs.realpath(join(root,'a.png')));return {width:320,height:200};
  });
  assert.equal(calls,1);assert.equal(s.images.size,2);assert.match(s.warning,/本地/);
  assert.equal(s.text.match(/〔嵌入内容〕/g).length,3);
});
test('preflight rejects invalid data and detects huge PNG before decoding',()=>{
  assert.throws(()=>dimensions(Buffer.from('<svg/>')));
  const b=Buffer.from('89504e470d0a1a0a0000000d494844520000ffff0000ffff','hex');
  assert.deepEqual(dimensions(b),[65535,65535,'image/png']);
});
test('portrait image stays on one page with correct proportions and centered',()=>{
  const blocks=[{text:'pic',kind:'body'}];
  placeImages(blocks,new Map([['pic',{width:100,height:500}]]),{x:60,top:100,unsignedBottom:900,styles:{body:{gap:18}}});
  let box;
  blocks[0].paint({drawImage(img,...args){box=args;}},{y:100});
  const [x,y,w,h]=box;assert.ok(h<=800);assert.equal(w*5,h);assert.equal(2*x+w,1080);assert.equal(y,100);
});
test('disjoint ranges omit intervening private image and use document order',()=>{
  const raw='first\n![[hidden.png]]\nlast';
  const editor={getValue:()=>raw,somethingSelected:()=>true,posToOffset:n=>n,listSelections:()=>[{anchor:raw.length,head:raw.length-4},{anchor:0,head:5}]};
  const s=snapshot({editor,file:{path:origin},getMode:()=>'source'},'copy');
  assert.equal(s.text,'first\n\nlast');assert.equal(s.attachments,undefined);
});

const {destination,publicIP,batch,inspect}=require('../src/remote-images');
test('uPic public destinations keep query strings, percent escapes and extensionless URLs',async()=>{
  const hosts=['cdn.cos.ap-shanghai.myqcloud.com','custom.example.com','raw.githubusercontent.com',
    'i.imgur.com','lsky.example.com','bucket.oss-cn-hangzhou.aliyuncs.com','cdn.qiniu.com',
    's3.example.com','i.s.ee','dav.example.com'];
  const urls=hosts.map(host=>'https://'+host+'/a%2Fb%20c(1)?w=800&sig=x%2By%3D');
  const raw=urls.map(u=>'![图]('+u+')').join('\n');
  const s=input(raw,undefined,origin);
  assert.deepEqual(s.attachments.map(a=>a.link),urls);
  assert.ok(!s.text.includes('sig'));
  const offline=await loadImages(s,{});
  assert.equal(offline.images.size,0);
  assert.equal(offline.text.match(/〔嵌入内容〕/g).length,10);
  assert.equal(offline.attachments,undefined);
  assert.equal(input(raw,[{from:2,to:25}],origin).attachments,undefined);
  const first=raw.indexOf('\n');
  assert.deepEqual(input(raw,[{from:0,to:first}],origin).attachments.map(a=>a.link),[urls[0]]);
});
test('private addresses, userinfo, downgrade and non-http redirects never qualify',()=>{
  const base=destination('https://example.com/path/a');
  for(const url of ['//127.1/img','http://example.com','https://2130706433','https://[::1]',
    'https://[::ffff:c000:101]','https://[fe80::1]','https://198.18.0.2','https://test.local',
    'https://test:secret@example.com','file:///tmp/a','data:image/png;base64,a','//169.254.169.254']){
    assert.throws(()=>destination(url,base));
  }
  assert.equal(destination('../b?sig=a%2Fb',base).href,'https://example.com/b?sig=a%2Fb');
  for(const ip of ['0.0.0.0','192.168.1.1','172.16.0.1','10.0.0.1','100.64.0.1','2001:db8::1','fc00::1','224.0.0.1'])assert.ok(!publicIP(ip));
  assert.ok(publicIP('1.1.1.1') && publicIP('2606:4700:4700::1111'));
});
test('one HTTP request per hop, no cookies, bounded body, block redirect before connecting',async t=>{
  const http=require('node:http'),{Readable}=require('node:stream'),{EventEmitter}=require('node:events');
  const paths=[];
  t.mock.method(http,'get',(url,opts,done)=>{
    paths.push(url.pathname);
    assert.equal(opts.headers.Cookie,undefined);
    const res=Readable.from([Buffer.from('body')]);
    Object.assign(res,{socket:{remoteAddress:'1.1.1.1'},complete:true,
      statusCode:({'/denied':403,'/redirect':302,'/local':302})[url.pathname]||200,
      headers:{location:url.pathname==='/local'?'//127.0.0.1':'/ok',
        'content-length':url.pathname==='/big'?17*1024*1024:4}});
    queueMicrotask(()=>done(res));
    return new EventEmitter();
  });
  const fetch=batch();
  assert.equal(String(await fetch('http://example.com/redirect')),'body');
  for(const p of ['local','denied','big'])await assert.rejects(fetch('http://example.com/'+p));
  assert.deepEqual(paths,['/redirect','/ok','/local','/denied','/big']);
  assert.throws(()=>inspect(Buffer.from('<html>'),48000000));
  assert.throws(()=>inspect(Buffer.from('89504e470d0a1a0a0000000d494844520000ffff0000ffff','hex'),48000000));
});

test('only loaded, readable DOM images in the snapshot can bypass downloads',async t=>{
  const url='https://example.org/sample.jpg';
  const raw='![]('+url+')\n![]('+url+')';
  const el={complete:true,currentSrc:url,naturalWidth:20,naturalHeight:30,
    ownerDocument:{createElement:()=>({getContext:()=>({drawImage(){},getImageData(){}})})}};
  const source=snapshot({file:{path:origin},getMode:()=>'preview',getViewData:()=>raw,
    containerEl:{querySelectorAll:()=>[el]}},'note');
  const old=global.createImageBitmap;
  t.after(()=>{if(old)global.createImageBitmap=old;else delete global.createImageBitmap;});
  let calls=0;
  global.createImageBitmap=async img=>{assert.equal(img,el);calls++;return {width:20,height:30};};
  t.mock.method(require('node:https'),'get',()=>{throw Error('unexpected request');});
  const result=await loadImages(source,{},undefined,true);
  assert.equal(calls,1);
  assert.equal(result.images.size,2);
  assert.equal(require('node:https').get.mock.callCount(),0);
  assert.equal(result.attachments,undefined);
});

test('remote examples, comments, nonselected or escaped embeds do not initiate downloads',()=>{
  const im='![](https://example.org/secret.png)';
  for(const raw of ['    '+im,'\\'+im,'~~~\n'+im+'\n~~~','`'+im+'`','a|b\n---|---\n'+im+'|b',
    '%%'+im+'%%\nvisible','<!--'+im+'-->\nvisible','---\n'+im+'\n---\nvisible']){
    assert.equal(input(raw,undefined,origin).attachments,undefined);
  }
  assert.equal(input(im+'\nvisible',[{from:im.length+1,to:im.length+8}],origin).attachments,undefined);
});

test('tunnel resolution needs matching system reverse DNS and HTTPS, private DNS is rejected',async t=>{
  const dns=require('node:dns');
  let address='198.18.0.5',answer='example.org';
  t.mock.method(dns,'lookup',(_,opts,cb)=>cb(null,[{address,family:4}]));
  t.mock.method(dns,'getServers',()=>['198.18.0.2']);
  t.mock.method(dns.promises,'reverse',async()=>[answer]);
  const {Readable}=require('node:stream'),{EventEmitter}=require('node:events');
  let connections=0;
  for(const client of [require('node:http'),require('node:https')]){
    t.mock.method(client,'get',(url,opts,done)=>{
      const req=new EventEmitter();
      queueMicrotask(()=>opts.lookup(url.hostname,{},(err,ip)=>{
        if(err)return req.emit('error',err);
        connections++;
        done(Object.assign(Readable.from([Buffer.from('ok')]),{headers:{},complete:true,statusCode:200,
          socket:{remoteAddress:ip,authorized:true}}));
      }));
      return req;
    });
  }
  const fetch=batch();
  assert.equal(String(await fetch('https://example.org/x')),'ok');
  await assert.rejects(fetch('http://example.org/x'));
  answer='other.example';
  await assert.rejects(fetch('https://example.org/x'));
  address='192.168.0.5';
  await assert.rejects(fetch('https://example.org/x'));
  assert.equal(connections,1);
});
