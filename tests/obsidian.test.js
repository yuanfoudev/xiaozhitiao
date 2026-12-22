const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {input, preferences, exportPages} = require('../obsidian/support');

test('whole note drops frontmatter, link targets and comments', () => {
  const src = '\ufeff---\r\nsecret: test\r\n---\r\n# 读书\n[[日记/周末|周末]] [链接](https://example.org) %%私密%%';
  assert.equal(input(src).text,'# 读书\n周末 链接');
  assert.throws(()=>input('---\nx: y'),/属性/);
  assert.equal(input('> 你好\n\n---\n- 好').text,'> 你好\n\n---\n- 好');
});
test('selected-only never falls back and handles partial properties', () => {
  const s='---\nsecret: x\n---\n# 标题\n只截这里\n尾巴';
  assert.equal(input(s,[{from:s.indexOf('只'),to:s.indexOf('尾')}]).text,'只截这里');
  assert.throws(()=>input(s,[]),/选中/);
  assert.throws(()=>input(s,[{from:4,to:10}]),/正文/);
  assert.equal(input(s,[{from:0,to:s.length}]).text,'# 标题\n只截这里\n尾巴');
});
test('unsupported embeds are explicit, corrupt preferences recover',()=>{
  const r=input('正文\n![[附件.png]]');
  assert.ok(r.warning && !r.text.includes('附件.png'));
  assert.deepEqual(preferences({theme:'constructor',size:'auto'}),preferences());
});
test('uniquely named batches and no partial export after failure', async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),'xzt-obsidian-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const a=await exportPages(dir,'../目录/稿件',2,async i=>Buffer.from('img'+i));
  const b=await exportPages(dir,'../目录/稿件',1,async()=>Buffer.from('two'));
  assert.notEqual(a,b);
  assert.equal(path.dirname(a),dir);
  assert.equal((await fs.readdir(a)).length,2);
  await assert.rejects(exportPages(dir,'same',3,async i=>{if(i)throw Error('broken');return Buffer.from('ok')}));
  assert.equal((await fs.readdir(dir)).length,2);
});

test('metadata comment marker must not expose private comments',()=>{
  assert.equal(input('---\na: "%%"\n---\n正文 %%私密%%').text,'正文');
  assert.throws(()=>input('前文 %%私密%% 尾文',[{from:5,to:7}]),/正文/);
});
test('link targets with parentheses stay private, even with a partial selection',()=>{
  const text='[公开](https://a/(a)/私密) 之后';
  assert.equal(input(text).text,'公开 之后');
  assert.throws(()=>input(text,[{from:text.indexOf('私'),to:text.indexOf('密')+1}]),/正文/);
  assert.equal(input('[[私密文件|公开]]').text,'公开');
});
test('nested comments remain hidden in links and aliases, even in partial selections',()=>{
  for(const note of ['[公开 %%私密%%](https://a)','[公开 <!--私密-->](https://a)','[[文件|公开 %%私密%%]]','%%[[文件|公开]] 私密%%公开']) {
    assert.equal(input(note).text,'公开');
    const from=note.indexOf('私密');
    assert.throws(()=>input(note,[{from,to:from+2}]),/正文/);
  }
});

test('旧偏好默认长图，自定义只接受白名单参数，不修改内置主题',()=>{
  const {defaults,normalizeCustom}=require('../obsidian/support');
  assert.deepEqual(preferences({theme:'easy',size:'small'}),{...preferences(),theme:'easy',size:'small'});
  assert.deepEqual(normalizeCustom({paper:'red',ink:'#123',font:'url(abc)',padding:NaN,extra:4}),defaults);
  assert.equal(preferences({theme:'custom'}).theme,'yuanfou');
  const custom={...defaults,ink:'#123ABC',font:'serif',padding:120};
  const saved=preferences({theme:'custom',custom,mode:'pages'});
  assert.deepEqual(saved,{...preferences(),theme:'custom',custom,mode:'pages'});
  saved.custom.padding=96;
  assert.equal(custom.padding,120);
});

