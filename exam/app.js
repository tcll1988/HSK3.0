// 画面の切り替え：一覧、級のページ、練習、模擬試験、結果、見直し。
const main=document.querySelector('main');
const dialog=document.querySelector('dialog');
let paper=null,pinyinTable=new Map(),allUnits=[],unitOf=new Map(),questionOf=new Map();

// 画面を離れるときの後始末（音声・録音・時計）。
let leaving=[];
function whenLeaving(f){leaving.push(f);}
function leave(){const list=leaving;leaving=[];list.forEach(f=>f());ExamPlayer.stop();ExamLookup.close();}

const sections=()=>[...new Set(paper.parts.map(p=>p.section))];
const partsOf=section=>paper.parts.filter(p=>p.section===section);
const numbersOf=part=>part.sets.flatMap(s=>s.questions.map(q=>q.n));
const partNumber=part=>partsOf(part.section).indexOf(part)+1;
const span=ns=>ns.length===1?'問'+ns[0]:'問'+ns[0]+'〜'+ns[ns.length-1];
const day=t=>{const d=new Date(t);return d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate()+' '+d.getHours()+':'+String(d.getMinutes()).padStart(2,'0');};
function scopeName(scope){
 if(scope==='all')return '全部';
 if(scope==='review')return '要復習の問題';
 if(sectionNames[scope])return sectionNames[scope];
 const part=paper.parts.find(p=>p.id===scope);
 return part?sectionNames[part.section]+' 第'+partNumber(part)+'部分':'';
}
function ask(title,text,yes){
 return new Promise(resolve=>{
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('p').textContent=text;
  dialog.querySelector('#accept').textContent=yes;
  dialog.onclose=()=>resolve(dialog.returnValue==='yes');
  dialog.returnValue='';
  dialog.showModal();
 });
}

// ピンインの表示。1・2級は問題冊子にも付いているので、はじめから表示します。
const pinyinDefault=()=>paperInfo.level<=2;
const pinyinOn=()=>state.pinyin===null?pinyinDefault():state.pinyin;
function applyPinyin(on){document.body.classList.toggle('no-pinyin',!on);}
function setPinyin(on){state.pinyin=on;saveState();applyPinyin(on);}
function pinyinSwitch(){
 const word=h('span',{});
 const b=h('button',{type:'button',class:'switch',onclick:()=>{setPinyin(!pinyinOn());draw();}},'ピンイン',word);
 const draw=()=>{b.setAttribute('aria-pressed',String(pinyinOn()));word.textContent=pinyinOn()?'あり':'なし';};
 draw();
 return b;
}

/* ---------- 一覧 ---------- */
function progressOf(id){
 const s=id===paperId?state:readStore(stateKey(id)),r=s&&s.record||{};
 return Object.keys(r).length;
}
function paperCard(id){
 const p=paperCatalog[id],done=progressOf(id),minutes=Object.values(p.minutes).reduce((a,b)=>a+b,0);
 return h('a',{class:'paper-card',href:'?paper='+id+'#home'},
  h('strong',{},p.name),
  h('span',{class:'facts'},p.count+'問　約'+minutes+'分'),
  h('span',{class:'paper-sections'},Object.keys(p.minutes).map(s=>sectionNames[s]).join('・')),
  h('progress',{max:p.count,value:done,'aria-label':'解いた問題'}),
  h('span',{class:'facts'},done?done+' / '+p.count+'問を解きました':'まだ解いていません'));
}
function catalogPage(){
 document.title='HSK 3.0 サンプル問題演習';
 const ids=Object.keys(paperCatalog);
 main.classList.add('home');
 main.replaceChildren(
  h('section',{class:'intro'},h('h1',{},'級を選んでください'),
   h('p',{},'新版 HSK（HSK 3.0）の公式サンプル問題を、日本語の解説を読みながら1問ずつ練習できます。時間を計って、本番のように解くこともできます。')),
  h('section',{},h('h2',{},'筆記試験'),h('div',{class:'paper-grid'},ids.filter(i=>i[0]==='S').map(paperCard))),
  h('section',{},h('h2',{},'口頭試験'),h('div',{class:'paper-grid'},ids.filter(i=>i[0]==='K').map(paperCard))),
  aboutBox());
}
function aboutBox(){
 return h('details',{class:'fold about'},h('summary',{},'この教材について'),
  h('p',{},'問題文・選択肢・写真・音声・解答は、公式サンプル問題の問題冊子、録音、解答 PDF によります。音声の文字起こし、日本語訳、解説、作文や会話の解答例、3級以上と音声の文のピンインは、このサイトで作ったもので、公式のものではありません。'),
  h('p',{},'解答の記録は、この端末のブラウザーの中だけに保存されます。録音した声は保存も送信もしません。'));
}

