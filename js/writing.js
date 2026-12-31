/* 書く練習：書写字を、指やマウスで書き順どおりに書きます。漢字の画面（js/syllabus-views.js）から使います。
 * 筆画データ data/strokes/*.js と js/vendor/hanzi-writer.min.js は、練習を始めたときに読み込みます。
 * window.HSK_WRITING（data/writing.js）と HSK_SYLLABUS を使います。 */
(function () {
  "use strict";

  var ROUND = 10;             // 1回に書く字の数
  var SVG = "http://www.w3.org/2000/svg";
  var VERSION = "20261231-write1";
  var strokes = {};           // 字 -> { s: 筆画, m: 書く線, j: 日本の字形, o: 書き順がちがう画 }
  var loading = {};           // ファイル -> Promise

  window.HSK_STROKES = function (part) { Object.assign(strokes, part); };

  function script(path) {
    if (!loading[path]) {
      loading[path] = new Promise(function (resolve, reject) {
        var node = document.createElement("script");
        node.src = path + (/^https?:$/.test(window.location.protocol) ? "?v=" + VERSION : "");
        node.onload = resolve;
        node.onerror = function () {
          node.remove();
          delete loading[path];   // もう一度読み込めるように
          reject(new Error(path));
        };
        document.head.appendChild(node);
      });
    }
    return loading[path];
  }

  function create(ctx) {
    var S = window.HSK_SYLLABUS;
    var study = window.HSK_STUDY;
    var data = window.HSK_WRITING;
    var lists = window.HSK_CHARS.write;
    var el = ctx.el;
    var ui = ctx.ui;
    var words = new Map();    // 字 -> 出題に使う単語
    var chosen = {};          // 書写字の表 -> { pick, mode }

    /* ---------- データ ---------- */

    function place(ch) {
      return S.WRITE_KEYS.reduce(function (found, key) {
        var n = found ? -1 : Array.from(lists[key].chars).indexOf(ch);
        return n === -1 ? found : { key: key, file: Math.floor(n / data.size) + 1 };
      }, null);
    }

    function ready(ch) {
      var where = place(ch);
      return Promise.all([
        window.HanziWriter || script("js/vendor/hanzi-writer.min.js"),
        strokes[ch] || script("data/strokes/" + where.key + "_" + String(where.file).padStart(2, "0") + ".js")
      ]);
    }

    /* 出題に使う単語：その級までの語、音声がその語だけを読むもの、1字の語の順に選びます。 */
    function wordFor(ch) {
      if (!words.has(ch)) {
        var key = place(ch).key;
        var level = key === "1-2" ? 2 : key === "7-9" ? 7 : Number(key);
        words.set(ch, S.wordsWithChar(ctx.vocab, ch).sort(function (a, b) {
          return Math.max(a.level, level) - Math.max(b.level, level) ||
            (a.audioText ? 1 : 0) - (b.audioText ? 1 : 0) ||
            (S.baseWord(a.hanzi) === ch ? 0 : 1) - (S.baseWord(b.hanzi) === ch ? 0 : 1) ||
            a.level - b.level || a.id - b.id;
        })[0]);
      }
      return words.get(ch);
    }

    function record(ch) { return ctx.progress().kanji.writing[ch]; }

    function save(ch, next) {
      ctx.progress().kanji.writing[ch] = next;
      ctx.saveProgress();
    }

    function pools(key) {
      var all = Array.from(lists[key].chars);
      var fresh = all.filter(function (ch) { return !record(ch); });
      var due = all.filter(function (ch) { return record(ch) && study.isDue(record(ch)); });
      var japan = all.filter(function (ch) { return data.japan[ch]; });
      return { all: all, fresh: fresh, due: due, japan: japan };
    }

    /* 1回分の字。まだ書いていない字を大綱の順に、足りなければ復習の字、残りの字の順に足します。 */
    function pickRound(key, pick) {
      var pool = pools(key);
      var from = pick === "japan" ? pool.japan : pick === "due" ? pool.due : pool.all;
      function part(test) { return from.filter(test); }
      return part(function (ch) { return !record(ch); })
        .concat(part(function (ch) { return record(ch) && study.isDue(record(ch)); }))
        .concat(window.HSK.shuffle(part(function (ch) { return record(ch) && !study.isDue(record(ch)); }), Math.random))
        .slice(0, ROUND);
    }

    /* ---------- 図 ---------- */

    function shape(tag, attributes, parent) {
      var node = document.createElementNS(SVG, tag);
      Object.keys(attributes).forEach(function (name) { node.setAttribute(name, attributes[name]); });
      if (parent) parent.appendChild(node);
      return node;
    }

    // 田の字のます目
    function grid(svg) {
      shape("path", { d: "M512 40V984M40 512H984", class: "write-guide" }, svg);
    }

    function glyph(outlines, label, marks) {
      var svg = shape("svg", { viewBox: "0 0 1024 1024", role: "img", "aria-label": label, class: "write-glyph" });
      var group = shape("g", { transform: "translate(0 900) scale(1 -1)" }, svg);
      var moved = (marks || []).map(function (mark) { return mark[0]; });
      outlines.forEach(function (d, i) { shape("path", moved.indexOf(i + 1) === -1 ? { d: d } : { d: d, class: "is-moved" }, group); });
      (marks || []).forEach(function (mark) {
        var x = Math.max(80, Math.min(944, mark[1]));
        var y = Math.max(80, Math.min(944, 900 - mark[2]));
        shape("circle", { cx: x, cy: y, r: 78 }, svg);
        shape("text", { x: x, y: y + 42, "text-anchor": "middle" }, svg).textContent = String(mark[0]);
      });
      return svg;
    }

    /* 日本の漢字とのちがい。ちがいのない字は null。 */
    function comparison(ch) {
      var kind = data.japan[ch];
      var item = strokes[ch];
      if (!kind || !item.j) return null;
      var forms = item.j.map(function (form) { return form[0]; });
      var box = el("div", "write-compare");
      box.setAttribute("data-compare", kind[0]);
      var pair = el("div", "write-pair");
      function side(name, svgs, lang) {
        var figure = el("figure", "write-side is-" + lang);
        var row = el("div", "write-side-glyphs");
        svgs.forEach(function (svg) { row.appendChild(svg); });
        figure.appendChild(row);
        figure.appendChild(el("figcaption", null, name));
        pair.appendChild(figure);
      }
      side("日本", item.j.map(function (form) { return glyph(form[1], "日本の「" + form[0] + "」", item.o && item.o[0]); }), "ja");
      side("中国", [glyph(item.s, "中国の「" + ch + "」", item.o && item.o[1])], "zh");
      box.appendChild(pair);
      box.appendChild(el("p", "write-note", {
        f: "日本の「" + forms.join("・") + "」は、中国では" + (forms.length > 2 ? "どれも" : forms.length > 1 ? "どちらも" : "") + "「" + ch + "」と書きます。",
        n: "日本は" + item.j[0][1].length + "画、中国は" + item.s.length + "画です。",
        o: "書き順が日本とちがいます。色のついた画に気をつけましょう。",
        s: "画数は同じですが、形が少しちがいます。"
      }[kind[0]]));
      return box;
    }

    /* ---------- 書くます ---------- */

    function pad(ch, memory, hooks) {
      var box = el("div", "write-pad");
      box.setAttribute("data-write-pad", ch);
      box.setAttribute("role", "img");
      box.setAttribute("aria-label", "書くところ。指やマウスで1画ずつ書きます");
      grid(box.appendChild(shape("svg", { viewBox: "0 0 1024 1024", "aria-hidden": "true" })));
      var target = box.appendChild(el("div", "write-target"));
      var item = strokes[ch];
      var writer = null;
      var watching = 0;       // 書き順を見せている回

      function color(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#1e2245"; }
      function side() { return Math.round(target.clientWidth) || 300; }

      function quiz() {
        hooks.stroke(0, item.s.length);
        writer.quiz({
          leniency: 1.25,
          showHintAfterMisses: memory ? 3 : 2,
          onCorrectStroke: function (state) { hooks.stroke(state.strokeNum + 1, item.s.length); },
          onMistake: function (state) { hooks.miss(state.mistakesOnStroke); },
          onComplete: function (state) { hooks.done(state.totalMistakes); }
        });
      }

      return {
        node: box,
        start: function () {
          writer = window.HanziWriter.create(target, ch, {
            width: side(), height: side(), padding: 0,
            showCharacter: false, showOutline: !memory,
            strokeColor: color("--ink"), outlineColor: color("--line"),
            drawingColor: color("--site"), highlightColor: color("--word"),
            drawingWidth: 34, strokeAnimationSpeed: 1.2, delayBetweenStrokes: 220,
            charDataLoader: function () { return { strokes: item.s, medians: item.m }; }
          });
          quiz();
        },
        again: function () {
          watching += 1;
          writer.cancelQuiz();
          writer.hideCharacter({ duration: 0 });
          if (memory) writer.hideOutline({ duration: 0 });
          quiz();
        },
        watch: function () {
          var turn = watching += 1;
          writer.cancelQuiz();
          if (memory) writer.showOutline({ duration: 0 });
          writer.animateCharacter({
            onComplete: function (result) {
              if (result && result.canceled) return;
              setTimeout(function () { if (turn === watching && box.isConnected) hooks.watched(); }, 700);
            }
          });
        },
        resize: function () { if (writer && target.clientWidth) writer.updateDimensions({ width: side(), height: side() }); }
      };
    }

    /* ---------- 練習 ---------- */

    /* host：漢字の画面の入れ物。options：list（書く字）、memory、key、close */
    function run(host, options) {
      var list = options.list;
      var memory = options.memory;
      var index = 0;
      var results = [];
      var current = null;
      var app = host.closest(".app");
      var view = el("div", "write-run");
      app.classList.add("is-writing");
      host.replaceChildren(view);
      window.addEventListener("resize", resize);

      function resize() {
        if (!view.isConnected) window.removeEventListener("resize", resize);
        else if (current) current.resize();
      }

      function leave() {
        window.removeEventListener("resize", resize);
        ctx.stopAudio();
        app.classList.remove("is-writing");
        options.close();
      }

      function head(done) {
        var box = el("div", "practice-head");
        var row = el("div", "practice-head-row");
        var back = ui.iconButton("icon-button", "left", "書く練習をやめて、漢字の一覧へもどる");
        back.setAttribute("data-write-close", "");
        back.addEventListener("click", leave);
        row.appendChild(back);
        var titles = el("div", "practice-titles");
        var title = el("h2", null, memory ? "見ないで書く" : "なぞって書く");
        title.tabIndex = -1;
        titles.appendChild(title);
        titles.appendChild(el("p", "practice-kind", "HSK " + S.levelText(options.key) + "級の書ける字"));
        row.appendChild(titles);
        row.appendChild(el("p", "practice-numbers", (done ? list.length : index + 1) + " / " + list.length + "字"));
        box.appendChild(row);
        var track = el("div", "progress-track");
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", "書いた字");
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", String(list.length));
        track.setAttribute("aria-valuenow", String(results.length));
        list.forEach(function (ch, i) { track.appendChild(el("span", i >= results.length ? null : results[i].ok ? "is-right" : "is-wrong")); });
        box.appendChild(track);
        return box;
      }

      /* 出題のカード。見ないで書くときは、書く字を□にします（ピンインと意味は設定に関係なく見せます）。 */
      function prompt(ch, entry) {
        var box = el("div", "write-prompt");
        var copy = el("div", "write-prompt-copy");
        var title = el("div", "write-title");
        var line = el("p", "write-word");
        line.lang = "zh-CN";
        Array.from(S.baseWord(entry.hanzi)).forEach(function (part) {
          if (part !== ch) return line.appendChild(document.createTextNode(part));
          var mark = el("mark", memory ? "is-blank" : null, memory ? "" : part);
          if (memory) mark.setAttribute("aria-label", "書く字");
          mark.setAttribute("data-write-char", "");
          line.appendChild(mark);
        });
        title.appendChild(line);
        title.appendChild(el("p", memory ? "write-pinyin" : "write-pinyin pinyin", entry.pinyin));
        copy.appendChild(title);
        copy.appendChild(el("p", memory ? "write-gloss" : "write-gloss gloss", entry.gloss));
        var note = ctx.audioNote(entry);
        if (note) copy.appendChild(el("p", "audio-note", note));
        box.appendChild(copy);
        box.appendChild(ctx.listenButton(entry));
        box.reveal = function () {
          line.querySelectorAll(".is-blank").forEach(function (mark) {
            mark.className = "";
            mark.removeAttribute("aria-label");
            mark.textContent = ch;
          });
        };
        return box;
      }

      function button(className, text, hook, action) {
        var node = el("button", className, text);
        node.type = "button";
        node.setAttribute(hook, "");
        node.addEventListener("click", action);
        return node;
      }

      function show() {
        ctx.stopAudio();
        current = null;
        var ch = list[index];
        var turn = index;
        var body = el("div", "practice-body");
        body.appendChild(el("p", "write-loading", "お手本を読み込んでいます…"));
        view.replaceChildren(head(false), body);
        view.querySelector("h2").focus({ preventScroll: true });
        window.scrollTo(0, 0);
        ready(ch).then(function () {
          if (!view.isConnected || turn !== index) return;
          write(ch, body);
          list.slice(index + 1).forEach(function (next) { ready(next).catch(function () {}); });
        }, function () {
          if (!view.isConnected || turn !== index) return;
          var box = el("div", "empty-state");
          box.appendChild(el("strong", null, "お手本を読み込めませんでした"));
          box.appendChild(el("p", null, "通信を確かめて、もう一度お試しください。"));
          box.appendChild(button("secondary-button", "もう一度読み込む", "data-write-retry", show));
          body.replaceChildren(box);
        });
      }

      function write(ch, body) {
        var entry = wordFor(ch);
        var helped = false;
        var finished = false;
        var compare = comparison(ch);
        var card = prompt(ch, entry);
        var feedback = el("p", "feedback");
        feedback.setAttribute("role", "status");
        var after = el("div", "write-after");
        var bar = el("div", "practice-bar");
        bar.hidden = true;
        bar.appendChild(button("next", index === list.length - 1 ? "結果を見る" : "次の字へ", "data-write-next", forward));
        var skip = button("write-skip", "とばす", "data-write-skip", function () {
          results.push({ ch: ch, ok: false, skipped: true });
          forward();
        });

        function forward() {
          index += 1;
          if (index < list.length) show(); else finish();
        }

        function say(text, result) {
          feedback.textContent = text;
          if (result) feedback.setAttribute("data-result", result); else feedback.removeAttribute("data-result");
        }

        var paper = pad(ch, memory, {
          stroke: function (n, total) {
            if (!finished && n < total) say(n ? n + " / " + total + "画" : "1画目から書きましょう（全部で" + total + "画）");
          },
          miss: function (count) { say(count >= (memory ? 3 : 2) ? "光った線が、次の1画です" : "もう一回！", "wrong"); },
          done: function (mistakes) {
            var ok = !helped && mistakes <= Math.max(1, Math.floor(strokes[ch].s.length / 5));
            if (!finished) {
              finished = true;
              if (memory) save(ch, ok ? study.reviewCorrect(record(ch)) : study.reviewWrong(record(ch)));
              else if (!record(ch)) save(ch, study.sanitizeReview(null));
              results.push({ ch: ch, ok: ok || !memory });
              view.querySelector(".practice-head").replaceWith(head(false));
              bar.hidden = false;
              skip.hidden = true;
              card.reveal();
              if (compare && memory) after.appendChild(compare);
              if (memory && ok) after.appendChild(learnedButton(ch));
            }
            say(ok || !memory ? "書けました！" : "最後まで書けました。もう一度練習しましょう", ok || !memory ? "right" : "wrong");
            ctx.stopAudio();        // 同じ語が残っていると、再生ではなく停止になるため
            if (entry.audio) ctx.playEntry(entry);
          },
          watched: function () {
            if (finished) say("もう一度、1画目からどうぞ");
            paper.again();
          }
        });

        var tools = el("div", "write-tools");
        tools.appendChild(button("secondary-button", "書き順を見る", "data-write-watch", function () {
          if (!finished) helped = true;
          say("書き順を見ています");
          paper.watch();
        }));
        tools.appendChild(button("secondary-button", "書き直す", "data-write-again", function () {
          if (finished) say("もう一度、1画目からどうぞ");
          paper.again();
        }));
        tools.appendChild(skip);

        var side = el("div", "write-info");
        side.appendChild(card);
        if (compare && !memory) side.appendChild(compare);
        side.appendChild(after);
        var desk = el("div", "write-desk");
        desk.appendChild(paper.node);
        desk.appendChild(feedback);
        desk.appendChild(tools);
        desk.appendChild(bar);
        var columns = el("div", "write-columns" + (compare && !memory ? " has-compare" : ""));
        columns.appendChild(side);
        columns.appendChild(desk);
        body.replaceChildren(columns);
        ctx.markButtons();
        current = paper;
        paper.start();
      }

      function learnedButton(ch) {
        var node = el("button", "kanji-mark");
        node.type = "button";
        node.setAttribute("data-kanji-learned", "write");
        function label() {
          var on = ctx.isLearned("write", ch);
          node.setAttribute("aria-pressed", on ? "true" : "false");
          node.textContent = (on ? "✓ " : "○ ") + "書ける字として覚えた";
        }
        label();
        node.addEventListener("click", function () { ctx.toggleLearned("write", ch); label(); });
        return node;
      }

      function finish() {
        ctx.stopAudio();
        current = null;
        var wrong = results.filter(function (item) { return !item.ok; }).map(function (item) { return item.ch; });
        var right = results.length - wrong.length;
        var body = el("div", "practice-body");
        var card = el("div", "summary-card");
        card.appendChild(el("h3", null, "おつかれさまでした！"));
        var score = el("div", "summary-score");
        score.appendChild(el("strong", null, String(right)));
        score.appendChild(el("span", null, "/ " + list.length + "字" + (memory ? " 書けました" : " なぞりました")));
        card.appendChild(score);
        card.appendChild(el("p", "summary-message", !memory
          ? "次は、お手本を見ないで書いてみましょう。"
          : results.some(function (item) { return !item.ok && !item.skipped; }) ? "まちがえた字は、今日の「復習」に出ます。" : "書けた字は、日をおいて「復習」に出ます。"));
        body.appendChild(card);
        var cells = el("ul", "kanji-grid write-results");
        cells.setAttribute("aria-label", "書いた字");
        results.forEach(function (item) {
          var cell = el("li", "kanji-cell" + (item.ok ? " is-learned" : ""), item.ch);
          cell.lang = "zh-CN";
          cell.setAttribute("aria-label", item.ch + (item.ok ? "（書けた）" : item.skipped ? "（とばした）" : "（もう一度）"));
          cells.appendChild(cell);
        });
        body.appendChild(cells);
        var actions = el("div", "summary-actions");
        var traced = results.filter(function (item) { return !item.skipped; }).map(function (item) { return item.ch; });
        function go(chars, mode) {
          run(host, { list: chars, memory: mode, key: options.key, close: options.close });
        }
        if (!memory && traced.length) {
          actions.appendChild(button("next", "この" + traced.length + "字を見ないで書く", "data-write-recall", function () { go(traced, true); }));
        } else if (memory && wrong.length) {
          actions.appendChild(button("next is-review", "もう一度書く · " + wrong.length + "字", "data-write-wrong", function () { go(wrong, true); }));
        }
        var fresh = pools(options.key).fresh.length;
        if (!options.single && fresh) {
          actions.appendChild(button("secondary-button", "次の" + Math.min(ROUND, fresh) + "字をなぞる", "data-write-more", function () { go(pickRound(options.key, "fresh"), false); }));
        }
        actions.appendChild(button("secondary-button", "漢字の一覧へもどる", "data-write-home", leave));
        body.appendChild(actions);
        view.replaceChildren(head(true), body);
        view.classList.add("round-summary");
        view.querySelector("h2").focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }

      show();
    }

    /* ---------- 漢字の画面に出すもの ---------- */

    /* 「書ける字」の一覧の上に出す、練習を始めるカード。host は漢字の画面、close は一覧にもどる処理。 */
    function startCard(host, key, close) {
      var pool = pools(key);
      var state = chosen[key] || (chosen[key] = { pick: pool.fresh.length ? "fresh" : "due", mode: null });
      var box = el("section", "write-card");
      box.setAttribute("data-write-card", "");
      box.appendChild(el("h3", null, "指で書く練習"));
      var pick = ui.choiceRow("書く字", "data-write-pick", [["fresh", "まだの字 " + pool.fresh.length], ["due", "復習 " + pool.due.length], ["japan", "日本とちがう字 " + pool.japan.length]], state.pick);
      var mode = ui.choiceRow("書き方", "data-write-mode", [["trace", "なぞる"], ["memory", "見ないで書く"]], state.mode || (state.pick === "due" ? "memory" : "trace"));
      box.appendChild(pick);
      box.appendChild(mode);
      var start = el("button", "next");
      start.type = "button";
      start.setAttribute("data-write-start", "");
      box.appendChild(start);

      function paint() {
        var size = pickRound(key, state.pick).length;
        start.disabled = !size;
        start.textContent = size ? size + "字書く" : "今日復習する字はありません";
      }
      pick.addEventListener("change", function () {
        state.pick = pick.value;
        state.mode = null;
        mode.value = state.pick === "due" ? "memory" : "trace";
        paint();
      });
      mode.addEventListener("change", function () { state.mode = mode.value; });
      start.addEventListener("click", function () {
        run(host, { list: pickRound(key, state.pick), memory: mode.value === "memory", key: key, close: close });
      });
      paint();
      return box;
    }

    function one(host, ch, close) {
      run(host, { list: [ch], memory: false, key: place(ch).key, close: close, single: true });
    }

    return { startCard: startCard, one: one, wordFor: wordFor };
  }

  window.HSK_WRITE = { create: create };
})();