function mockDocument(){
  const text=[],fills=[],images=[],scales=[],rotations=[];
  const ctx={
    drawImage(...args){images.push(args);},
    scale(...args){scales.push(args);},
    rotate(angle){rotations.push(angle);},
    clip(){}, translate(){},
    measureText(s){return {actualBoundingBoxLeft:-4,actualBoundingBoxRight:36,actualBoundingBoxAscent:19,actualBoundingBoxDescent:-13,width:Array.from(s).length*parseFloat(this.font.split(' ').find(v=>v.endsWith('px')))};},
    fillRect(...args){fills.push([this.fillStyle,...args]);},
    fillText(...args){text.push([this.font,this.fillStyle,...args]);},
    createLinearGradient(){return {addColorStop(){}};},
  };
  for(const method of ['save','restore','beginPath','moveTo','arcTo','closePath','strokeRect','arc','lineTo','fill','stroke'])ctx[method]=()=>{};
  return {text,fills,images,scales,rotations,createElement:()=>({getContext:()=>ctx})};
}
test('全部主题的长图从短句到长文按内容增高，3:4 分页逐字保留',()=>{
  const {compose}=require('../obsidian/render');
  const themes=require('../src/themes');
  const before=JSON.stringify(themes);
  const source={text:'甲乙丙丁'.repeat(350)+'最后一行'};
  for(const theme of [...Object.keys(themes),'custom']){
    const doc=mockDocument(), prefs={theme,custom:{padding:98}};
    const short=compose(doc,{text:'短句'},prefs);
    assert.ok(short.height<600);
    const model=compose(doc,source,prefs);
    assert.equal(model.count,1);
    assert.equal(model.width,1080);
    assert.ok(model.height>1440);
    const canvas=model.draw(0);
    assert.equal(canvas.height,model.height);
    assert.equal(doc.fills[0][4],model.height);
    assert.equal(doc.text.filter(row=>row[2]!=='〈 备忘录').map(row=>row[2]).join(''),source.text);
    assert.ok(doc.text.at(-1)[4]<model.height-30);
    const paged=compose(doc,source,{...prefs,mode:'pages'});
    assert.equal(paged.height,1440);
    assert.ok(paged.count>1);
    doc.text.length=0;
    for(let i=0;i<paged.count;i++)paged.draw(i);
    assert.equal(doc.text.filter(row=>row[2]!=='〈 备忘录').map(row=>row[2]).join(''),source.text);
  }
  assert.equal(JSON.stringify(themes),before);
});

test('自定义样式使用实际字体、留白、行距和颜色，超长画布明确报错',()=>{
  const {compose}=require('../obsidian/render');
  const doc=mockDocument();
  const prefs={theme:'custom',custom:{paper:'#FFAAEE',ink:'#120045',padding:100,lineHeight:2,font:'classic'}};
  const model=compose(doc,{text:'一\n二'},prefs);
  model.draw(0);
  assert.equal(model.height,376);
  assert.equal(doc.fills[0][0],prefs.custom.paper);
  assert.match(doc.text[0][0],/Georgia/);
  assert.equal(doc.text[0][1],prefs.custom.ink);
  assert.equal(doc.text[0][3],100);
  assert.equal(doc.text[1][4]-doc.text[0][4],88);
  assert.throws(()=>compose(doc,{text:'行\n'.repeat(3000)},prefs),{code:'TOO_TALL'});
});

test('自定义目录直接写 PNG，同名重复导出不覆盖，渲染失败不留半组',async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),'xzt-目录 '));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const exportBatch=(render)=>exportPages(dir,'../笔记/测试',2,render,{flat:true});
  assert.equal(await exportBatch(async i=>Buffer.from('first'+i)),dir);
  await exportBatch(async i=>Buffer.from('second'+i));
  const names=await fs.readdir(dir);
  assert.equal(names.length,4);
  assert.ok(names.every(n=>/_(01|02)\.png$/.test(n)));
  const contents=await Promise.all(names.map(n=>fs.readFile(path.join(dir,n),'utf8')));
  assert.deepEqual(contents.sort(),['first0','first1','second0','second1']);
  await assert.rejects(exportBatch(async i=>{if(i)throw Error('失败');return Buffer.from('ok')}));
  assert.deepEqual((await fs.readdir(dir)).sort(),names.sort());
});