/* ---------- 級のページ ---------- */
// 上の帯（級・画面の切り替え）。単語ページと同じ部品 js/ui.js を使います。
function topbar(){
 const ui=window.HSK_UI,level=paperInfo?paperInfo.level:0;
 const short=id=>paperCatalog[id].name.replace(' 口頭試験','口頭');
 const site=view=>'../index.html?'+(level?'level='+level+'&':'')+'view='+view;
 const actions=[];
 if(paperId){
  const b=ui.iconButton('icon-button settings-summary','settings','練習の設定');
  b.append(h('span',{class:'settings-label'},'設定'));
  b.addEventListener('click',()=>{const box=document.getElementById('practice-settings');if(box)box.scrollIntoView({block:'center'});});
  actions.push(b);
 }
 return ui.topbar({root:document.body,title:'HSK 3.0',levelLabel:paperId?'HSK 3.0・'+short(paperId):'級を選ぶ',
  levels:Object.keys(paperCatalog).map(id=>({key:id,label:short(id),count:paperCatalog[id].count+'問',active:id===paperId,choose:()=>{location.href='?paper='+id+'#home';}})),
  sections:ui.sections([
   {label:'単語',icon:'list',href:site('list'),hooks:{'data-back-vocab':''}},
   {label:'練習',icon:'practice',href:site('gloss')},
   {label:'漢字',letter:'漢',href:site('kanji')},
   {label:'文法',icon:'grammar',href:site('grammar')},
   {label:'様巻',icon:'exam',active:true,choose:()=>{}},
   {label:'ガチャ',icon:'coin',href:site('gacha'),hooks:{'data-section':'gacha'}}
  ]),actions});
}
function tally(ns){
 let done=0,right=0;
 for(const n of ns){const r=state.record[n];if(r){done++;if(r.ok)right++;}}
 return {done,right};
}
function homePage(){
 const all=[...questionOf.keys()],t=tally(all),wrong=all.filter(n=>state.record[n]&&!state.record[n].ok);
 const minutes=paperInfo.minutes;
 // 続きから：途中の練習があればそこ、なければ最初の未解答の部分。
 const open=Object.values(state.drafts).filter(d=>d.t).sort((a,b)=>b.t-a.t)[0];
 const next=open&&open.scope!=='review'?open.scope:(paper.parts.find(p=>numbersOf(p).some(n=>!state.record[n]))||paper.parts[0]).id;
 const partRow=p=>{
  const ns=numbersOf(p),x=tally(ns);
  return h('li',{},h('a',{href:'#practice/'+p.id},
   h('span',{class:'part-no','aria-label':'第'+partNumber(p)+'部分'},String(partNumber(p))),
   h('span',{class:'part-title'},h('strong',{},p.title),h('small',{},span(ns)+(x.done?'・1回目で正解 '+x.right+'問':''))),
   h('span',{class:'part-progress'+(x.done===ns.length?' is-done':'')},x.done?x.done+' / '+ns.length:ns.length+'問'),
   icon('next')));
 };
 const file=(title,rel,kind)=>rel?h('li',{},h('a',{href:samplePath(rel),target:'_blank',rel:'noopener'},icon(kind==='MP3'?'sound':'file'),h('span',{},title),h('small',{},kind))):null;
 const sheetExam='../mock/index.html#'+(paperId[0]==='K'?'oral'+paperInfo.level:'hsk'+(paperInfo.level===7?'79':paperInfo.level));
 main.classList.add('home');
 main.replaceChildren(...[
  h('section',{class:'hero'},
   h('div',{class:'hero-copy'},h('h1',{},'公式の様巻　'+paperInfo.name+'・全'+paperInfo.count+'問'),
    h('p',{class:'facts'},Object.entries(minutes).map(([s,m])=>sectionNames[s]+m+'分').join('・')),
    t.done?h('progress',{max:all.length,value:t.done,'aria-label':'解いた問題'}):null,
    t.done?h('p',{class:'facts'},t.done+' / '+all.length+'問を解き、'+t.right+'問が1回目で正解でした。'):null),
   h('div',{class:'hero-actions'},
    h('a',{class:'hero-button is-main',href:'#practice/'+next},h('strong',{},open||t.done?'続きから練習':'1問ずつ練習'),h('small',{},open||t.done?scopeName(next):'すぐに答えと解説')),
    h('a',{class:'hero-button',href:'#exam'},h('strong',{},state.exam?'模擬試験の続き':'模擬試験'),h('small',{},'時間をはかって解く')),
    wrong.length?h('a',{class:'hero-button is-wide',href:'#practice/review'},h('strong',{},'要復習の '+wrong.length+'問を解く')):null)),
  h('div',{class:'part-sections'},sections().map(s=>{
   const ns=partsOf(s).flatMap(numbersOf);
   return h('section',{class:'part-list'},h('div',{class:'section-head'},h('h2',{},sectionNames[s]),h('span',{class:'section-count'},tally(ns).done+' / '+ns.length+'問')),
    h('ul',{},partsOf(s).map(partRow)),
    h('a',{class:'textlink',href:'#practice/'+s},sectionNames[s]+'をまとめて練習する'));
  })),
  h('section',{class:'file-box'},h('h2',{},'公式の資料'),h('ul',{class:'files'},
   file('問題冊子',paperInfo.pdf,'PDF'),file('解答',paperInfo.answers,'PDF'),
   file(paperInfo.media.oral?'リスニングの録音':'録音（通し）',paperInfo.media.main,'MP3'),file('口頭試験の録音',paperInfo.media.oral,'MP3'))),
  h('a',{class:'other-exam',href:sheetExam,'data-mock-link':''},h('span',{},h('strong',{},'解答シートつきの模擬試験'),h('small',{},'見直しの印と、くわしい成績表があります。記録は別に保存されます。')),icon('next')),
  h('section',{class:'card',id:'practice-settings'},h('h2',{},'練習の設定'),
   h('fieldset',{class:'choices'},h('legend',{},'出題順'),[['original','問題冊子の順'],['random','部分の中でランダム']].map(([v,t])=>h('label',{},h('input',{type:'radio',name:'order',value:v,checked:(prefs.order||'original')===v,onchange:()=>{
     prefs.order=v;savePrefs();
     // まだ何も答えていない練習は、新しい順番で作り直します。
     for(const [k,d] of Object.entries(state.drafts))if(!Object.keys(d.ans).length)delete state.drafts[k];
     saveState();
    }}),t))),
   h('p',{class:'small-note'},'途中まで解いた部分は、今の順番のまま続きます。'),
   h('label',{class:'tick'},h('input',{type:'checkbox',checked:Boolean(prefs.auto),onchange:e=>{prefs.auto=e.target.checked;savePrefs();}}),'次の問題へ進んだら、音声を自動で再生する'),
   h('label',{class:'tick'},h('input',{type:'checkbox',checked:pinyinOn(),onchange:e=>setPinyin(e.target.checked)}),'中国語の文にピンインを付ける'),
   h('p',{class:'small-note keys'},'キーボードでは、A〜F か 1〜6 で選び、Enter で次へ進めます。')),
  historyBox(),aboutBox(),
  h('p',{class:'all-papers'},h('a',{class:'textlink',href:'index.html'},'すべての級と口頭試験の一覧を見る'))].filter(Boolean));
}
function historyBox(){
 if(!state.history.length)return null;
 const row=e=>{
  const s=score(e);
  return h('li',{},h('a',{href:'#result/'+e.id},h('span',{},day(e.date)),h('strong',{},(e.kind==='exam'?'模擬試験':'練習')+'・'+scopeName(e.scope)),h('span',{},s.right+' / '+s.total+'問 正解'),icon('next')));
 };
 return h('section',{class:'card',id:'history'},h('h2',{},'学習の履歴'),h('ul',{class:'history'},state.history.slice(0,20).map(row)),
  h('button',{type:'button',class:'textlink',onclick:async()=>{
   if(await ask('記録を消しますか',paperInfo.name+'の履歴、進み具合、途中の解答をすべて消します。元には戻せません。','消す')){state=emptyState();saveState();route();}
  }},'この級の記録をすべて消す'));
}

