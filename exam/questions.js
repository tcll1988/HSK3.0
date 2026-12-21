// 問題の表示。mode は practice（1問ごとに正誤と解説）、exam（正誤を出さない）、review（結果の見直し）。
// ctx = {mode, get(n) → 解答, set(n,解答), changed(q)}。解答は {v:選んだ記号・書いた文, miss:[誤答], ok, shown, self}。

// 空欄に入れる正解。
function answerText(set,q){
 const o=ExamCore.choice(set,q,q.answer);
 if(o)return o.zh?zh(o.zh):o.v;
 return q.answer?zh(q.answer):null;
}

// 選択肢。compact は「選択肢が別の場所に並んでいて、記号だけを選ぶ」形。
function optionList(set,q,{a,mode,compact,revealed,solved,taken,onpick}){
 const list=ExamCore.choices(set,q);
 const longest=Math.max(...list.map(o=>o.zh?o.zh.length:0));
 const kind=compact?'letters':list.some(o=>o.img)?'pics n'+list.length:list.some(o=>o.label)?'judges':'texts'+(longest<=9?' short':'')+(longest<=4&&list.length>4?' words':'');
 return h('div',{class:'options '+kind,style:compact?'--n:'+list.length:undefined,role:'group','aria-label':'問'+q.n+'の選択肢'},list.map(o=>{
  const right=revealed&&o.v===q.answer;
  const wrong=revealed&&!right&&(a.v===o.v||(a.miss||[]).includes(o.v));
  const chosen=!revealed&&a.v===o.v;
  const tag=o.used?'例題で使用':o.fixed?o.fixed+'番目に固定':!revealed&&!chosen&&taken&&taken[o.v]?'問'+taken[o.v]+'で選択':'';
  const cls='option'+(right?' right':'')+(wrong?' wrong':'')+(chosen?' chosen':'')+(tag?' taken':'');
  const mark=right?icon('check'):wrong?icon('cross'):null;
  const body=compact?null:h('span',{class:'option-body'},
   o.img?picture(o.img,o.ja,'option-pic'):null,
   o.label?h('span',{},o.ja):o.zh?zh(o.zh):null,
   revealed&&o.ja&&!o.label?h('span',{class:'ja'},o.ja):null,
   tag?h('span',{class:'tag'},tag):null);
  const name=compact||o.img?o.v+(o.img&&o.ja?'：'+o.ja:'')+(tag?'（'+tag+'）':''):undefined;
  const inner=[h('span',{class:'letter'},o.v),body,mark];
  if(solved)return h('div',{class:cls+(revealed?' lookable':''),'data-v':o.v},inner);
  return h('button',{type:'button',class:cls,'data-v':o.v,'aria-pressed':chosen||wrong?'true':'false','aria-label':name,title:compact&&tag?tag:undefined,disabled:Boolean(o.used||o.fixed),onclick:()=>onpick(o.v)},inner);
 }));
}

// 文章や並べ替えの上に1度だけ並べる選択肢。
function bankView(set,title,open){
 const list=ExamCore.choices(set,{});
 const pics=list.some(o=>o.img);
 return h('section',{class:'bank'+(pics?' bank-pics':'')+(open?' lookable':'')},h('h3',{},title),
  h('ul',{},list.map(o=>h('li',{class:o.used?'taken':''},h('span',{class:'letter'},o.v),
   h('div',{},o.img?picture(o.img,o.ja):zh(o.zh),open&&!o.img?ja(o.ja):null,o.used||o.fixed?h('span',{class:'tag'},o.used?'例題で使用':o.fixed+'番目に固定'):null)))));
}

function samples(q){
 const out=[];
 for(const [key,title] of [['official','公式の解答例'],['sample','解答例（このサイトが作ったもの）']]){
  const s=q[key];
  if(s)out.push(h('section',{class:'sample lookable'},h('h4',{},title),zh(s.zh,{tag:'p'}),ja(s.ja)));
 }
 return out;
}
// 正解の理由とポイント。
function reasons(q){
 return [q.why?note(q.why,'why'):null,q.tip?h('div',{class:'tip'},h('strong',{},'ポイント'),note(q.tip)):null];
}