test('自定义目录拒绝相对路径、失效目录与普通文件，不自动另建目录',async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),'xzt-dir-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'file');
  await fs.writeFile(file,'protected');
  const {checkDirectory}=require('../obsidian/support');
  assert.equal(await checkDirectory(dir),dir);
  for (const item of [file,'../foo','',path.join(dir,'missing')]) {
    await assert.rejects(checkDirectory(item));
  }
  await assert.rejects(exportPages(path.join(dir,'absent'),'稿件',1,async()=>Buffer.from('x'),{flat:true}));
  assert.deepEqual(await fs.readdir(dir),['file']);
});

const {compose}=require('../obsidian/render');
test('旧配置沿用原图，新增选项安全回退，拒绝外部头像',()=>{
  const original=preferences();
  assert.deepEqual(original,{
    theme:'yuanfou',size:'medium',mode:'long',custom:null,showFilename:false,
    width:1080,format:'png',ratio:'3:4',pageNumbers:false,pdf:false,pdfCredit:false,
    author:{enabled:false,name:'',bio:'',avatar:'',align:'right',position:'bottom'},
    watermark:{enabled:false,text:'',color:'#cccccc',size:22,opacity:0.2,angle:30,density:'medium'}
  });
  for(const avatar of ['https://example.com/a.png','file:///tmp/a.png','data:image/svg+xml;base64,AAAA']){
    assert.deepEqual(preferences({width:-2,ratio:'auto',format:'svg',author:{avatar},watermark:{color:'red',size:NaN}}),original);
  }
  assert.ok(!('quick' in preferences({quick:false})));
  assert.equal(preferences({watermark:{opacity:0}}).watermark.opacity,0);
});
test('标题保留原文，选区忽略文件名，避免重复标题',()=>{
  for(const [text,selection,result] of [
    ['正文',true,'正文'],['正文',false,'文件名正文'],['# 文件名\n正文',false,'文件名正文'],
    ['# 原题\n正文',false,'文件名原题正文']
  ]){
    const doc=mockDocument();
    compose(doc,{title:'文件名',text,selection},{showFilename:true}).draw(0);
    assert.equal(doc.text.map(t=>t[2]).join(''),result);
  }
});
test('所有风格兼容署名、页码和分页尺寸，正文不丢字，署名不覆盖正文',()=>{
  const avatarImage={},text='甲乙丙丁'.repeat(130);
  for(const theme of [...Object.keys(require('../src/themes')),'custom']){
    for(const [ratio,width,height,align] of [['1:1',1080,1080,'left'],['3:4',1440,1920,'center'],['9:16',2160,3840,'right'],
      ['4:3',900,675,'left'],['16:9',900,507,'center'],['2.35:1',900,383,'right']]){
      for(const position of ['top','bottom']){
        const doc=mockDocument(),author={enabled:true,name:'署名',bio:'简介',avatar:'data:image/png;base64,AAAA',align,position};
        const model=compose(doc,{avatarImage,text},{theme,custom:{padding:180},mode:'pages',ratio,width,pageNumbers:true,author});
        assert.equal(model.width,width);
        assert.equal(model.height,height);
        if(width!==1080) assert.deepEqual(doc.scales,[[width/1080,width/1080]]);
        let content='';
        for(let i=0;i<model.count;i++){
          doc.text.length=0;
          model.draw(i);
          const rows=doc.text.filter(t=>/^[甲乙丙丁]/.test(t[2]));
          content+=rows.map(t=>t[2]).join('');
          const [,x,y]=doc.images[i];
          assert.equal(doc.images[i][0],avatarImage);
          assert.ok(align==='left'?x<200:align==='center'?x>400 && x<540:x>650);
          assert.ok(position==='top'?y+80<rows[0][4]-30:y>rows.at(-1)[4]+30);
          assert.deepEqual(doc.text.slice(-3).map(t=>t[2]),['署名','简介',(i+1)+' / '+model.count]);
          assert.ok(y+80<doc.text.at(-1)[4]-12);
        }
        assert.equal(content,text);
      }
    }
  }
});
test('长图按分辨率检查高度；水印可调密度、角度与透明度',()=>{
  const text='行\n'.repeat(250);
  assert.ok(compose(mockDocument(),{text},{}).height<32767);
  assert.ok(compose(mockDocument(),{text},{width:2160}).height>32767);
  let previous=0;
  for(const density of ['sparse','medium','dense']){
    const doc=mockDocument();
    compose(doc,{text:'正文'},{mode:'pages',watermark:{enabled:true,text:'水印',density,angle:45}}).draw(0);
    assert.ok(doc.rotations.length>previous);
    assert.ok(doc.rotations.every(a=>a===-Math.PI/4));
    previous=doc.rotations.length;
  }
  const doc=mockDocument();
  compose(doc,{text:'正文'},{watermark:{enabled:true,text:'水印',opacity:0}}).draw(0);
  assert.equal(doc.rotations.length,0);
});
test('JPG 批次和自定义目录使用相同后缀，非法格式不写入',async t=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),'xzt-jpg-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const render=()=>Buffer.from([255,216,255,217]);
  await assert.rejects(exportPages(dir,'标题',1,render,{format:'../x'}));
  for(const flat of [true,false]){
    const out=await exportPages(dir,'标题',1,render,{format:'jpg',flat});
    const [name]=await fs.readdir(out);
    assert.match(name,/_01\.jpg$/);
    assert.deepEqual(await fs.readFile(path.join(out,name)),render());
  }
});

