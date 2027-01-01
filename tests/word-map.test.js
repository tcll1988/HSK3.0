const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({ window: {} });
for (const file of ['js/hsk.js', 'js/syllabus.js', 'data/vocab.js', 'data/word-maps.js', 'js/word-map.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
}
const { HSK, HSK_SYLLABUS: S, HSK_WORD_MAP: maps, HSK_WORD_MAPS: data, HSK_VOCAB } = context.window;
const vocab = HSK.prepareVocab(HSK_VOCAB);
const entries = new Map(vocab.map(w => [w.id, w]));

test('maps use exact recorded vocabulary IDs with meaningful quiz pools in each level', () => {
  for (const kind of ['scene', 'theme', 'pair']) {
    for (let n = 1; n <= 7; n++) {
      const topics = data[kind].filter(t => t.level === n);
      assert.ok(topics.length, kind + ' ' + n);
      for (const t of topics) {
        const ids = maps.topicIds(t);
        assert.equal(ids.length, 1 + 2 * t.groups.length);
        for (const id of ids) {
          const w = entries.get(id);
          assert.ok(w && w.audio && w.level <= n && data.labels[id], String(id));
        }
        if (kind === 'pair') {
          assert.equal(S.baseWord(entries.get(t.core).hanzi), t.title);
          assert.equal(t.phrases.length, ids.length - 1);
          assert.ok(t.phrases.every(Boolean));
        }
        const quiz = ids.filter(id => entries.get(id).level === n);
        assert.ok(quiz.length > 0 && quiz.length <= 10);
        for (const mode of ['gloss', 'listen']) {
          const round = HSK.buildRound(vocab, n, mode, 99, quiz.length, quiz);
          assert.deepEqual(Array.from(round, q => q.entryId), Array.from(quiz));
          assert.ok(round.every(q => q.choices.length === 4 && q.choices.filter(c => c.keyed).length === 1));
        }
      }
    }
  }
});

test('all combinations have full sentences, four choices and contextual Japanese', () => {
  const sentences = new Set();
  for (const t of data.scene) {
    for (let mask = 0; mask < 16; mask++) {
      const picks = [0, 1, 2, 3].map(i => mask >> i & 1);
      const { chunks, ja } = maps.sentence(t, picks, data.labels);
      const tokens = chunks.flat();
      const text = tokens.map(token => {
        if (token.punctuation) {
          assert.match(token.punctuation, /^[，。]$/);
          return token.punctuation;
        }
        const w = entries.get(token.id);
        assert.ok(w && w.pinyin && w.level <= t.level);
        return S.baseWord(w.hanzi);
      }).join('');
      for (let i = 0; i < 4; i++) {
        const slot = 'ABCD'[i], id = t.groups[i][picks[i] + 1];
        assert.equal(tokens.find(token => token.branch === i).id, id);
        const gloss = t.translations?.[slot]?.[picks[i]] || data.labels[id];
        assert.ok(ja.includes(gloss), ja);
      }
      assert.match(text, /^[\u3400-\u9fff，]+。$/);
      assert.doesNotMatch(ja, /undefined|[A-D]/);
      assert.ok(ja.endsWith('。'));
      sentences.add(text);
    }
  }
  assert.equal(sentences.size, data.scene.length * 16);
  assert.ok(sentences.has('我和妈妈在家吃面包，喝牛奶。'));
  assert.ok(sentences.has('我和朋友在学校吃包子，喝茶。'));
});

test('character branches keep homographs, original IDs and the selected level first', () => {
  assert.ok(vocab.every(w => maps.characters(w).length > 0));
  const groups = maps.family(vocab, 5, '看', 2657);
  assert.equal(groups[0][1], 2657);
  const ids = groups.flatMap(g => g.slice(1));
  assert.ok(ids.includes(99) && ids.includes(2657));
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(groups.every(g => g.slice(1).every(id => S.levelText(entries.get(id).level) + '級' === g[0])));
  for (const ch of '学车会教研理议') {
    const pages = maps.family(vocab, 1, ch);
    assert.ok(pages.every(g => g.length === 2 || g.length === 3));
    assert.deepEqual(new Set(pages.flatMap(g => g.slice(1))), new Set(vocab.filter(w => w.hanzi.includes(ch)).map(w => w.id)));
  }
});