// 自分で確かめる問題の「できた／もう少し」。
function selfCheck(a,labels,onpick){
 return h('div',{class:'self-check'},h('p',{},labels[0]),
  h('div',{class:'buttons'},
   h('button',{type:'button',class:'choice-ok'+(a.self==='ok'?' chosen':''),'aria-pressed':String(a.self==='ok'),onclick:()=>onpick('ok')},labels[1]),
   h('button',{type:'button',class:'choice-ng'+(a.self==='ng'?' chosen':''),'aria-pressed':String(a.self==='ng'),onclick:()=>onpick('ng')},labels[2])));
}

function recorderView(q,onspoke){
 const status=h('p',{class:'rec-status','aria-live':'polite'}),dial=h('strong',{class:'rec-time'}),box=h('div',{class:'buttons'}),result=h('div',{class:'rec-result'});
 let timer=0,phase='idle',url='';
 const button=(label,run,cls='solid',i)=>h('button',{type:'button',class:cls,onclick:run},i?icon(i):null,label);
 function count(seconds,done){
  clearInterval(timer);
  const end=Date.now()+seconds*1000;
  const show=()=>{const left=Math.max(0,Math.ceil((end-Date.now())/1000));dial.textContent=clock(left);if(!left){clearInterval(timer);done();}};
  show();timer=setInterval(show,200);
 }
 function idle(){
  phase='idle';clearInterval(timer);dial.textContent='';
  box.replaceChildren(...[
   q.prep?button('準備を始める（'+spell(q.prep)+'）',prepare):null,
   button('録音を始める（'+spell(q.speak)+'）',record,q.prep?'ghost':'solid','mic')].filter(Boolean));
 }
 function prepare(){
  ExamPlayer.stop();phase='prep';status.textContent='準備の時間です。話す内容をメモしてもかまいません。';
  count(q.prep,record);
  box.replaceChildren(button('準備を終えて録音する',record,'solid','mic'),button('やめる',()=>{status.textContent='';idle();},'ghost'));
 }
 async function record(){
  ExamPlayer.stop();clearInterval(timer);phase='rec';
  document.dispatchEvent(new CustomEvent('exam:recording',{detail:root}));
  status.textContent='マイクの準備をしています…';box.replaceChildren();
  const mic=await ExamRecorder.start();
  if(phase!=='rec')return;
  status.textContent=mic?'録音しています。話してください。':'マイクを使えないので録音はしません。時間を計るので、声に出して答えてください。';
  root.classList.toggle('is-recording',mic);
  count(q.speak,finish);
  box.replaceChildren(button(mic?'録音を終える':'話し終えた',finish,'solid','stop'));
 }
 async function finish(){
  if(phase!=='rec')return;
  phase='done';clearInterval(timer);dial.textContent='';root.classList.remove('is-recording');
  if(url)URL.revokeObjectURL(url);
  url=await ExamRecorder.stop();
  result.replaceChildren(...(url?[h('p',{},'自分の録音を聞く'),h('audio',{controls:true,src:url,onplay:()=>ExamPlayer.stop()})]:[]));
  status.textContent='おつかれさまでした。';
  box.replaceChildren(button('もう一度話す',record,'ghost','redo'));
  onspoke();
 }
 const root=h('div',{class:'recorder'},h('div',{class:'rec-row'},status,dial),box,result,
  h('small',{},'録音はこの画面の中だけで使い、保存も送信もしません。'));
 // ほかの問題で録音を始めたら、こちらは止めます。
 const other=e=>{if(e.detail!==root&&(phase==='rec'||phase==='prep')){ExamRecorder.cancel();root.classList.remove('is-recording');status.textContent='';idle();}};
 document.addEventListener('exam:recording',other);
 whenLeaving(()=>{document.removeEventListener('exam:recording',other);clearInterval(timer);phase='left';ExamRecorder.cancel();if(url)URL.revokeObjectURL(url);});
 idle();
 return root;
}