test('分页只在当前窗口有效，重开后保留自定义样式和比例',()=>{
  const {persistentPreferences,defaults}=require('../obsidian/support');
  const custom={...defaults,ink:'#724521',padding:128};
  const saved=persistentPreferences({theme:'custom',custom,mode:'pages',ratio:'9:16',pageNumbers:true});
  assert.equal(saved.mode,'long');
  assert.equal(saved.ratio,'9:16');
  assert.ok(saved.pageNumbers);
  assert.deepEqual(persistentPreferences({...saved,theme:'yuanfou'}).custom,custom);
});

test('长图跨过旧上限保留末行，实际画布不可用时明确提示',()=>{
  for(const width of [1080,1440,2160]){
    const doc=mockDocument(),source={text:'行\n'.repeat(Math.round(520*1080/width))+'末行'};
    const m=compose(doc,source,{width});
    assert.ok(m.height>32767);
    assert.equal(m.count,1);
    m.draw(0);
    assert.equal(doc.text.at(-1)[2],'末行');
    doc.createElement().getContext().getImageData=()=>({data:[0,0,0,0]});
    assert.throws(()=>compose(doc,source,{width}),{code:'TOO_TALL'});
    assert.ok(compose(doc,source,{width,mode:'pages'}).count>1);
  }
});

const sampleTable="|能力|我对未来价值的判断|\n|---|---|\n|记住语法、API、框架用法|大幅贬值|\n|常规功能的实现经验|明显贬值|\n|熟悉成熟的技术架构方案|部分贬值|\n|理解架构为什么这样设计|仍有价值，AI 也在逐步接管|\n|在多种现实约束下做取舍|相对稀缺|\n|判断一个东西到底好不好用|相对升值|\n|理解真实用户为什么需要它|相对升值|\n|有能力让别人知道并使用它|大幅升值|\n\n这里的升值主要指相对重要性，未必意味着工资一定上涨。";
test('表格八行和后文完整，跨页重复表头，主题和字号兼容',()=>{
  const src=input(sampleTable);
  assert.equal(src.warning,'');
  for(const theme of [...Object.keys(require('../src/themes')),'custom'])
    for(const size of ['small','medium','large'])
      for(const mode of ['long','pages']){
        const doc=mockDocument(), m=compose(doc,src,{theme,size,mode,ratio:'1:1',custom:{padding:180}});
        assert.ok(!m.warning);
        if(mode==='long')assert.equal(m.count,1);
        let content='';
        for(let i=0;i<m.count;i++){
          doc.text.length=0;
          m.draw(i);
          const page=doc.text.map(t=>t[2]).join('').replace('〈 备忘录','');
          if(!page.startsWith('这里') && !content.includes('这里'))assert.ok(page.startsWith('能力我对未来价值的判断'),page);
          content+=page.replace('能力我对未来价值的判断','');
        }
        assert.equal(content.replace(/\s/g,''),sampleTable.split('\n').slice(2).join('').replace(/[|\s]/g,''));
      }
});
test('表格对齐、选区内链接、转义竖线、缺表头与代码围栏',()=>{
  const {scan}=require('../obsidian/tables');
  const raw='私密\n名称 | 数字 | 类别\n:---|---:|:---:\n[示例](https://hidden) | 42 | A\\|B\n尾段';
  const src=input(raw,[{from:3,to:raw.indexOf('\n尾段')}]);
  assert.equal(src.warning,'');
  assert.deepEqual([...scan(src.text).tables.values()][0],{head:['名称','数字','类别'],align:['left','right','center'],rows:[['示例','42','A|B']]});
  assert.ok(input('|内容|部分|').warning);
  assert.equal(scan('~~~\n'+sampleTable+'\n~~~').tables.size,0);
});
test('超宽及单行过高表格改为逐行展示，末尾可见',()=>{
  for(const text of ['|一|二|三|四|五|六|七|八|九|\n'+'|---'.repeat(9)+'|\n|1|2|3|4|5|6|7|8|末尾|','A|B\n---|---\n内容|'+'中文'.repeat(400)+'末尾']){
    const doc=mockDocument(),m=compose(doc,input(text),{mode:'pages'});
    assert.ok(m.warning);
    for(let i=0;i<m.count;i++)m.draw(i);
    assert.ok(doc.text.map(t=>t[2]).join('').endsWith('末尾'));
  }
});

