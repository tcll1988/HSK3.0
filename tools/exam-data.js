// 在 Node 里读取样卷演习（exam/）的数据。
// tools/check-exam.js、tools/exam-pinyin.js 和 tests/exam.test.js 共用。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// 读取浏览器用的脚本，返回 names 里各个变量的值。
function load(file, names) {
  const context = vm.createContext({ window: {} });
  const code = fs.readFileSync(file, 'utf8');
  const tail = names.map((n) => `${JSON.stringify(n)}:typeof ${n}==='undefined'?window[${JSON.stringify(n)}]:${n}`).join(',');
  const value = vm.runInContext(`${code}\n;({${tail}})`, context, { filename: file });
  return JSON.parse(JSON.stringify(value));
}
const readCatalog = (examDir) => load(path.join(examDir, 'catalog.js'), ['sampleRoot', 'paperCatalog', 'sectionNames']);
const readPaper = (examDir, id) => load(path.join(examDir, 'papers', id, 'paper.js'), ['examPaper']).examPaper;
function readPinyin(examDir, id) {
  const file = path.join(examDir, 'papers', id, 'pinyin.js');
  return fs.existsSync(file) ? load(file, ['examPinyin']).examPinyin || [] : [];
}

const HAN = /[㐀-鿿〇]/;
// 去掉“语{拼音}”里的 { }，得到原来的句子。
const bare = (s) => s.replace(/\{[^}]*\}/g, '');

// 按出现的顺序，收集页面上会显示的全部中文句子：[{text, where}]
function strings(paper) {
  const found = new Map();
  const add = (text, where) => {
    if (typeof text === 'string' && HAN.test(text) && !found.has(text)) found.set(text, where);
  };
  const common = (x, where) => {
    for (const key of ['zh', 'ask', 'word', 'answer']) add(x[key], where);
    for (const line of x.lines || []) add(line.zh, where);
    for (const option of x.options || []) add(option.zh, where);
  };
  const example = (x, where) => { common(x, where); if (x.pick) add(x.pick.zh, where); };
  for (const part of paper.parts) {
    if (part.example) example(part.example, part.id + ' 的例题');
    for (const set of part.sets) {
      const first = `第${set.questions[0].n}题`;
      if (set.example) example(set.example, first + '的例题');
      for (const x of [...(set.lines || []), ...(set.passage || []), ...(set.bank || [])]) add(x.zh, first);
      if (set.material) {
        add(set.material.intro.zh, first);
        for (const block of set.material.blocks) {
          for (const cell of [block.title, ...(block.head || []), ...(block.items || []), ...(block.rows || []).flat()]) add(cell.zh, first);
        }
      }
      for (const q of set.questions) {
        common(q, `第${q.n}题`);
        for (const key of ['official', 'sample']) if (q[key]) add(q[key].zh, `第${q.n}题`);
      }
    }
  }
  return [...found].map(([text, where]) => ({ text, where }));
}

module.exports = { load, readCatalog, readPaper, readPinyin, strings, bare, HAN };
