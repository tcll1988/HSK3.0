// 画面に触れない処理：文の分解（ピンイン・空欄）、問題のまとめ方、採点、通し音声の位置。
// Node のテスト（tests/exam.test.js）と検査（tools/check-exam.js）からも読み込みます。
const ExamCore=(()=>{
 const HAN='\\u3400-\\u9fff〇';
 const LETTERS='ABCDEFGHIJ';

 // pinyin.js の「语{ピンイン}」の並びを、もとの文から引ける表にします。
 function pinyinTable(list){
  const table=new Map();
  for(const s of list||[])table.set(s.replace(/\{[^}]*\}/g,''),s);
  return table;
 }

 // 中国語の文を部品に分けます。
 // {w,p}：語とピンイン　{t}：そのままの文字　{blank}：空欄（番号。番号なしは0）　{u}：下線の始まり・終わり　{br}：改行
 function pieces(text,table){
  const source=(table&&table.get(text))||text;
  const mark=new RegExp('(['+HAN+']+)\\{([^}]*)\\}|<(/?)u>|【(\\d+)】|（　）|\\n','g');
  const out=[];
  let from=0,m;
  while((m=mark.exec(source))){
   if(m.index>from)out.push({t:source.slice(from,m.index)});
   if(m[1])out.push({w:m[1],p:m[2]});
   else if(m[0].endsWith('u>'))out.push({u:!m[3]});
   else if(m[4])out.push({blank:Number(m[4])});
   else if(m[0]==='\n')out.push({br:true});
   else out.push({blank:0});
   from=mark.lastIndex;
  }
  if(from<source.length)out.push({t:source.slice(from)});
  return out;
 }

 // 1画面に並べる問題のまとまり。音声・文章・並べ替えを共有する問題は分けません。
 const shared=set=>Boolean(set.audio||set.passage||set.order||set.material);
 function units(paper){
  const out=[];
  for(const part of paper.parts)for(const set of part.sets){
   const lists=shared(set)?[set.questions]:set.questions.map(q=>[q]);
   for(const qs of lists)out.push({id:qs[0].n,part,set,qs});
  }
  return out;
 }
 function pick(all,scope,record){
  if(scope==='all')return all;
  if(scope==='review')return all.filter(u=>u.qs.some(q=>record&&record[q.n]&&!record[q.n].ok));
  return all.filter(u=>u.part.id===scope||u.part.section===scope);
 }
 function shuffled(list,random){
  const a=list.slice();
  for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
 }
 // ランダム順でも部分の順番は変えず、部分の中だけを入れ替えます。
 function arrange(list,order,random=Math.random){
  if(order!=='random')return list.slice();
  const groups=[];
  for(const u of list){
   const last=groups[groups.length-1];
   if(last&&last[0].part===u.part)last.push(u);else groups.push([u]);
  }
  return groups.flatMap(g=>shuffled(g,random));
 }

 // 問題の種類：choice 選ぶ／order 並べ替え／char 漢字1字／short 短い答え／free 文・作文・翻訳／speak 話す
 function kindOf(set,q){
  if(q.speak)return 'speak';
  if(set.order)return 'order';
  if(q.options||set.bank)return 'choice';
  if(q.answer)return q.pinyin?'char':'short';
  return 'free';
 }
 function choices(set,q){
  return (q.options||set.bank||[]).map((o,i)=>({...o,v:o.label||LETTERS[i],used:!q.options&&set.used===LETTERS[i],fixed:set.fixed&&set.fixed.label===LETTERS[i]?set.fixed.pos:0}));
 }
 function choice(set,q,v){return choices(set,q).find(o=>o.v===v);}

 // 短い答えは、句読点・空白・全角半角の違いを無視して比べます。
 function plain(s){
  return String(s||'').normalize('NFKC').replace(/[\s，。、；：！？“”‘’「」『』（）《》…·・,.;:!?'"()<>\-—–]/g,'').toLowerCase();
 }
 function judge(set,q,v){
  const kind=kindOf(set,q);
  if(kind==='choice'||kind==='order')return v===q.answer;
  if(kind==='char')return plain(v)===q.answer;
  if(kind==='short')return [q.answer,...(q.accept||[])].some(x=>plain(x)===plain(v));
  return false;
 }
 const automatic=(set,q)=>['choice','order','char'].includes(kindOf(set,q));
 // 解答の結果：right／wrong／none（未解答）／check（自分で確かめる）
 function outcome(set,q,a){
  if(a&&a.self)return a.self==='ok'?'right':'wrong';
  if(!a||!a.v)return a&&a.spoke?'check':'none';
  if(judge(set,q,a.v))return 'right';
  return automatic(set,q)?'wrong':'check';
 }
 // 練習で「1回目で正解」だったか。
 const firstTry=a=>Boolean(a&&a.ok&&!(a.miss&&a.miss.length)&&a.self!=='ng');

 // 通し音声の [開始秒, 問題番号]。問題は「いちばん最後に始まったもの」を今の問題とします。
 function timeline(paper){
  const out=[];
  for(const part of paper.parts){
   if(part.section!=='listening')continue;
   for(const set of part.sets){
    if(set.audio)out.push([set.audio[0],set.questions[0].n]);
    for(const l of set.lines||[])if(l.n&&l.at)out.push([l.at[0],l.n]);
    for(const q of set.questions)if(q.audio)out.push([q.audio[0],q.n]);
   }
  }
  return out.sort((a,b)=>a[0]-b[0]);
 }
 function questionAt(line,t){
  let now=null;
  for(const [start,n] of line){if(start>t)break;now=n;}
  return now;
 }
 // 話す問題の録音には、準備と解答のための無音が続きます。話し終わりまでを再生の範囲にします。
 // n の付いた行（共通の音声の中の問い）は、問題ごとに聞くので含めません。
 function speech(range,lines){
  const ends=(lines||[]).filter(l=>l.at&&!l.n).map(l=>l.at[1]);
  return ends.length?[range[0],Math.min(range[1],Math.max(...ends)+.7)]:range;
 }
 // 日本語の説明文を、日本語の部分と「中国語だけの引用」に分けます。
 function quotes(text){
  return String(text||'').split(/(「[^「」]*」)/).filter(Boolean).map(s=>{
   const zh=s.startsWith('「')&&/[\u3400-\u9fff]/.test(s)&&!/[\u3040-\u30fa\u30fc-\u30ff]/.test(s);
   return zh?{zh:s.slice(1,-1)}:{ja:s};
  });
 }
 return {LETTERS,pinyinTable,pieces,shared,units,pick,arrange,kindOf,choices,choice,plain,judge,automatic,outcome,firstTry,timeline,questionAt,speech,quotes};
})();
if(typeof module!=='undefined')module.exports=ExamCore;