test('多列显示淡竖线，日期优先保持完整，两列仍只画横线',()=>{
  for(const n of [2,3,5]){
    const doc=mockDocument();
    const row=['12/17','较长的描述文字需要适当换行','24%','结果','杭州'].slice(0,n);
    const text=[row.map(()=> '列名'),row.map(()=> '---'),row].map(r=>r.join('|')).join('\n');
    compose(doc,input(text),{size:'small'}).draw(0);
    assert.ok(doc.text.some(t=>t[2]==='12/17'));
    assert.equal(doc.fills.filter(f=>f[3]===2 && f[4]>20).length,n===2?0:2*(n-1));
  }
});
test('水印样例不写回或混入导出，0% 不透明度不绘制',()=>{
  const {watermarkSample}=require('../obsidian/render');
  const prefs=preferences({theme:'easy',watermark:{enabled:true,text:'',size:66}});
  const doc=mockDocument();
  assert.match(watermarkSample(doc,prefs).caption,/示例/);
  assert.ok(doc.text.some(t=>t[2]==='小纸条'));
  assert.equal(prefs.watermark.text,'');
  const real=mockDocument();
  compose(real,{text:'测试'},prefs).draw(0);
  assert.equal(real.rotations.length,0);
  prefs.watermark.text='实测';
  prefs.watermark.opacity=0;
  assert.match(watermarkSample(real,prefs).caption,/0%/);
  assert.equal(real.rotations.length,0);
  prefs.watermark.opacity=.5;
  watermarkSample(real,prefs);
  assert.ok(real.text.some(t=>t[2]==='实测'));
});

test('自定义输出宽度为整数，保留预设，非预设宽度不改变排版',()=>{
  const source={text:'沿着小路向前走。'.repeat(85)};
  const counts=new Set();
  for(const width of [320,640,1001,1080,1200,1440,2160,4096]){
    const m=compose(mockDocument(),source,{width,mode:'pages'});
    assert.equal(m.width,width);
    assert.equal(m.height,Math.ceil(width*4/3));
    counts.add(m.count);
  }
  assert.equal(counts.size,1);
  for(const width of [0,319,4097,1000.5,NaN,Infinity,'1200'])assert.equal(preferences({width}).width,1080);
});
test('精确字号不叠加预设缩放，行距与页边距按实数绘制，旧样式保持三档',()=>{
  for(const size of ['small','medium','large']){
    const doc=mockDocument(),custom={fontSize:39.5,lineHeight:1.75,padding:93};
    const m=compose(doc,{text:'第一行\n第二行'},{theme:'custom',custom,size,width:1350});
    m.draw(0);
    assert.match(doc.text[0][0],/39\.5px/);
    assert.equal(doc.text[0][3],93);
    assert.equal(doc.text[1][4]-doc.text[0][4],39.5*1.75);
    const old=mockDocument();
    compose(old,{text:'正文'},{theme:'custom',custom:{},size}).draw(0);
    assert.equal(parseFloat(old.text[0][0].split(' ')[1]),{small:37.4,medium:44,large:55}[size]);
  }
});
test('自定义极限值与表格、署名和分页兼容',()=>{
  for(const fontSize of [24,72]){
    const doc=mockDocument();
    const m=compose(doc,input(sampleTable),{theme:'custom',custom:{fontSize,padding:180,lineHeight:2.6},ratio:'1:1',mode:'pages',author:{enabled:true,name:'作者'},pageNumbers:true});
    for(let i=0;i<m.count;i++)m.draw(i);
    assert.ok(doc.text.map(t=>t[2]).join('').includes('涨。'));
  }
});

