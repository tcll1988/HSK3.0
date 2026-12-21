// サンプル問題の一覧。音声とPDFは ../HSK3.0_新版样卷/ の原本をそのまま使います。
// count は問題数、minutes は問題冊子にある試験時間（分）です。問題の中身は papers/<ID>/ にあります。
const sampleRoot='../HSK3.0_新版样卷/';
const paperCatalog={
 S1:{level:1,name:'1級',count:40,minutes:{listening:12,reading:20},pdf:'一级/样卷_题目.pdf',answers:'一级/样卷_答案.pdf',media:{main:'一级/样卷_录音.mp3'}},
 S2:{level:2,name:'2級',count:60,minutes:{listening:17,reading:25,writing:10},pdf:'二级/样卷_题目.pdf',answers:'二级/样卷_答案.pdf',media:{main:'二级/样卷_录音.mp3'}},
 S3:{level:3,name:'3級',count:70,minutes:{listening:23,reading:30,writing:20},pdf:'三级/样卷_题目.pdf',answers:'三级/样卷_答案.pdf',media:{main:'三级/样卷_录音.mp3'}},
 S4:{level:4,name:'4級',count:70,minutes:{listening:20,reading:30,writing:25},pdf:'四级/样卷_题目.pdf',answers:'四级/样卷_答案.pdf',media:{main:'四级/样卷_录音.mp3'}},
 S5:{level:5,name:'5級',count:72,minutes:{listening:25,reading:35,writing:40},pdf:'五级/样卷_题目.pdf',answers:'五级/样卷_答案.pdf',media:{main:'五级/样卷_录音.mp3'}},
 S6:{level:6,name:'6級',count:82,minutes:{listening:30,reading:40,writing:45},pdf:'六级/样卷_题目.pdf',answers:'六级/样卷_答案.pdf',media:{main:'六级/样卷_录音.mp3'}},
 S79:{level:7,name:'7〜9級',count:91,minutes:{listening:33,reading:50,writing:55,translation:42,speaking:20},pdf:'七-九级/样卷_题目.pdf',answers:'七-九级/样卷_答案.pdf',media:{main:'七-九级/样卷_听力录音.mp3',oral:'七-九级/样卷_口试录音.mp3'}},
 K3:{level:3,name:'3級 口頭試験',count:15,minutes:{speaking:15},pdf:'口语/三级_口语样卷.pdf',media:{main:'口语/三级_口语样卷_录音.mp3'}},
 K4:{level:4,name:'4級 口頭試験',count:5,minutes:{speaking:20},pdf:'口语/四级_口语样卷.pdf',media:{main:'口语/四级_口语样卷_录音.mp3'}},
 K5:{level:5,name:'5級 口頭試験',count:5,minutes:{speaking:23},pdf:'口语/五级_口语样卷.pdf',media:{main:'口语/五级_口语样卷_录音.mp3'}},
 K6:{level:6,name:'6級 口頭試験',count:5,minutes:{speaking:23},pdf:'口语/六级_口语样卷.pdf',media:{main:'口语/六级_口语样卷_录音.mp3'}}
};
const sectionNames={listening:'リスニング',reading:'読解',writing:'筆記',translation:'翻訳',speaking:'口頭'};