function questionView(unit,q,ctx){
 const {set}=unit,kind=ExamCore.kindOf(set,q),n=q.n,mode=ctx.mode,exam=mode==='exam',review=mode==='review';
 const get=()=>ctx.get(n)||{};
 const compact=kind==='order'||(kind==='choice'&&!q.options&&!ExamCore.choices(set,q)[0].label&&(exam||Boolean(set.passage)));
 const alone=unit.qs.length===1&&!set.audio;
 // 模擬試験では通しの音声だけを使います。口頭試験は1問ずつ聞いて答えます。
 const sound=!exam||unit.part.section==='speaking';
 const solved=()=>review||(!exam&&Boolean(get().ok));
 function revealed(){
  if(review)return true;
  if(exam)return false;
  const a=get();
  if(kind==='choice'||kind==='char')return Boolean(a.ok||(a.miss&&a.miss.length));
  return Boolean(a.ok||a.shown);
 }
 function put(patch,quiet){ctx.set(n,{...get(),...patch});if(!quiet){draw();ctx.changed(q);}}

 const top=h('div',{class:'q-top'}),stem=h('div',{class:'stem'}),task=h('div',{class:'task'}),opts=h('div',{class:'options-slot'}),fb=h('div',{class:'feedback-slot','aria-live':'polite'});
 const root=h('section',{class:'q'+(compact?' compact':''),'data-n':n,id:'q'+n},top,stem,task,opts,fb);

 // 音声：1問だけの画面では再生バー、共通の音声がある画面では「問いを聞く」だけを置きます。
 const spoken=q.lines||(set.lines||[]).filter(l=>l.n===n);
 top.append(h('h3',{class:'q-no'},kind==='order'?q.pos+'番目':'問'+n));
 if(kind==='order')top.append(h('span',{class:'q-sub'},'問'+n));
 if(sound&&q.audio&&alone)top.append(playerBar(clipOf(kind==='speak'?ExamCore.speech(q.audio,q.lines):q.audio,q.track),'問'+n+'の音声'));
 else if(sound&&set.audio){
  const line=spoken.find(l=>l.at),range=q.audio||(line&&line.at);
  if(range){
   const clip=clipOf(range,q.track||set.track);
   const b=h('button',{type:'button',class:'small',onclick:()=>ExamPlayer.toggle(clip)},icon('play'),'問いを聞く');
   whenLeaving(ExamPlayer.listen(()=>{const on=ExamPlayer.playing(clip);if(b.dataset.on!==String(on)){b.dataset.on=on;b.firstChild.replaceWith(icon(on?'pause':'play'));}}));
   top.append(b);
  }
 }

 function drawStem(){
  const open=revealed(),fill={};
  if(open&&q.zh)fill[0]=kind==='char'?h('ruby',{class:'given'},q.answer,h('rt',{},q.pinyin)):answerText(set,q);
  else if(kind==='char')fill[0]=h('span',{class:'hint'},q.pinyin);
  stem.classList.toggle('lookable',open);
  stem.replaceChildren(...[
   kind==='order'&&!open?h('p',{class:'preview',lang:get().v?'zh-CN':undefined},get().v?ExamCore.choice(set,q,get().v).zh:'（まだ選んでいません）'):null,
   q.img?h('figure',{class:'photo'+(q.min?' large':'')},picture(q.img,q.alt)):null,
   q.images?h('div',{class:'photos'+(q.images.length===4?' four':'')},q.images.map((p,i)=>h('figure',{},picture(p.img,p.ja),h('figcaption',{},'写真'+(i+1))))):null,
   q.pinyin&&kind==='choice'?h('p',{class:'pinyin-clue'},q.pinyin):null,
   q.word&&kind!=='choice'?h('p',{class:'word-clue'},'使う語：',zh(q.word),open?h('span',{class:'ja'},'（'+q.wordJa+'）'):null):null,
   q.word&&kind==='choice'&&open?h('p',{class:'word-clue'},zh(q.word),h('span',{class:'ja'},'（'+q.wordJa+'）')):null,
   q.en?h('div',{class:'source',lang:'en'},h('p',{},q.en)):null,
   q.enJa&&open?h('details',{class:'fold'},h('summary',{},'英文の日本語訳を見る'),h('p',{},q.enJa)):null,
   q.zh?zh(q.zh,{tag:'p',cls:'stem-text',fill}):null,
   open?ja(q.ja):null,
   q.ask?zh(q.ask,{tag:'p',cls:'ask'}):null,
   open?ja(q.askJa):null].filter(Boolean));
 }

 // 書く問題・話す問題の入力欄（描き直しても消えないよう、最初に1度だけ作ります）。
 let field=null;
 if(kind==='char'||kind==='short'){
  field=h('input',{type:'text',lang:'zh-CN',autocomplete:'off',spellcheck:'false',maxlength:40,value:get().v||'',class:kind==='char'?'char-field':'short-field','aria-label':'問'+n+'の答え',readonly:review});
  const form=h('form',{class:'answer-form',onsubmit:e=>{e.preventDefault();submit();}},field,exam||review?null:h('button',{type:'submit',class:'solid'},'答え合わせ'));
  if(!review)field.addEventListener('input',()=>{if(exam)put({v:field.value.trim()},true),ctx.changed(q);});
  task.append(form);
 }else if(kind==='free'){
  const count=h('span',{class:'count'});
  field=h('textarea',{lang:'zh-CN',rows:q.min?9:q.word?2:7,spellcheck:'false','aria-label':'問'+n+'の解答',readonly:review,value:get().v||''});
  const measure=()=>{const m=ExamCore.plain(field.value).length;count.textContent=m+'字'+(q.min?'（'+q.min+'字以上）':'');count.classList.toggle('enough',Boolean(q.min&&m>=q.min));};
  field.addEventListener('input',()=>{measure();put({v:field.value},true);if(exam)ctx.changed(q);});
  measure();
  task.append(field,count);
 }else if(kind==='speak'&&!review){
  task.append(recorderView(q,()=>{if(exam){put({spoke:true},true);ctx.changed(q);}}));
 }

 function submit(){
  // 模擬試験では正誤を出さず、次の入力欄へ移るだけです。
  if(exam){
   const list=[...document.querySelectorAll('.char-field,.short-field')],next=list[list.indexOf(field)+1];
   if(next)next.focus();else field.blur();
   return;
  }
  const v=field.value.trim(),a=get();
  if(!v||a.ok){field.focus();return;}
  if(ExamCore.judge(set,q,v)){put({v,ok:true});return;}
  if(kind==='short'){put({v,shown:true});return;}
  put({v,miss:[...(a.miss||[]),v]});
  field.select();
 }
 function choose(v){
  const a=get();
  if(review||a.ok)return;
  if(exam){put({v});return;}
  if(kind!=='choice')return;
  put(ExamCore.judge(set,q,v)?{v,ok:true}:{v,miss:[...(a.miss||[]),v]});
 }

 function verdict(){
  const a=get();
  if(review){
   const r=ExamCore.outcome(set,q,a);
   const mine=a.v&&kind!=='free'?'あなたの解答：'+a.v+'　':'';
   if(kind==='free'||kind==='speak')return [r==='none'?'none':r==='check'?'check':r,r==='none'?'未解答':r==='check'?'自分で確かめましょう':r==='right'?'自己採点：できた':'自己採点：もう少し'];
   return [r,(r==='right'?'正解　':r==='none'?'未解答　':r==='check'?'自分で確かめましょう　':'不正解　')+mine+(r==='right'&&!a.self?'':'正解：'+q.answer)];
  }
  if(kind==='choice'||kind==='char'){
   if(a.ok)return ['right',a.miss&&a.miss.length?'そのとおりです。次へ進みましょう。':'正解です。'];
   const jp=q.jp&&a.v===q.jp?'「'+q.jp+'」は日本の漢字です。':'';
   return ['wrong',kind==='char'?jp+'正解は「'+q.answer+'」です。正しい字を入力すると次へ進めます。':'正解は '+q.answer+' です。'+q.answer+' を選ぶと次へ進めます。'];
  }
  if(kind==='short'&&a.ok&&!a.self)return ['right','正解です。'];
  if(kind==='short')return ['check','公式の解答：'+q.answer];
  return ['check',''];
 }
 function drawFeedback(){
  const a=get();
  if(!revealed()){
   if(!exam&&(kind==='free'||kind==='speak')){
    if(!fb.querySelector('.show-sample'))fb.replaceChildren(h('button',{type:'button',class:'ghost show-sample',onclick:()=>{ExamPlayer.stop();put({shown:true});}},kind==='speak'&&!q.sample&&!q.official?'文を見て確かめる':'解答例と解説を見る'));
   }else fb.replaceChildren();
   return;
  }
  if(kind==='order'&&!review&&!a.ok){fb.replaceChildren();return;}
  const [state,text]=kind==='order'?orderVerdict(a):verdict();
  const manual=kind==='free'||kind==='speak'||(kind==='short'&&(a.shown||review)&&!(a.ok&&!a.self)&&!(review&&ExamCore.judge(set,q,a.v)));
  const words=kind==='short'?['意味が合っていれば正解です。自分の答えはどうでしたか。','合っていた','ちがっていた']:
   [q.sample||q.official?'解答例は一例です。自分の解答はどうでしたか。':'聞いた文をそのまま言えましたか。','できた','もう少し'];
  fb.replaceChildren(h('div',{class:'feedback '+state},
   text?h('p',{class:'verdict'},state==='right'?icon('check'):state==='wrong'?icon('cross'):null,text):null,
   samples(q),reasons(q),
   alone&&q.lines?transcript(q.lines,q.track):spoken.length&&set.audio?transcript(spoken,q.track||set.track,'問いの原文'):null,
   manual&&(!review||a.v||a.spoke)?selfCheck(a,words,s=>put({self:s,ok:true,shown:true})):null));
 }
 const orderVerdict=a=>{const right=a.v===q.answer||(review?false:a.ok&&!(a.miss&&a.miss.length));return right?['right','正解です。']:[a.v||(a.miss&&a.miss.length)?'wrong':'none',(a.v||a.miss?'':'未解答　')+'正解は '+q.answer+' です。'];};

 function draw(){
  const focused=document.activeElement&&root.contains(document.activeElement)&&document.activeElement.dataset.v;
  const a=get();
  drawStem();
  if(kind==='choice'||kind==='order')opts.replaceChildren(optionList(set,q,{a,mode,compact,revealed:revealed(),solved:solved(),taken:ctx.taken&&ctx.taken(unit,q),onpick:kind==='order'?v=>ctx.place(unit,q,v):choose}));
  if(field&&(kind==='char'||kind==='short')){field.readOnly=solved();const b=task.querySelector('button');if(b)b.hidden=solved()||(kind==='short'&&Boolean(a.shown));}
  drawFeedback();
  root.classList.toggle('solved',solved()&&!review);
  if(focused){const again=root.querySelector('button[data-v="'+focused+'"]');if(again)again.focus({preventScroll:true});}
 }
 draw();
 return {n,q,root,draw,choose:v=>kind==='order'?ctx.place(unit,q,v):choose(v),solved,revealed,kind};
}

