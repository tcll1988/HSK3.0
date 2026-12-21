// 画面の部品：要素作り、中国語の文（ピンイン・空欄）、日本語の説明、再生バー、音声の原文。
function h(tag,props,...kids){
 const e=document.createElement(tag);
 for(const [k,v] of Object.entries(props||{})){
  if(v===undefined||v===null||v===false)continue;
  if(k==='class')e.className=v;
  else if(k==='value')e.value=v;
  else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
  else e.setAttribute(k,v===true?'':v);
 }
 e.append(...kids.flat(Infinity).filter(x=>x!==undefined&&x!==null&&x!==false&&x!==''));
 return e;
}
const iconPaths={
 play:'<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
 pause:'<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"/>',
 sound:'<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" stroke="none"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
 stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
 back:'<path d="m14 6-6 6 6 6"/>',
 next:'<path d="m10 6 6 6-6 6"/>',
 check:'<path d="m5 13 4 4L19 7"/>',
 cross:'<path d="M6 6l12 12M18 6 6 18"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 file:'<path d="M7 3h7l5 5v13H7zM14 3v5h5"/>',
 redo:'<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4"/>'
};
function icon(name){
 const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
 s.setAttribute('class','icon');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');
 s.innerHTML=iconPaths[name];
 return s;
}
const clock=s=>{const n=Math.max(0,Math.floor(s));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
const spell=s=>s<60?s+'秒':s%60?Math.floor(s/60)+'分'+s%60+'秒':s/60+'分';

// 中国語の文。fill は空欄に入れる内容 {番号:要素}。
function zh(text,{tag='span',cls='',fill={}}={}){
 const root=h(tag,{class:('zh '+cls).trim(),lang:'zh-CN'});
 let box=root;
 for(const x of ExamCore.pieces(text,pinyinTable)){
  if(x.w)box.append(h('ruby',{class:'w'},x.w,h('rt',{},x.p)));
  else if(x.u){box=h('u',{});root.append(box);}
  else if(x.u===false)box=root;
  else if(x.br)box.append(h('br'));
  else if('blank' in x)box.append(blank(x.blank,fill[x.blank]));
  else box.append(x.t);
 }
 return root;
}
// 空欄。content は入れる内容（答え、または手がかりのピンイン .hint）。長い答えだけ途中で改行します。
function blank(n,content){
 const text=content&&content.textContent||content||'',hint=content&&content.className==='hint';
 return h('span',{class:'blank'+(content&&!hint?' filled':'')+(text.replace(/[^㐀-鿿]/g,'').length>8?' long':''),'data-blank':n||undefined},
  content||(n?String(n):h('span',{class:'sr-only'},'（空欄）')));
}
// 日本語の説明。かなを含まない「…」は中国語として表示します。
function note(text,cls){
 return h('p',{class:cls},ExamCore.quotes(text).map(x=>x.zh?h('span',{lang:'zh-CN',class:'quote'},'「'+x.zh+'」'):x.ja));
}
const ja=(text,cls='')=>text?h('p',{class:('ja '+cls).trim()},text):null;
function picture(name,alt,cls){return h('img',{class:cls,src:assetDir+'img/'+name+'.webp',alt:alt||'',loading:'lazy',decoding:'async'});}

// 再生バー。1つの問題（または共通の音声）の範囲だけを再生します。plain は通し音声用（速さなどを出しません）。
const clipOf=(range,track)=>range&&{src:samplePath(paperInfo.media[track||'main']),start:range[0],end:range[1]};
function playerBar(clip,label,plain){
 const length=()=>Number.isFinite(clip.end)?clip.end-clip.start:(ExamPlayer.length()||0)-clip.start;
 const button=h('button',{type:'button',class:'play','aria-label':label+'を再生',onclick:()=>ExamPlayer.toggle(clip)},icon('play'));
 const bar=h('input',{type:'range',min:0,max:1000,step:1,value:0,'aria-label':'再生位置'});
 const time=h('span',{class:'time'});
 const warn=h('p',{class:'player-error',role:'alert',hidden:true});
 let dragging=false;
 bar.addEventListener('input',()=>{dragging=true;time.textContent=clock(bar.value/1000*length())+' / '+clock(length());});
 bar.addEventListener('change',()=>{dragging=false;ExamPlayer.seek(clip,clip.start+bar.value/1000*length());});
 const speed=h('select',{'aria-label':'再生速度',onchange:e=>{ExamPlayer.setRate(Number(e.target.value));prefs.rate=Number(e.target.value);savePrefs();}},
  [0.6,0.75,0.9,1,1.25].map(v=>h('option',{value:v,selected:v===ExamPlayer.rate()},v+'倍')));
 const root=h('div',{class:'player'+(plain?' plain-player':'')},
  h('div',{class:'player-row'},button,
   h('div',{class:'player-main'},h('span',{class:'player-label'},label),bar),
   time,
   plain?null:h('button',{type:'button',class:'small',onclick:()=>ExamPlayer.seek(clip,ExamPlayer.position(clip)-3)},'3秒戻る'),
   plain?null:h('label',{class:'speed'},h('span',{class:'sr-only'},'再生速度'),speed)),warn);
 let shown=null;
 function draw(now){
  const on=ExamPlayer.playing(clip),t=ExamPlayer.position(clip)-clip.start,all=length();
  if(on!==shown){button.replaceChildren(icon(on?'pause':'play'));button.setAttribute('aria-label',label+(on?'を一時停止':'を再生'));root.classList.toggle('is-playing',on);shown=on;}
  if(!dragging){bar.value=all>0?Math.round(t/all*1000):0;time.textContent=clock(t)+' / '+(all>0?clock(all):'–:––');}
  const bad=now&&now.problem&&now.clip&&now.clip.src===clip.src?now.problem:'';
  warn.hidden=!bad;
  if(bad)warn.textContent=bad==='range'?'この開き方では、録音の途中から再生できません。GitHub Pages で開くか、index.html を直接開いてください。':'音声を読み込めませんでした。通信状態を確かめて、もう一度押してください。';
 }
 draw();
 whenLeaving(ExamPlayer.listen(draw));
 return root;
}

// 話し手の表示。
const speakers={'男':'男性','女':'女性','问':'問い','记者':'記者'};
// 音声の原文と日本語訳。1文ずつ聞き直せ、再生中の文が目立ちます。
function transcript(lines,track,title='音声の内容'){
 const playable=lines.some(l=>l.at);
 const rows=lines.map(l=>{
  const clip=l.at&&clipOf(l.at,track);
  const row=h('li',{class:'line'+(l.who==='问'?' is-question':'')},
   clip?h('button',{type:'button',class:'line-play','aria-label':'この文を聞く',onclick:()=>ExamPlayer.toggle(clip)},icon('play')):playable?h('span',{class:'line-play'}):null,
   h('div',{},speakers[l.who]?h('span',{class:'who'},speakers[l.who]):null,zh(l.zh),ja(l.ja)));
  return {row,l,clip};
 });
 const src=samplePath(paperInfo.media[track||'main']);
 whenLeaving(ExamPlayer.listen(now=>{
  for(const {row,l,clip} of rows){
   if(!l.at)continue;
   const here=Boolean(now.playing&&now.clip&&now.clip.src===src&&now.time>=l.at[0]-.05&&now.time<l.at[1]);
   row.classList.toggle('now',here);
   const own=ExamPlayer.playing(clip),b=row.firstChild;
   if(row.dataset.own!==String(own)){row.dataset.own=own;b.replaceChildren(icon(own?'stop':'play'));}
  }
 }));
 return h('section',{class:'transcript lookable'},h('h3',{},title),h('ul',{},rows.map(x=>x.row)));
}

// 問題冊子のページ画像（開いたときに読み込みます）。
function booklet(pages){
 const list=[...new Set(pages.filter(Boolean))];
 if(!list.length)return null;
 return h('details',{class:'fold booklet'},h('summary',{},'問題冊子のページを見る（'+list.map(p=>p+'ページ').join('・')+'）'),
  list.map(p=>h('a',{href:assetDir+'pages/'+p+'.webp',target:'_blank',rel:'noopener'},h('img',{src:assetDir+'pages/'+p+'.webp',alt:'問題冊子 '+p+'ページ（大きく開く）',loading:'lazy',width:1133,height:1602}))));
}
