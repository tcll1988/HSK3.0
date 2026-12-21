// どの問題を開くか、学習の記録（この端末のブラウザーの中だけに保存します）。
const requestedPaper=new URLSearchParams(location.search).get('paper');
const paperId=Object.prototype.hasOwnProperty.call(paperCatalog,requestedPaper)?requestedPaper:'';
const paperInfo=paperCatalog[paperId];
const assetDir='papers/'+paperId+'/';
// index.html の「?v=数字」を問題のデータにも付けます。数字を上げると、全部が新しく読み込まれます。
const version=new URL(document.currentScript.src).search;
// 日本語や記号を含むパスを1区切りずつ URL エンコードします（file:// でも GitHub Pages でも動くように）。
function samplePath(rel){return sampleRoot+rel.split('/').map(encodeURIComponent).join('/');}

let storageOK=true;
function readStore(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
function writeStore(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{storageOK=false;}}

// 全部の級に共通の設定：rate 再生速度、auto 次の問題の音声を自動で再生
const prefs=readStore('hsk3-sample-prefs')||{};
function savePrefs(){writeStore('hsk3-sample-prefs',prefs);}

// 級ごとの記録
// record：問題番号 → {ok:1回目で正解なら1, t:日時}　drafts：練習の途中　exam：模擬試験の途中　history：終わった練習・試験
const stateKey=id=>'hsk3-sample-'+id+'-v2';
const emptyState=()=>({record:{},drafts:{},exam:null,history:[],pinyin:null});
let state=Object.assign(emptyState(),paperId?readStore(stateKey(paperId)):null);
function saveState(){writeStore(stateKey(paperId),state);}

// 前の版（-v1）の履歴を1度だけ引き継ぎます。
const oldScopes={all:'all',listen:'listening',read:'reading',write:'writing',translate:'translation',speak:'speaking'};
function importOldHistory(paper){
 if(readStore(stateKey(paperId)))return;
 const old=readStore('hsk3-sample-'+paperId+'-v1');
 if(!old||!Array.isArray(old.history))return;
 const known=new Set(paper.parts.flatMap(p=>p.sets.flatMap(s=>s.questions.map(q=>q.n))));
 for(const r of old.history){
  const qs=(r.sequence||[]).filter(n=>known.has(n)),ans={};
  for(const n of qs){
   const v=(r.written&&r.written[n])||(r.answers&&r.answers[n]);
   if(v||(r.checked&&r.checked[n]))ans[n]={v,self:r.checked&&r.checked[n]?'ok':undefined};
  }
  if(qs.length)state.history.push({id:'v1-'+r.id,kind:r.kind==='exam'?'exam':'practice',scope:oldScopes[r.mode]||'all',date:r.date,qs,ans});
 }
 saveState();
}
