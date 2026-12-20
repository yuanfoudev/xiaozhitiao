'use strict';
// XZT-REMOTE-001. Shared by the desktop plugin and the opt-in CLI only.
// No browser session, cookie jar, automatic redirects or ambient proxy.
const net=require('node:net');
const dns=require('node:dns');
const http=require('node:http');
const https=require('node:https');

const reserved=new net.BlockList();
for(const [ip,prefix] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',3],['2001::',23],['2001:db8::',32],
  ['2002::',16],['3fff::',20]
])reserved.addSubnet(ip,prefix,ip.includes(':')?'ipv6':'ipv4');

function publicIP(ip) {
  const family=net.isIP(ip);
  return (family===4 || (family===6 && /^[23]/.test(ip))) &&
    !reserved.check(ip,family===6?'ipv6':'ipv4');
}

function destination(raw,base) {
  if(!raw || raw.length>16384 || /[\x00-\x20\\]/.test(raw))throw Error('address');
  const url=new URL(raw,base);
  const host=url.hostname.replace(/^\[|\]$/g,'');
  if(!['http:','https:'].includes(url.protocol) || url.username || url.password ||
    (base?.protocol==='https:' && url.protocol!=='https:') ||
    (net.isIP(host) ? !publicIP(host) :
      !host.replace(/\.$/,'').includes('.') || /\.(localhost|local|internal|lan|home|invalid|onion|arpa)\.?$/i.test(host)))
    throw Error('address');
  url.hash='';
  return url;
}

// A system tunnel may synthesize benchmark IPs. Accept only a hostname
// mapped back by that same local resolver, with HTTPS certificate validation.
// Never allow a literal benchmark IP, plaintext or an external resolver fallback.
const tunnelIP=ip=>/^198\.(18|19)\./.test(ip) && net.isIPv4(ip);
function checkedLookup(secure,verified){
  return (host,options,callback)=>{
    dns.lookup(host,{all:true},async(err,answers)=>{
      if(err || !answers.length)return callback(Error('address'));
      let records=answers.filter(a=>publicIP(a.address));
      if(!records.length && secure && answers.every(a=>tunnelIP(a.address)) &&
        dns.getServers().some(tunnelIP)){
        const address=answers[0].address;
        try {
          const names=await dns.promises.reverse(address);
          if(names.some(n=>n.toLowerCase()===host.toLowerCase())){
            verified.add(address);
            records=[answers[0]];
          }
        } catch { /* unverifiable proxy mapping */ }
      }
      if(!records.length)return callback(Error('address'));
      if(options.all)return callback(null,records);
      const a=records.find(a=>a.family===4)||records[0];
      callback(null,a.address,a.family);
    });
  };
}

function get(url,quota,signal) {
  const secure=url.protocol==='https:';
  const client=secure?https:http;
  const verified=new Set();
  const lookup=checkedLookup(secure,verified);
  const headers={Accept:'image/png,image/jpeg,image/webp',
    'User-Agent':'Xiaozhitiao (https://github.com/yuanfoudev/xiaozhitiao)'};
  return new Promise((resolve,reject)=>{
    const req=client.get(url,{lookup,agent:false,signal,headers,rejectUnauthorized:true,maxHeaderSize:16384},async res=>{
      try {
        const peer=res.socket.remoteAddress;
        if(!publicIP(peer) && !(secure && res.socket.authorized && verified.has(peer)))throw Error('address');
        if([301,302,303,307,308].includes(res.statusCode))
          return resolve(destination(res.headers.location,url));
        const limit=Math.min(quota.bytes,16*1024*1024);
        if(res.statusCode!==200 || +res.headers['content-length']>limit)throw Error('response');
        const chunks=[];
        let size=0;
        for await(const part of res){
          size+=part.length;
          quota.bytes-=part.length;
          if(size>limit)throw Error('size');
          chunks.push(part);
        }
        if(!res.complete)throw Error('incomplete');
        resolve(Buffer.concat(chunks,size));
      } catch(e){reject(e);}
      finally {res.destroy();}
    });
    req.on('error',reject);
    req.on('upgrade',(_,socket)=>{socket.destroy();reject(Error('upgrade'));});
  });
}

function batch(parent) {
  const quota={bytes:32*1024*1024};
  const end=Date.now()+30000;
  let count=0;
  return async raw=>{
    if(++count>64 || quota.bytes<=0 || Date.now()>=end || parent?.aborted)throw Error('limit');
    const controller=new AbortController();
    const abort=()=>controller.abort();
    parent?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,Math.min(8000,end-Date.now()));
    try {
      let url=destination(raw);
      for(let hop=0;hop<=3;hop++){
        const reply=await get(url,quota,controller.signal);
        if(Buffer.isBuffer(reply))return reply;
        url=reply;
      }
      throw Error('redirects');
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener('abort',abort);
    }
  };
}

// Check dimensions before asking the browser to allocate decoded pixels.
function dimensions(b) {
  if(b.length>=24 && b.readBigUInt64BE(0)===0x89504e470d0a1a0an && b.toString('ascii',12,16)==='IHDR')
    return [b.readUInt32BE(16),b.readUInt32BE(20),'image/png'];
  if(b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP') {
    const kind=b.toString('ascii',12,16);
    if(kind==='VP8X' && !(b[20]&2))return [1+b.readUIntLE(24,3),1+b.readUIntLE(27,3),'image/webp'];
    if(kind==='VP8 ')return [b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383,'image/webp'];
    if(kind==='VP8L')return [1+(b.readUInt16LE(21)&16383),1+((b.readUIntLE(22,3)>>6)&16383),'image/webp'];
  }
  if(b[0]===255 && b[1]===216) {
    let i=2;
    while(i<b.length && b[i++]===255) {
      while(b[i]===255)i++;
      const id=b[i++], len=b.readUInt16BE(i);
      if(len<2 || id===218)break;
      if([192,193,194,195].includes(id))return [b.readUInt16BE(i+5),b.readUInt16BE(i+3),'image/jpeg'];
      i+=len;
    }
  }
  throw Error('unsupported');
}

function inspect(bytes,budget){
  const [w,h,type]=dimensions(bytes);
  if(!w || !h || w*h>24000000 || w*h>budget || Math.max(w,h)>32768)throw Error('size');
  return {w,h,type};
}
module.exports={batch,dimensions,inspect,publicIP,destination};