test('首次自定义与便签各字号、表格和引用一致，只去掉双线边框',()=>{
  const source=input('# 早安\n\n## 河边\n\n一段正文\n\n> 摘录\n\n- 一条清单\n\n'+sampleTable);
  for(const size of ['small','medium','large'])for(const mode of ['long','pages']){
    const render=theme=>{
      const doc=mockDocument(),ctx=doc.createElement().getContext();
      let borders=0;
      ctx.strokeRect=()=>borders++;
      const m=compose(doc,source,{theme,custom:{},size,mode});
      for(let i=0;i<m.count;i++)m.draw(i);
      return {borders,content:[m.width,m.height,m.count,doc.text,doc.fills]};
    };
    const note=render('yuanfou'),custom=render('custom');
    assert.ok(note.borders>0);
    assert.equal(custom.borders,0);
    assert.deepEqual(custom.content,note.content);
  }
});

const inline=require('../obsidian/inline');
test('paired inline marks, nested styles, literals and code',()=>{
  const sample=inline.parse('先==高亮**加粗**==，**粗==亮==**。');
  assert.equal(sample.text,'先高亮加粗，粗亮。');
  assert.deepEqual(sample.spans.map(s=>[sample.text.slice(s.start,s.end),s.bold,s.highlight]),
    [['高亮',false,true],['加粗',true,true],['粗',true,false],['亮',true,true]]);
  for(const text of ['a == b && x == y','a==b && c==d','===','**未完','==缺一端','==第一行\n第二行==','===x===']){
    assert.deepEqual(inline.parse(text),{text,spans:[]});
  }
  const literal=inline.parse('\x60==a== **b**\x60 \\==c\\==');
  assert.equal(literal.text,'==a== **b** ==c==');
  assert.deepEqual(literal.spans.map(x=>[x.code,x.bold,x.highlight]),[[true,false,false]]);
});
test('XZT-OB-017: measurements and drawing use the same fonts even across wraps',()=>{
  const ctx={font:'',measureText(s){return {actualBoundingBoxLeft:-4,actualBoundingBoxRight:36,actualBoundingBoxAscent:19,actualBoundingBoxDescent:-13,width:s.length*(this.font.startsWith('700')?15:10)};},
    save(){},restore(){},fillRect(){},fillText(s,x){draw.push([s,x,this.font.slice(0,3)]);}};
  const draw=[], style={size:20,height:30}, rich=inline.typeset('甲**乙==丙==**丁',{family:'test'},{highlight:'#aaa'});
  assert.equal(rich.measure(ctx,rich.text,style,0),50);
  const one={text:'甲乙'},two={text:'丙丁'};
  rich.decorate(two,rich.decorate(one,0));
  one.paintText(ctx,0,15,style);two.paintText(ctx,0,45,style);
  assert.deepEqual(draw,[['甲',0,'500'],['乙',10,'700'],['丙',0,'700'],['丁',15,'500']]);
});
test('five themes and custom retain styled text through page breaks and repeated strings',()=>{
  const raw='甲==**'+'重要'.repeat(360)+'**==乙';
  for(const theme of [...Object.keys(require('../src/themes')),'custom']){
    for(const mode of ['long','pages']){
      const doc=mockDocument(),model=compose(doc,input(raw),{theme,custom:{},mode,ratio:'1:1'});
      if(mode==='pages')assert.ok(model.count>1);
      for(let i=0;i<model.count;i++)model.draw(i);
      const pieces=doc.text.filter(x=>/[甲乙重要]/.test(x[2]));
      assert.equal(pieces.map(x=>x[2]).join(''),raw.replace(/[=*]/g,''));
      assert.ok(pieces.slice(1,-1).every(x=>x[0].startsWith('700')));
      assert.ok(pieces[0][0].startsWith('500') && pieces.at(-1)[0].startsWith('500'));
      assert.equal(doc.fills.filter(x=>x[0]===inline.markColor(theme,'#1f1a17')).length,pieces.length-2);
    }
  }
});
test('tables, quotes, list items, headings, selected links and code fences',()=>{
  const raw='# ==标题==\n- **列表**\n> ==引用==\n\n|字段|内容|\n|---|---:|\n|**名字**|==文字==|\n\n~~~\n**code** ==raw==\n~~~';
  const doc=mockDocument();compose(doc,input(raw),{}).draw(0);
  const all=doc.text.map(x=>x[2]).join('');
  assert.match(all,/标题.*列表.*引用.*字段内容名字文字/);
  assert.match(all,/\*\*code\*\* ==raw==/);
  assert.ok(doc.text.some(x=>x[2]==='名字' && x[0].startsWith('700')));
  const secret='隐私 ==[公开](https://secret)== %%别带出%%';
  const chosen=input(secret,[{from:3,to:secret.length}]);
  assert.equal(inline.parse(chosen.text).text,'公开');
});