function materialView(m,open){
 const cell=c=>[zh(c.zh),open?ja(c.ja):null];
 return h('section',{class:'material'+(open?' lookable':'')},zh(m.intro.zh,{tag:'p'}),open?ja(m.intro.ja):null,m.blocks.map(b=>[
  h('h3',{},cell(b.title)),
  b.rows?h('div',{class:'table-wrap'},h('table',{},h('thead',{},h('tr',{},b.head.map(c=>h('th',{scope:'col'},cell(c))))),h('tbody',{},b.rows.map(r=>h('tr',{},r.map(c=>h('td',{},cell(c)))))))):
   h('ol',{},b.items.map(c=>h('li',{},cell(c))))]));
}

// 1画面分の問題（共通の音声・文章・選択肢と、その問題）。
function unitView(unit,ctx){
 const {set,qs}=unit,mode=ctx.mode,exam=mode==='exam';
 const first=qs[0].n,last=qs[qs.length-1].n,span=first===last?'問'+first:'問'+first+'〜'+last;
 let views=[],showJa=true,wasDone=null;
 const done=()=>mode==='review'||(!exam&&views.every(v=>v.solved()));
 const shared=h('div',{class:'shared'}),list=h('div',{class:'questions'}),after=h('div',{class:'after'});

 // 並べ替え：1つの段落は1か所だけに置けます。
 const local={...ctx,
  changed(q){refresh();ctx.changed(q);},
  place(u,q,v){
   if(done()||(ctx.get(q.n)||{}).ok)return;
   for(const other of qs)if(other!==q&&(ctx.get(other.n)||{}).v===v)ctx.set(other.n,{...ctx.get(other.n),v:undefined});
   ctx.set(q.n,{...(ctx.get(q.n)||{}),v});
   views.forEach(x=>x.draw());refresh();ctx.changed(q);
  },
  // ほかの問題で使った選択肢（1つの選択肢を1回だけ使う形式）。
  taken(u,q){
   if(q.options||!set.bank||set.bank[0].label)return null;
   const out={};
   for(const other of set.questions)if(other!==q){const a=ctx.get(other.n)||{};if(a.v&&(exam||set.order||a.ok))out[a.v]=other.n;}
   return out;
  }};

 const passage=set.passage&&h('article',{class:'passage'});
 function drawPassage(){
  if(!passage)return;
  const fill={};
  for(const v of views)if(v.revealed()&&set.passage.some(p=>p.zh.includes('【'+v.n+'】')))fill[v.n]=answerText(set,v.q);
  const open=done(),top=passage.scrollTop;
  passage.classList.toggle('lookable',open);
  passage.replaceChildren(...[
   open?h('button',{type:'button',class:'small toggle-ja','aria-pressed':String(showJa),onclick:()=>{showJa=!showJa;drawPassage();}},showJa?'日本語訳を隠す':'日本語訳を表示'):null,
   set.photo?h('figure',{class:'photo'},picture(set.photo.img,set.photo.ja)):null,
   ...set.passage.map(p=>h('div',{class:'para'},zh(p.zh,{tag:'p',fill}),open&&showJa?ja(p.ja):null)),
   set.figure?h('figure',{class:'photo figure'},picture(set.figure.img,set.figure.ja)):null].filter(Boolean));
  passage.scrollTop=top;
 }
 const bankSlot=h('div',{});
 const banked=set.bank&&!set.bank[0].label&&(set.passage||set.order||exam);
 function drawBank(){
  if(!banked)return;
  if(set.order&&done()){
   const seq=[...qs.map(q=>[q.pos,q.answer]),...(set.fixed?[[set.fixed.pos,set.fixed.label]]:[])].sort((a,b)=>a[0]-b[0]);
   const rest=ExamCore.choices(set,{}).filter(o=>!seq.some(x=>x[1]===o.v));
   const row=(v,label)=>{const o=ExamCore.choice(set,{},v);return h('li',{},h('span',{class:'letter'},v),h('div',{},label?h('span',{class:'tag'},label):null,zh(o.zh),ja(o.ja)));};
   bankSlot.replaceChildren(h('section',{class:'bank lookable'},h('h3',{},'正しい順番'),h('ol',{},seq.map(([pos,v])=>row(v,set.fixed&&set.fixed.pos===pos?'位置が決まっている段落':'')),rest.map(o=>row(o.v,'使わない段落')))));
  }else bankSlot.replaceChildren(bankView(set,set.order?'並べ替える段落':'選択肢',done()));
 }
 const check=h('button',{type:'button',class:'solid check-order',onclick:()=>{
  for(const q of qs){const a=ctx.get(q.n)||{};ctx.set(q.n,a.v===q.answer?{...a,ok:true}:{...a,ok:true,miss:[a.v]});}
  views.forEach(v=>v.draw());refresh();ctx.changed(qs[0]);
 }},'答え合わせをする');
 function refresh(){
  const now=done();
  drawPassage();
  if(set.order)check.disabled=!qs.every(q=>(ctx.get(q.n)||{}).v);
  check.hidden=!set.order||exam||now;
  if(now===wasDone)return;
  wasDone=now;drawBank();
  after.replaceChildren(...(now&&!exam?[
   set.lines?transcript(set.lines,set.track,'音声の内容（全文）'):null,
   booklet([...(set.pages||[]),...qs.map(q=>q.page)])].filter(Boolean):[]));
  if(material)material.replaceWith(material=materialView(set.material,now));
 }
 let material=null;
 const talk=unit.part.section==='speaking';
 if(set.audio&&(!exam||talk))shared.append(playerBar(clipOf(talk?ExamCore.speech(set.audio,set.lines):set.audio,set.track),span+'の音声'));
 if(set.material){material=materialView(set.material,false);shared.append(material);}
 if(set.example&&exam)shared.append(exampleView(set.example,true,span+'の例題を見る'));
 if(passage)shared.append(passage);
 views=qs.map(q=>questionView(unit,q,local));
 if(set.fixed)list.append(h('p',{class:'fixed-slot'},set.fixed.pos+'番目は段落 '+set.fixed.label+' に決まっています。'));
 if(banked)(passage?list:shared).append(bankSlot);
 if(shared.childNodes.length===1)shared.classList.add('single');
 list.append(...views.map(v=>v.root),check);
 const split=Boolean(passage||set.material||set.order||exam&&banked);
 const root=h('article',{tabindex:-1,class:'unit'+(split?' split':'')+(set.order?' ordering':'')},shared.childNodes.length?shared:null,list,after);
 refresh();
 return {root,views,done,qs};
}