// 上の帯の高さを CSS に伝えます（文章の欄や、問題へ移動するときの位置に使います）。
function fitBar(bar){
 const watch=new ResizeObserver(()=>main.style.setProperty('--bar',bar.offsetHeight+'px'));
 watch.observe(bar);
}

/* ---------- 練習 ---------- */
// example は、部分の途中から例題が変わるときのその例題（3級の問46〜50）。
function partHead(part,silent,example=part.example){
 return h('section',{class:'part-head'},h('p',{class:'eyebrow'},sectionNames[part.section]+' 第'+partNumber(part)+'部分　'+span(numbersOf(part))),
  h('h1',{},part.title),h('p',{class:'how'},part.how),part.zh?h('p',{class:'zh-how',lang:'zh-CN'},part.zh):null,
  example?exampleView(example,silent):null);
}
function record(q,ok){state.record[q.n]={ok:ok?1:0,t:Date.now()};}

function newDraft(scope){
 const list=ExamCore.arrange(ExamCore.pick(allUnits,scope,state.record),scope==='review'?'original':prefs.order||'original');
 return {scope,seq:list.map(u=>u.id),at:0,ans:{},t:Date.now()};
}
function practicePage(scope,target){
 let d=state.drafts[scope];
 const usable=d&&d.seq.length&&d.seq.every(id=>allUnits.some(u=>u.id===id));
 if(!usable||scope==='review'&&d.seq.every(id=>allUnits.find(u=>u.id===id).qs.every(q=>(d.ans[q.n]||{}).ok)))d=state.drafts[scope]=newDraft(scope);
 if(!d.seq.length){
  delete state.drafts[scope];
  main.replaceChildren(h('section',{class:'card'},h('h1',{},scope==='review'?'要復習の問題はありません':'問題がありません'),h('p',{},'間違えた問題はここに集まり、次に1回で正解すると外れます。'),h('a',{class:'solid',href:'#home'},'級のページに戻る')));
  return;
 }
 if(target){const i=d.seq.findIndex(id=>unitOf.get(target)===allUnits.find(u=>u.id===id));if(i>=0)d.at=i;}
 const units=d.seq.map(id=>allUnits.find(u=>u.id===id));
 const solved=u=>u.qs.every(q=>(d.ans[q.n]||{}).ok);
 const total=units.reduce((a,u)=>a+u.qs.length,0);
 let view=null,headPart=null;

 const progress=h('progress',{max:total,'aria-label':'進み具合'}),counter=h('span',{class:'counter'});
 const bar=h('div',{class:'bar'},h('a',{class:'bar-back',href:'#home'},icon('back'),paperInfo.name),h('strong',{},scopeName(scope)),counter,pinyinSwitch(),progress);
 const head=h('div',{}),stage=h('div',{class:'stage'});
 const prev=h('button',{type:'button',class:'ghost',onclick:()=>move(d.at-1)},icon('back'),'前へ');
 const next=h('button',{type:'button',class:'solid',onclick:()=>forward()},'次へ',icon('next'));
 const hint=h('span',{class:'hint-next','aria-live':'polite'});
 const sheet=h('details',{class:'fold sheet'},h('summary',{},'問題の一覧'),h('div',{class:'numbers'}),
  h('button',{type:'button',class:'textlink',onclick:async()=>{if(await ask('最初からやり直しますか','この範囲の途中の解答を消して、1問目から始めます。','やり直す')){state.drafts[scope]=newDraft(scope);saveState();route();}}},'最初からやり直す'));

 const ctx={mode:'practice',get:n=>d.ans[n],set(n,a){
  const before=d.ans[n]||{};
  d.ans[n]=a;d.t=Date.now();
  const missed=a.miss&&a.miss.length;
  if(missed&&!(before.miss&&before.miss.length)||a.ok&&!before.ok||a.self!==before.self)record(questionOf.get(n).q,ExamCore.firstTry(a));
  saveState();
 },changed:()=>refresh()};

 function refresh(){
  const unit=units[d.at],ok=solved(unit),last=d.at===units.length-1,rest=units.findIndex(u=>!solved(u));
  const done=units.reduce((a,u)=>a+u.qs.filter(q=>(d.ans[q.n]||{}).ok).length,0);
  progress.value=done;counter.textContent=done+' / '+total+'問';
  prev.disabled=d.at===0;next.disabled=!ok;
  next.firstChild.textContent=!last?'次へ':rest<0||rest===d.at?'結果を見る':'残りの問題へ';
  const manual=unit.qs.every(q=>['speak','free'].includes(ExamCore.kindOf(unit.set,q)));
  hint.textContent=ok?'':manual?(unit.qs.some(q=>(d.ans[q.n]||{}).shown)?'「できた」か「もう少し」を選ぶと進めます':''):unit.qs.length>1?'全部の問いに正解すると進めます':'';
  const limit=rest<0?units.length:rest;
  sheet.querySelector('.numbers').replaceChildren(...units.map((u,i)=>h('button',{type:'button',class:(solved(u)?(u.qs.every(q=>ExamCore.firstTry(d.ans[q.n]))?'right':'wrong'):'')+(i===d.at?' current':''),disabled:i>limit&&!solved(u)&&i!==d.at,'aria-current':i===d.at?'true':undefined,onclick:()=>move(i)},u.qs.length>1?u.qs[0].n+'–'+u.qs[u.qs.length-1].n:String(u.id))));
 }
 function show(autoplay){
  leave();
  const unit=units[d.at];
  const example=headPart===unit.part&&head.querySelector('.example-fold'),open=Boolean(example&&example.open);
  headPart=unit.part;head.replaceChildren(partHead(unit.part,false,unit.set.example));
  if(open)head.querySelector('.example-fold').open=true;
  view=unitView(unit,ctx);
  stage.replaceChildren(view.root);
  main.classList.toggle('wide',view.root.classList.contains('split'));
  refresh();
  if(autoplay&&prefs.auto){const q=unit.qs[0],clip=clipOf(unit.set.audio||q.audio,unit.set.track||q.track);if(clip)ExamPlayer.play(clip);}
 }
 function move(i){
  const before=headPart;
  d.at=i;d.t=Date.now();saveState();
  show(true);
  const top=stage.getBoundingClientRect().top+scrollY-bar.offsetHeight-12;
  if(headPart!==before)scrollTo(0,0);
  else if(scrollY>top)scrollTo(0,Math.max(0,top));
  view.root.focus({preventScroll:true});
 }
 function forward(){
  if(next.disabled)return;
  const rest=units.findIndex(u=>!solved(u));
  if(d.at<units.length-1)move(d.at+1);
  else if(rest>=0)move(rest);
  else finish();
 }
 function finish(){
  const qs=units.flatMap(u=>u.qs.map(q=>q.n)).sort((a,b)=>a-b),ans={};
  for(const n of qs){const a=d.ans[n];ans[n]={v:a.miss&&a.miss.length?a.miss[0]:a.v,self:a.self,spoke:a.shown};}
  const e={id:'p'+Date.now(),kind:'practice',scope,date:Date.now(),qs,ans};
  addHistory(e);delete state.drafts[scope];saveState();
  location.hash='result/'+e.id;
 }
 fitBar(bar);
 main.replaceChildren(bar,head,stage,h('nav',{class:'steps','aria-label':'問題の移動'},prev,hint,next),sheet);
 show();
 keyboard={views:()=>view.views,next:forward};
}
function addHistory(e){state.history.unshift(e);state.history.length=Math.min(state.history.length,30);}