const math=require('../obsidian/math');
test('XZT-OB-018: inline and display TeX skip prices, code and comments',async()=>{
  const raw='123 美元 $123 和 $45，\\$20，行内 $a_b$。\n\x60$x$\x60\n~~~\n$code$\n~~~\n%%$hidden$%%\n$$\n\\frac{1}{2}\n$$';
  const seen=[];
  const out=await math.prepare(input(raw),async (tex,display)=>{seen.push([tex,display]);return {w:10,h:10};});
  assert.deepEqual(seen,[['a_b',false],['\\frac{1}{2}',true]]);
  assert.match(out.text,/\$123 和 \$45/);
  assert.doesNotMatch(out.text,/hidden/);
  assert.equal(out.math.size,2);
});
test('blocked and malformed TeX show the original expression and warn',async()=>{
  const bad=['\\require{html}','\\href{https://example.org}{x}','\\includegraphics{outside.png}','\\def\\a{b}'];
  for(const value of bad)assert.throws(()=>math.check(value));
  const out=await math.prepare(input('未渲染 $x_1$'),async()=>{throw Error('invalid')});
  assert.ok(out.warning);
  assert.equal(inline.parse(out.text).text,'未渲染 $x_1$');
});
test('math is atomic, uses one conversion per expression, and excludes unselected content',async()=>{
  let calls=0,draws=0;
  const raw='$hidden$\n%%hidden%%\n选中 $a^2$ 与 $a^2$。\n\n$$b$$\n\n| 变量 | 示例 |\n|---|---|\n| a | $a^2$ |';
  const src=await math.prepare(input(raw,[{from:raw.indexOf('选中'),to:raw.length}]),async(tex,display)=>{
    calls++;assert.ok(!tex.includes('hidden'));
    return {w:300,h:120,em:80,display,paint(){draws++;}};
  });
  assert.equal(calls,2);
  for(const theme of Object.keys(require('../src/themes'))){
    const doc=mockDocument(),m=compose(doc,src,{theme,mode:'pages',ratio:'1:1'});
    for(let i=0;i<m.count;i++)m.draw(i);
    assert.doesNotMatch(doc.text.map(t=>t[2]).join(''),/[\ue100-\uf8ff]|hidden/);
  }
  assert.equal(draws,20);
});
test('menu styles cover six heading sizes, italics, code and strike without treating snake_case as italics',()=>{
  const raw=Array.from({length:6},(_,i)=>'#'.repeat(i+1)+' 标题'+(i+1)).join('\n')+'\n*斜体* 和 _强调_ ~~取消~~ \x60x_y\x60 file_name_id';
  for(const theme of Object.keys(require('../src/themes'))){
    const doc=mockDocument();compose(doc,input(raw),{theme}).draw(0);
    const sizes=doc.text.filter(t=>t[2].startsWith('标题')).map(t=>parseFloat(t[0].split(' ')[1]));
    assert.equal(sizes.length,6);
    assert.ok(sizes.every((s,i)=>!i||sizes[i-1]>s),theme);
    assert.ok(doc.text.some(t=>t[0].startsWith('italic')&&t[2]==='斜体'));
    assert.ok(doc.text.some(t=>t[0].includes('Menlo')&&t[2]==='x_y'));
    assert.ok(doc.text.some(t=>t[2]==='取消'));
    assert.ok(inline.parse('~~取消~~').spans[0].strike);
    assert.equal(inline.parse('file_name_id').text,'file_name_id');
  }
});

