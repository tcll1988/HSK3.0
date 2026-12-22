// 音声の再生と録音。長い録音の「開始秒〜終了秒」だけを、1つの <audio> で再生します。
const ExamPlayer=(()=>{
 const audio=new Audio();
 audio.preload='metadata';
 const listeners=new Set();
 let clip=null,want=null,goal=0,tries=0,watcher=0,rate=1,problem='';

 const same=(a,b)=>Boolean(a&&b&&a.src===b.src&&a.start===b.start&&a.end===b.end);
 const finish=c=>Number.isFinite(c.end)?c.end:(audio.duration||Infinity);
 function tell(){
  const now={clip,time:want===null?audio.currentTime:want,playing:Boolean(clip)&&!audio.paused,problem};
  for(const f of [...listeners])f(now);
 }
 function tick(){
  if(!clip||audio.paused)return;
  // 頭から流れてしまったときは、位置を合わせ直します。くり返すなら、途中から再生できないサーバー（Range 非対応）です。
  if(want===null&&audio.currentTime<clip.start-1.5){
   if(tries++<2)moveTo(goal);else{problem='range';audio.pause();}
   return;
  }
  if(audio.currentTime>=finish(clip)){audio.pause();want=clip.start;}
  tell();
 }
 function moveTo(t){
  want=goal=t;
  if(audio.readyState>=1)audio.currentTime=t;
 }
 audio.addEventListener('loadedmetadata',()=>{if(want!==null&&Math.abs(audio.currentTime-want)>.3)audio.currentTime=want;tell();});
 audio.addEventListener('seeked',()=>{if(!audio.paused)want=null;tell();});
 audio.addEventListener('playing',()=>{if(!audio.seeking)want=null;clearInterval(watcher);watcher=setInterval(tick,50);tell();});
 audio.addEventListener('pause',()=>{clearInterval(watcher);tell();});
 audio.addEventListener('ended',()=>{if(clip)want=clip.start;tell();});
 audio.addEventListener('error',()=>{if(clip){problem='load';tell();}});

 function play(next,from){
  const start=from===undefined?next.start:Math.min(Math.max(from,next.start),finish(next));
  clip=next;problem='';tries=0;
  if(audio.dataset.file!==next.src||audio.error){
   audio.dataset.file=next.src;
   want=goal=start;
   audio.src=next.src+'#t='+start;
  }else moveTo(start);
  audio.playbackRate=rate;
  const started=audio.play();
  if(started)started.catch(e=>{if(e.name!=='AbortError'&&!problem){problem=e.name==='NotAllowedError'?'':'load';tell();}});
  tell();
 }
 const position=c=>same(c,clip)?Math.min(Math.max(want===null?audio.currentTime:want,c.start),finish(c)):c.start;
 return {
  play,position,
  playing:c=>same(c,clip)&&!audio.paused,
  toggle(c){if(same(c,clip)&&!audio.paused)audio.pause();else play(c,position(c));},
  // 再生中なら続けて、止まっていれば位置だけを動かします。
  seek(c,t){
   const to=Math.min(Math.max(t,c.start),finish(c)-.05);
   if(same(c,clip)&&audio.dataset.file===c.src){moveTo(to);tell();}else play(c,to);
  },
  stop(){audio.pause();},
  // 再生はせずに、次に再生する位置だけを決めます（模擬試験の続きから）。
  cue(c,t){audio.pause();clip=c;problem='';want=goal=t;if(audio.dataset.file!==c.src){audio.dataset.file=c.src;audio.src=c.src+'#t='+t;}else moveTo(t);tell();},
  length:()=>audio.duration,
  rate:()=>rate,
  setRate(v){rate=v;audio.playbackRate=v;},
  listen(f){listeners.add(f);return()=>listeners.delete(f);}
 };
})();

// 録音はブラウザーの中だけで扱い、どこにも送らず、保存もしません。
const ExamRecorder=(()=>{
 let stream=null,recorder=null,chunks=[],turn=0;
 const supported=()=>Boolean(window.MediaRecorder&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);
 function release(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;recorder=null;}
 return {
  supported,
  recording:()=>Boolean(recorder&&recorder.state==='recording'),
  // マイクが使えれば true。使えなければ false（時間だけ計ります）。
  async start(){
   this.cancel();
   if(!supported())return false;
   const mine=turn;
   let mic;
   try{mic=await navigator.mediaDevices.getUserMedia({audio:true});}catch{return false;}
   // 許可を待つ間に画面を離れていたら、すぐにマイクを閉じます。
   if(mine!==turn){mic.getTracks().forEach(t=>t.stop());return false;}
   stream=mic;
   chunks=[];
   recorder=new MediaRecorder(stream);
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   recorder.start();
   return true;
  },
  // 録音を終えて、聞き返すための URL を返します。
  stop(){
   return new Promise(resolve=>{
    if(!this.recording()){release();resolve('');return;}
    const mine=recorder;
    mine.onstop=()=>{const url=URL.createObjectURL(new Blob(chunks,{type:mine.mimeType||'audio/webm'}));release();resolve(url);};
    mine.stop();
   });
  },
  cancel(){turn++;if(recorder){recorder.onstop=null;if(recorder.state!=='inactive')recorder.stop();}release();}
 };
})();