/* ---------- 模擬試験 ---------- */
// 録音に合わせて進む分野（リスニング・口頭）は経過時間、それ以外は残り時間を表示します。
const timed=section=>!['listening','speaking'].includes(section);
function examSetup(){
 const ss=sections(),total=ss.reduce((a,s)=>a+paperInfo.minutes[s],0);
 const start=list=>{state.exam={sections:list,s:0,p:0,ans:{},used:{},pos:0,t:Date.now()};saveState();examPage();};
 main.replaceChildren(
  h('div',{class:'bar'},h('a',{class:'bar-back',href:'#home'},icon('back'),paperInfo.name),h('strong',{},'模擬試験')),
  h('section',{class:'card setup'},h('h1',{},'模擬試験'),
   h('ul',{class:'plain'},h('li',{},'正誤と解説は、採点するまで出ません。'),ss.includes('listening')?h('li',{},'リスニングは、本番と同じ通しの音声を流しながら解きます。'):null,
    ss.some(timed)?h('li',{},ss.filter(timed).map(s=>sectionNames[s]).join('・')+'は残り時間を表示します。時間を過ぎても解き続けられます。'):null,
    h('li',{},'作文・翻訳・口頭の問題は、採点の後に解答例と比べて自分で確かめます。'),h('li',{},'途中で閉じても、続きから再開できます。')),
   h('div',{class:'buttons'},h('button',{type:'button',class:'solid big',onclick:()=>start(ss)},'全部を通して受ける（約'+total+'分）')),
   ss.length>1?h('div',{class:'one-section'},h('p',{},'1つの分野だけ受ける'),h('div',{class:'buttons'},ss.map(s=>h('button',{type:'button',class:'ghost',onclick:()=>start([s])},sectionNames[s]+'（'+paperInfo.minutes[s]+'分）')))):null));
}
function examPage(){
 const d=state.exam;
 if(!d){examSetup();return;}
 leave();
 applyPinyin(pinyinDefault());whenLeaving(()=>applyPinyin(pinyinOn()));
 const section=d.sections[d.s],parts=partsOf(section),part=parts[d.p]||parts[0],all=parts.flatMap(numbersOf);
 const answered=n=>{const a=d.ans[n];return Boolean(a&&(a.v||a.spoke));};
 const limit=paperInfo.minutes[section]*60;

 const timer=h('span',{class:'timer'}),counter=h('span',{class:'counter'});
 const showTime=()=>{
  const used=d.used[section]||0,left=limit-used,over=timed(section)&&left<0;
  timer.classList.toggle('over',over);
  timer.replaceChildren(icon('clock'),!timed(section)?'経過 '+clock(used):over?'時間超過 +'+clock(-left):'残り '+clock(left));
 };
 const tick=setInterval(()=>{
  if(document.hidden&&!ExamPlayer.playing(full))return;
  d.used[section]=(d.used[section]||0)+1;showTime();
  if(d.used[section]%5===0)saveState();
 },1000);
 whenLeaving(()=>{clearInterval(tick);saveState();});

 const tabs=h('div',{class:'exam-tabs',role:'navigation','aria-label':'部分の移動'});
 const stage=h('div',{class:'stage exam-stage'});
 let shownPart=null;
 const ctx={mode:'exam',get:n=>d.ans[n],set(n,a){d.ans[n]=a;saveState();},changed:()=>refresh()};
 function refresh(){
  counter.textContent='解答 '+all.filter(answered).length+' / '+all.length;
  tabs.replaceChildren(...(parts.length>1?parts.map(p=>{const ns=numbersOf(p),c=ns.filter(answered).length;return h('button',{type:'button',class:p===shownPart?'current':'','aria-current':p===shownPart?'true':undefined,onclick:()=>show(p)},'第'+partNumber(p)+'部分',h('small',{},c+'/'+ns.length));}):[]));
 }
 function show(p){
  if(!full||!ExamPlayer.playing(full))ExamPlayer.stop();
  document.dispatchEvent(new CustomEvent('exam:recording',{detail:null}));
  shownPart=p;d.p=parts.indexOf(p);saveState();
  const units=p.sets.map(set=>unitView({id:set.questions[0].n,part:p,set,qs:set.questions},ctx));
  main.classList.toggle('wide',units.some(u=>u.root.classList.contains('split')));
  const at=parts.indexOf(p),lastSection=d.s===d.sections.length-1;
  stage.replaceChildren(partHead(p,section==='listening'),...units.map(u=>u.root),
   h('nav',{class:'steps'},h('button',{type:'button',class:'ghost',disabled:at===0,onclick:()=>{show(parts[at-1]);scrollTo(0,0);}},icon('back'),'前の部分'),
    at<parts.length-1?h('button',{type:'button',class:'solid',onclick:()=>{show(parts[at+1]);scrollTo(0,0);}},'次の部分',icon('next')):
     h('button',{type:'button',class:'solid',onclick:closeSection},lastSection?'試験を終えて採点する':sectionNames[section]+'を終えて'+sectionNames[d.sections[d.s+1]]+'へ')));
  refresh();
 }
 async function closeSection(){
  const blank=all.filter(n=>!answered(n)),last=d.s===d.sections.length-1;
  const text=(blank.length?'まだ答えていない問題が '+blank.length+'問 あります（'+blank.slice(0,8).map(n=>'問'+n).join('、')+(blank.length>8?' など':'')+'）。':'全部の問題に答えました。')+(last?'採点すると、解答は変えられません。':'次の分野へ進むと、'+sectionNames[section]+'には戻れません。');
  if(!await ask(last?'採点しますか':'次の分野へ進みますか',text,last?'採点する':'進む'))return;
  if(last)finishExam();else{d.s++;d.p=0;saveState();examPage();scrollTo(0,0);}
 }
 function finishExam(){
  const qs=d.sections.flatMap(s=>partsOf(s).flatMap(numbersOf));
  const e={id:'e'+Date.now(),kind:'exam',scope:d.sections.length===sections().length?'all':d.sections[0],date:Date.now(),qs,ans:d.ans,used:d.used};
  for(const n of qs){const {set,q}=questionOf.get(n),r=ExamCore.outcome(set,q,d.ans[n]);if(r!=='check')record(q,r==='right');}
  addHistory(e);state.exam=null;saveState();
  location.hash='result/'+e.id;
 }

 // 通し音声。今流れている問題へ、問題が変わったときだけ移動します。
 let full=null,audioBar=null;
 if(section==='listening'){
  full={src:samplePath(paperInfo.media.main),start:0,end:Infinity};
  const rate=ExamPlayer.rate();
  ExamPlayer.setRate(1);whenLeaving(()=>ExamPlayer.setRate(rate));
  ExamPlayer.cue(full,d.pos||0);
  const follow=h('input',{type:'checkbox',checked:prefs.follow!==false,onchange:e=>{prefs.follow=e.target.checked;savePrefs();}});
  audioBar=h('div',{class:'exam-audio'},playerBar(full,'通しの音声',true),h('label',{class:'tick'},follow,'音声に合わせて問題を移動する'));
  const line=ExamCore.timeline(paper);
  let now=ExamCore.questionAt(line,d.pos||0),typed=0;
  stage.addEventListener('input',()=>{typed=Date.now();});
  whenLeaving(ExamPlayer.listen(s=>{
   if(!s.playing||s.clip!==full)return;
   d.pos=s.time;
   const n=ExamCore.questionAt(line,s.time);
   // 答えを書いている間は動かさず、書き終わってから移動します。
   if(n===now||Date.now()-typed<2500)return;
   now=n;
   if(!n||!follow.checked)return;
   const p=questionOf.get(n).part;
   if(p!==shownPart)show(p);
   stage.querySelectorAll('.q.now').forEach(x=>x.classList.remove('now'));
   const q=stage.querySelector('#q'+n);
   q.classList.add('now');
   const r=q.getBoundingClientRect(),top=bar.getBoundingClientRect().bottom;
   if(r.top<top||r.bottom>innerHeight)scrollBy({top:r.top-top-16,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
  }));
 }
 const bar=h('div',{class:'bar exam-bar'},h('a',{class:'bar-back',href:'#home'},icon('back'),'中断'),h('strong',{},sectionNames[section]),timer,counter,tabs,audioBar);
 fitBar(bar);
 main.replaceChildren(bar,stage);
 showTime();show(part);
 keyboard=null;
}

/* ---------- 結果と見直し ---------- */
function score(e){
 const s={right:0,total:0,check:0,none:0};
 for(const n of e.qs){
  const {set,q}=questionOf.get(n)||{};
  if(!q)continue;
  const r=ExamCore.outcome(set,q,e.ans[n]);
  s.total++;if(r==='right')s.right++;if(r==='check')s.check++;if(r==='none')s.none++;
 }
 return s;
}
const resultOf=(e,n)=>{const {set,q}=questionOf.get(n);return ExamCore.outcome(set,q,e.ans[n]);};
function resultPage(id){
 const e=state.history.find(x=>x.id===id);
 if(!e){location.hash='home';return;}
 const s=score(e),exam=e.kind==='exam',parts=paper.parts.filter(p=>numbersOf(p).some(n=>e.qs.includes(n)));
 const names={right:'正解',wrong:'不正解',none:'未解答',check:'要確認'};
 const firstCheck=e.qs.find(n=>resultOf(e,n)==='check'),firstWrong=e.qs.find(n=>['wrong','none'].includes(resultOf(e,n)));
 main.replaceChildren(...[
  h('div',{class:'bar'},h('a',{class:'bar-back',href:'#home'},icon('back'),paperInfo.name),h('strong',{},exam?'模擬試験の結果':'練習の結果')),
  h('section',{class:'card result'},h('p',{class:'eyebrow'},scopeName(e.scope)+'　'+day(e.date)),
   h('h1',{},h('span',{class:'score'},String(s.right)),' / '+s.total+'問　',exam?'正解':'1回目で正解'),
   s.check?h('p',{class:'notice'},'自分で確かめる問題が '+s.check+'問 あります。解答例と比べて「できた／もう少し」を選ぶと、点数に入ります。'):null,
   exam&&e.used?h('p',{class:'facts'},'かかった時間：',[...new Set(parts.map(p=>p.section))].map(k=>sectionNames[k]+' '+clock(e.used[k]||0)+(timed(k)?'（制限 '+paperInfo.minutes[k]+'分）':'')).join('　')):null,
   h('div',{class:'buttons'},
    firstCheck?h('a',{class:'solid',href:'#review/'+id+'/'+firstCheck},'自分で確かめる'):null,
    firstWrong?h('a',{class:firstCheck?'ghost':'solid',href:'#review/'+id+'/'+firstWrong+'/wrong'},'間違いを見直す'):null,
    h('a',{class:'ghost',href:'#review/'+id+'/'+e.qs[0]},'全部の解説を読む'),
    h('a',{class:'ghost',href:exam?'#exam':'#practice/'+(e.scope==='review'?'review':e.scope)},exam?'もう一度受ける':'もう一度練習する')),
   h('p',{class:'small-note'},'正解した問題の数です。HSK の公式の得点の計算方法とは違います。')),
  h('section',{class:'card'},h('h2',{},'部分ごとの結果'),h('ul',{class:'part-results'},parts.map(p=>{
   const ns=numbersOf(p).filter(n=>e.qs.includes(n)),right=ns.filter(n=>resultOf(e,n)==='right').length;
   return h('li',{},h('div',{class:'part-result-head'},h('strong',{},sectionNames[p.section]+' 第'+partNumber(p)+'部分'),h('span',{},p.title),h('b',{},right+' / '+ns.length)),
    h('div',{class:'numbers'},ns.map(n=>{const r=resultOf(e,n);return h('a',{class:r,href:'#review/'+id+'/'+n,'aria-label':'問'+n+' '+names[r]},String(n));})));
  })),h('p',{class:'legend'},h('span',{class:'right'},'正解'),h('span',{class:'wrong'},'不正解'),h('span',{class:'none'},'未解答'),s.check?h('span',{class:'check'},'要確認'):null))
 ].filter(Boolean));
}
function reviewPage(id,number,only){
 const e=state.history.find(x=>x.id===id);
 if(!e||!questionOf.has(number)){location.hash='home';return;}
 const inEntry=u=>u.qs.some(q=>e.qs.includes(q.n)),bad=u=>u.qs.some(q=>e.qs.includes(q.n)&&resultOf(e,q.n)!=='right');
 const here=unitOf.get(number),list=allUnits.filter(u=>inEntry(u)&&(!only||bad(u)||u===here)),at=list.indexOf(here);
 const link=(u,cls,...kids)=>u?h('a',{class:cls,href:'#review/'+id+'/'+u.id+(only?'/wrong':'')},kids):h('span',{});
 const ctx={mode:'review',get:n=>e.ans[n],set(n,a){e.ans[n]=a;if(a.self)record(questionOf.get(n).q,a.self==='ok');saveState();},changed(){}};
 const view=unitView(here,ctx);
 main.classList.toggle('wide',view.root.classList.contains('split'));
 main.replaceChildren(
  h('div',{class:'bar'},h('a',{class:'bar-back',href:'#result/'+id},icon('back'),'結果'),h('strong',{},scopeName(here.part.id)),h('span',{class:'counter'},(at+1)+' / '+list.length),pinyinSwitch(),
   h('a',{class:'switch',href:'#review/'+id+'/'+number+(only?'':'/wrong'),'aria-pressed':String(Boolean(only)),role:'button'},'間違いだけ')),
  h('section',{class:'part-head slim'},h('h1',{},here.part.title)),
  h('div',{class:'stage'},view.root),
  h('nav',{class:'steps'},link(list[at-1],'ghost',icon('back'),'前へ'),h('span',{}),list[at+1]?link(list[at+1],'solid','次へ',icon('next')):h('a',{class:'solid',href:'#result/'+id},'結果に戻る')));
}

/* ---------- キーボード：A〜G・1〜7 で選び、Enter で次へ ---------- */
let keyboard=null;
document.addEventListener('keydown',e=>{
 if(!keyboard||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||dialog.open)return;
 if(e.target.closest('input,textarea,select'))return;
 if(e.key==='Enter'){if(!e.target.closest('button,a,summary')||e.target.closest('.options')){if(!keyboard.views().some(v=>!v.solved())){e.preventDefault();keyboard.next();}}return;}
 const i=/^[1-9]$/.test(e.key)?Number(e.key)-1:ExamCore.LETTERS.indexOf(e.key.toUpperCase());
 if(i<0||e.key.length!==1)return;
 const v=keyboard.views().find(x=>!x.solved()&&x.kind==='choice');
 const b=v&&v.root.querySelectorAll('.options .option')[i];
 if(b&&!b.disabled){e.preventDefault();b.click();}
});

/* ---------- 切り替え ---------- */
let opened=false;
function route(){
 leave();keyboard=null;
 main.classList.remove('wide','home');
 if(dialog.open)dialog.close();
 if(!paperId){catalogPage();return;}
 const [page,a,b,c]=location.hash.slice(1).split('/');
 const direct=/^q(\d+)$/.exec(page);
 document.title=paperInfo.name+'｜HSK 3.0 サンプル問題演習';
 applyPinyin(pinyinOn());
 if(direct&&unitOf.has(Number(direct[1])))practicePage(unitOf.get(Number(direct[1])).part.id,Number(direct[1]));
 else if(page==='practice'){
  const scope=oldScopes[a]||a;
  if(['all','review'].includes(scope)||sections().includes(scope)||paper.parts.some(p=>p.id===scope))practicePage(scope);
  else homePage();
 }else if(page==='exam')examPage();
 else if(page==='result')resultPage(a);
 else if(page==='review')reviewPage(a,Number(b),c==='wrong');
 else homePage();
 if(page==='history'&&document.getElementById('history'))document.getElementById('history').scrollIntoView();
 else scrollTo(0,0);
 if(opened)main.focus({preventScroll:true});
 opened=true;
}

function addScript(src){
 return new Promise((resolve,reject)=>{
  const s=document.createElement('script');
  s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error(src));
  document.head.append(s);
 });
}
async function start(){
 document.querySelector('.masthead').replaceWith(topbar());
 window.HSK_UI.measure(document.body);
 addEventListener('resize',()=>window.HSK_UI.measure(document.body));
 ExamPlayer.setRate(prefs.rate||1);
 if(paperId){
  try{await addScript(assetDir+'paper.js'+version);}
  catch{main.replaceChildren(h('p',{class:'card notice'},'問題を読み込めませんでした。通信状態を確かめて、ページを読み直してください。'));return;}
  await addScript(assetDir+'pinyin.js'+version).catch(()=>{});
  paper=window.examPaper;
  pinyinTable=ExamCore.pinyinTable(window.examPinyin);
  allUnits=ExamCore.units(paper);
  for(const u of allUnits)for(const q of u.qs)unitOf.set(q.n,u);
  for(const part of paper.parts)for(const set of part.sets)for(const q of set.questions)questionOf.set(q.n,{part,set,q});
  importOldHistory(paper);
 }
 addEventListener('hashchange',route);
 addEventListener('pagehide',()=>{if(paperId)saveState();});
 route();
}
start();