test('excerpt ellipsis follows the next visible row across all themes and page ratios',()=>{
  const {compose}=require('../obsidian/render');
  for(const theme of Object.keys(require('../src/themes')))for(const ratio of ['long','1:1','3:4','9:16']){
    const a='首段\n'.repeat(30),b='最后决定',raw=a+'删去'+b;
    const src=input(raw,[{from:0,to:a.length},{from:a.length+2,to:raw.length}]);
    const doc=mockDocument();
    doc.createElement().getContext().arc=(x,y,r)=>assert.notEqual(r,6);
    const m=compose(doc,src,{theme,ratio,mode:ratio==='long'?'long':'pages'});
    let total=0;
    for(let i=0;i<m.count;i++){
      doc.text.length=0;
      m.draw(i);
      const next=doc.text.find(row=>row[2]===b);
      const dots=doc.text.filter(row=>row[2]==='…');
      assert.equal(dots.length,next?1:0,theme+ratio);
      if(next){
        assert.equal(dots[0][0],next[0]);
        assert.equal(dots[0][3],520);
        assert.ok(next[4]>dots[0][4]);
      }
      total+=dots.length;
      assert.doesNotMatch(JSON.stringify(doc.text),/删去|[\ue000-\uf8ff]/);
    }
    assert.equal(total,1);
  }
});

test('excerpt boundary stays attached to a tall image, display math and multi-page tables',async()=>{
  const {compose}=require('../obsidian/render');
  const table='姓名|票数\n---|---\n'+Array.from({length:35},(_,i)=>'人'+i+'|'+i).join('\n');
  const pieces=['问题','![[portrait.png]]','$$a$$',table,'项目|结论\n---|---\n事项|通过'];
  const raw=pieces.join('\n隐去\n');
  let s=input(raw,pieces.map(part=>({from:raw.indexOf(part),to:raw.indexOf(part)+part.length})),'minutes.md');
  s.images=new Map([[s.attachments[0].key,{width:50,height:2000}]]);
  const eq=[];
  s=await require('../obsidian/math').prepare(s,async()=>({display:true,w:10,h:900,em:1,paint(c,x,y){eq.push(y);}}));
  const doc=mockDocument();
  const m=compose(doc,s,{mode:'pages',ratio:'1:1',theme:'easy',pageNumbers:true});
  let count=0;
  for(let i=0;i<m.count;i++){
    doc.text.length=doc.images.length=eq.length=0;
    m.draw(i);
    const dots=doc.text.filter(r=>r[2]==='…').map(r=>r[4]);
    const rows=doc.text.filter(r=>['人0','通过'].includes(r[2]));
    assert.equal(dots.length,rows.length+doc.images.length+eq.length);
    count+=dots.length;
    if(doc.images.length)assert.ok(doc.images[0][2]>dots[0]);
    if(eq.length)assert.ok(eq[0]>dots[0]);
  }
  assert.equal(count,4);
});

test('continuous selection, whitespace and full note render without omission symbols',()=>{
  const {compose}=require('../obsidian/render');
  const raw='问题\n\n结论';
  for(const ranges of [undefined,[{from:0,to:6}],[{from:0,to:2},{from:4,to:6}]]){
    const doc=mockDocument();
    doc.createElement().getContext().arc=()=>assert.fail('unexpected dots');
    compose(doc,input(raw,ranges),{theme:'yuanfou'}).draw(0);
    assert.deepEqual(doc.text.map(row=>row[2]),['问题','结论']);
  }
});

test('宽屏允许同时显示署名、页码和大字号引用，不修改原自定义样式',()=>{
  const custom={padding:180,fontSize:72,lineHeight:2.6};
  for(const theme of [...Object.keys(require('../src/themes')),'custom']){
    for(const size of ['medium','large']){
      const prefs={theme,custom,mode:'pages',ratio:'2.35:1',size,pageNumbers:true,author:{enabled:true,name:'作者'}};
      const doc=mockDocument();
      const m=compose(doc,input('# 标题\n\n> 引用\n\n## 小节\n\n正文'),prefs);
      for(let i=0;i<m.count;i++)m.draw(i);
      for(const part of ['标题','引用','小节','正文'])assert.equal(doc.text.filter(t=>t[2]===part).length,1);
    }
  }
  assert.deepEqual(custom,{padding:180,fontSize:72,lineHeight:2.6});
});
