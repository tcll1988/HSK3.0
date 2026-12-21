// 単語をタップしたときの辞書。単語サイトのデータ（../data/vocab.js）を、最初に使うときだけ読み込みます。
const ExamLookup=(()=>{
 let index=null,loading=null,box=null,origin=null;
 function script(src){
  return new Promise((resolve,reject)=>{
   const s=document.createElement('script');
   s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error(src));
   document.head.append(s);
  });
 }
 function load(){
  loading=loading||script('../js/hsk.js').then(()=>script('../data/vocab.js')).then(()=>{
   index=new Map();
   for(const e of window.HSK_VOCAB){
    const word=e.hanzi.replace(/\d+$/,'');
    if(!index.has(word))index.set(word,[]);
    index.get(word).push(e);
   }
  }).catch(e=>{loading=null;throw e;});
  return loading;
 }
 const sound=s=>String(s).toLowerCase().replace(/[\s’'\-]/g,'');
 // 読みが同じ語を先に出します。語全体がないときは、含まれる語を長い順に探します。
 function find(word,pinyin){
  const hit=index.get(word);
  if(hit){
   const exact=hit.filter(e=>e.pinyin.split('/').some(p=>sound(p)===sound(pinyin)));
   return {entries:exact.length?exact:hit,parts:false};
  }
  const entries=[];
  for(let i=0;i<word.length;){
   let n=Math.min(word.length-i,word.length-1);
   while(n>0&&!index.has(word.slice(i,i+n)))n--;
   if(n>0)entries.push(index.get(word.slice(i,i+n))[0]);
   i+=n||1;
  }
  return {entries,parts:true};
 }
 function close(){if(box)box.remove();box=null;if(origin)origin.classList.remove('looked');origin=null;}
 function entryView(e){
  const file=window.HSK.audioPlaybackSrc({...e},location.protocol);
  const level=e.level===7?'7〜9級':e.level+'級';
  const say=file?h('button',{type:'button',class:'say','aria-label':e.hanzi.replace(/\d+$/,'')+'の発音を聞く',onclick:()=>{ExamPlayer.stop();new Audio('../'+file).play().catch(()=>{});}},icon('sound')):null;
  return h('li',{},
   h('div',{class:'look-head'},h('strong',{lang:'zh-CN'},e.hanzi.replace(/\d+$/,'')),h('span',{class:'look-pinyin'},e.pinyin),say),
   h('p',{},window.HSK.repairGloss(e.gloss)),
   h('p',{class:'look-meta'},level,e.pos?' ・ '+e.pos:''));
 }
 async function open(target){
  const word=target.firstChild.textContent,pinyin=(target.querySelector('rt')||{}).textContent||'';
  close();
  origin=target;target.classList.add('looked');
  const body=h('div',{class:'look-body'},h('p',{class:'look-wait'},'調べています…'));
  box=h('div',{class:'look',role:'dialog','aria-label':word+'の意味'},
   h('div',{class:'look-title'},h('strong',{lang:'zh-CN'},word),h('span',{class:'look-pinyin'},pinyin),
    h('button',{type:'button',class:'look-close','aria-label':'閉じる',onclick:close},'×')),body);
  document.body.append(box);
  place(target);
  const mine=box;
  try{await load();}catch{if(box===mine)body.replaceChildren(h('p',{},'辞書を読み込めませんでした。'));return;}
  if(box!==mine)return;
  const {entries,parts}=find(word,pinyin);
  body.replaceChildren(
   ...(entries.length?[parts?h('p',{class:'look-meta'},'この語は単語表にありません。含まれる語：'):null,h('ul',{},entries.slice(0,4).map(entryView))].filter(Boolean)
    :[h('p',{class:'look-meta'},'固有名詞など、単語表（11,000語）にない語です。')]));
  place(target);
 }
 function place(target){
  if(!box||matchMedia('(max-width:640px)').matches)return;
  const r=target.getBoundingClientRect(),b=box.getBoundingClientRect();
  const left=Math.min(Math.max(12,r.left+r.width/2-b.width/2),innerWidth-b.width-12);
  const below=r.bottom+8+b.height<innerHeight;
  box.style.left=left+scrollX+'px';
  box.style.top=(below?r.bottom+8:Math.max(8,r.top-b.height-8))+scrollY+'px';
 }
 document.addEventListener('click',e=>{
  if(box&&box.contains(e.target))return;
  const word=e.target.closest&&e.target.closest('.lookable .w');
  if(word&&word!==origin&&!String(getSelection()))open(word);else close();
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
 return {open,close,load};
})();
