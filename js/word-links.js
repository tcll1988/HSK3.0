/* 全単語の連想マップ。選んだ級の索引だけを作り、音声と進捗は元の ID で参照。 */
(function () {
  "use strict";
  var S = window.HSK_SYLLABUS;
  var themes = {
    a: "人・家族", b: "暮らし・持ち物", c: "食べ物・飲み物", d: "学校・学習",
    e: "交通・旅行", f: "時間・暦", g: "買い物・お金", h: "気持ち・性格",
    i: "体・健康", j: "仕事・職場", k: "言葉・会話", l: "芸術・スポーツ",
    m: "動き・動作", n: "数・量", o: "自然・環境", p: "場所・方向",
    q: "特徴・評価", r: "人との関わり", s: "社会・文化", t: "科学・技術",
    u: "文の組み立て", v: "変化・結果", w: "考え・判断", x: "政治・法律・安全",
    y: "産業・経済", z: "程度・頻度"
  };
  var starts = [0, 274, 354, 684, 1490, 2631, 4266, 10293];

  // Exclude ambiguous readings, neutral syllables and erhua from this comparison.
  function tones(word) {
    var marks = "āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ", sequence = "";
    if (word.pinyin.indexOf("/") !== -1) return "";
    Array.from(word.pinyin.toLowerCase()).forEach(function (letter) {
      var i = marks.indexOf(letter);
      if (i >= 0) sequence += i % 4 + 1;
    });
    return sequence.length === S.baseWord(word.hanzi).length ? sequence : "";
  }

  function index(vocab, level) {
    var records = new Map(), buckets = new Map(), all = [];
    function put(key, id) {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(id);
    }
    function lookup(key) { return buckets.get(key) || []; }

    vocab.forEach(function (w) {
      if (w.level !== level) return;
      var raw = window.HSK_WORD_CONTEXTS[w.id - 1] || "";
      var parts = /^([a-z])([^\[]*)\[([^\]]+)\](.*)$/.exec(raw);
      if (!parts || !themes[parts[1]] || parts[3] !== w.hanzi) throw new Error("Word context mismatch " + w.id);
      var pos = S.posGroups(w)[0];
      var r = {
        id: w.id, text: S.baseWord(w.hanzi), gloss: w.gloss, theme: parts[1], left: parts[2], right: parts[4],
        pos: pos ? pos.pos[0] : "", tone: tones(w), initial: w.pinyin.normalize("NFD")[0].toLowerCase()
      };
      r.frame = r.left + "〜" + r.right;
      r.chars = Array.from(new Set(r.text));
      records.set(w.id, r);
      all.push(w.id);
      put("theme:" + r.theme, w.id);
      put("word:" + r.text, w.id);
      put("frame:" + r.frame, w.id);
      put("length:" + r.text.length, w.id);
      put("initial:" + r.initial, w.id);
      if (r.pos) put("pos:" + r.pos, w.id);
      if (r.tone) put("tone:" + r.tone, w.id);
      r.chars.forEach(function (ch) { put("char:" + ch, w.id); });
    });

    // Only connect an entire context fragment to an unambiguous headword.
    records.forEach(function (r) {
      [r.left, r.right].forEach(function (part) {
        var found = lookup("word:" + part);
        if (found.length === 1 && found[0] !== r.id) {
          put("use:" + r.id, found[0]);
          put("use:" + found[0], r.id);
        }
      });
    });
    function list(theme) { return theme ? lookup("theme:" + theme) : all; }
    function map(id) {
      var root = records.get(id), groups = [], used = new Set([root.text]), meanings = new Set([root.gloss]);
      // Prefer overlap in meaning, writing and use. Every displayed link must
      // also match its branch label. Never pad the tree with unrelated words.
      function branch(key, title) {
        if (groups.length >= 4) return;
        var best = [], scores = [];
        lookup(key).forEach(function (n) {
          var r = records.get(n);
          if (used.has(r.text) || meanings.has(r.gloss) || best.some(function (i) {
            var other = records.get(i);
            return other.text === r.text || other.gloss === r.gloss;
          })) return;
          var score = (r.theme === root.theme ? 8 : 0) + (r.frame === root.frame ? 4 : 0) +
            (r.pos === root.pos ? 1 : 0) + (r.text.length === root.text.length ? 0.5 : 0) +
            0.4 / (1 + Math.abs(n - id));
          if (root.chars.some(function (ch) { return r.text.includes(ch); })) score += key === "frame:" + root.frame ? -2 : 2;
          var slot = !best.length || score > scores[0] ? 0 : 1;
          if (best.length === 2 && score <= scores[1]) return;
          best.splice(slot, 0, n);
          scores.splice(slot, 0, score);
          if (best.length > 2) { scores.pop(); best.pop(); }
        });
        if (best.length) {
          best.forEach(function (n) { used.add(records.get(n).text); meanings.add(records.get(n).gloss); });
          groups.push([title].concat(best));
        }
      }
      branch("theme:" + root.theme, themes[root.theme]);
      branch("frame:" + root.frame, root.frame);
      branch("use:" + id, "用例のつながり");
      // Display the more distinctive shared character first.
      var chars = root.chars.slice().sort(function (a, b) {
        return lookup("char:" + a).length - lookup("char:" + b).length;
      });
      for (var i = 0; i < chars.length; i++) {
        var before = groups.length;
        branch("char:" + chars[i], "同じ漢字「" + chars[i] + "」");
        if (before !== groups.length) break;
      }
      if (root.tone) branch("tone:" + root.tone, "声調 " + root.tone.split("").join("·"));
      if (root.pos) branch("pos:" + root.pos, "同じ品詞・" + S.posJapanese(root.pos));
      branch("length:" + root.text.length, root.text.length + "文字の語");
      branch("initial:" + root.initial, "ピンイン " + root.initial + "…");
      return { title: themes[root.theme], core: id, groups: groups };
    }
    return { list: list, map: map, record: function (id) { return records.get(id); } };
  }

  window.HSK_WORD_LINKS = { themes: themes, index: index, starts: starts, tones: tones };
})();