// 例題（公式の問題冊子・録音にある例）。模擬試験では通しの音声を使うので、例題だけの再生はしません。
function exampleView(e,silent,label='例題を見る'){
 const pics=e.images,answer=e.answer;
 const options=(pics||e.options||[]).map((o,i)=>{
  const v=ExamCore.LETTERS[i],right=(pics||e.options).length>1&&v===answer;
  return h('div',{class:'option'+(right?' right':'')},(pics||e.options).length>1?h('span',{class:'letter'},v):null,h('span',{class:'option-body'},o.img?picture(o.img,o.ja,'option-pic'):zh(o.zh),!o.img&&o.ja?h('span',{class:'ja'},o.ja):null),right?icon('check'):null);
 });
 const chosen=e.pick?h('div',{class:'option right'},h('span',{class:'letter'},answer),h('span',{class:'option-body'},e.pick.img?picture(e.pick.img,e.pick.ja,'option-pic'):zh(e.pick.zh),e.pick.img?null:h('span',{class:'ja'},e.pick.ja)),icon('check')):null;
 const free=!options.length&&!chosen||options.length===1;
 const body=h('div',{class:'example lookable'},
  e.audio&&!silent?playerBar(clipOf(e.audio),'例題の音声'):null,
  e.word&&e.word!==answer?h('p',{class:'word-clue'},'使う語：',zh(e.word)):null,
  e.pinyin?h('p',{class:'pinyin-clue'},e.pinyin):null,
  e.lines?transcript(e.lines,undefined,'音声の内容'):null,
  e.zh?zh(e.zh,{tag:'p',cls:'stem-text'}):null,!e.lines||e.zh?ja(e.ja):null,
  e.ask?zh(e.ask,{tag:'p',cls:'ask'}):null,ja(e.askJa),
  options.length?h('div',{class:'options '+(pics?'pics n'+options.length:'texts')},options):null,chosen?h('div',{class:'options '+(e.pick.img?'pics n3':'texts')},chosen):null,
  free&&answer?h('p',{class:'example-answer'},'答え：',zh(answer)):null,
  e.note?note(e.note,'why'):null);
 return h('details',{class:'fold example-fold'},h('summary',{},label),body);
}
