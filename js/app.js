/* Student page. Uses window.HSK and window.HSK_VOCAB for words, and
 * HSK_VIEWS (js/syllabus-views.js) for the 漢字 and 文法 sections.
 * Plays the recordings in audio/ through HSK.audioSrc. */
(function () {
  "use strict";

  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var FONT_SCALES = [0.9, 1, 1.1, 1.25, 1.4];
  var QUESTION_COUNTS = [10, 20, 30, "all"];
  var PROGRESS_KEY = "hsk3-study-progress-v1";
  var GACHA_KEY = "hsk3-study-gacha-v1";
  var ui = window.HSK_UI;
  var el = ui.el;
  var icon = ui.icon;
  var iconButton = ui.iconButton;
  var choiceRow = ui.choiceRow;
  var vocab = window.HSK.prepareVocab(window.HSK_VOCAB);
  var hasMaps = !!(window.HSK_WORD_MAP && window.HSK_WORD_MAPS);
  var gachaDeck = window.HSK_GACHA.createDeck(vocab);
  function levelName(n) { return n === 7 ? "7–9" : String(n); }
  var entriesById = new Map(vocab.map(function (entry) { return [entry.id, entry]; }));
  var knownChars = new Set();
  var writeChars = new Set();
  ["read", "write"].forEach(function (kind) {
    Object.keys(window.HSK_CHARS[kind]).forEach(function (key) {
      Array.from(window.HSK_CHARS[kind][key].chars).forEach(function (ch) {
        knownChars.add(ch);
        if (kind === "write") writeChars.add(ch);
      });
    });
  });
  var practiceLevels = new Map((window.HSK_GRAMMAR_PRACTICE || []).map(function (item) { return [item.id, item.level]; }));
  var savedWalletText;
  var walletChanged = false;
  var progress = loadProgress();
  var offerResume = !!progress.updatedAt;
  var batchSize = 20;
  var params = new URLSearchParams(window.location.search);
  var seedText = params.get("seed");
  var fixedSeed = seedText === null || seedText === "" ? null : Number(seedText);
  var level = Number(params.get("level") || progress.level || "1");
  if (!Number.isInteger(level) || level < 1 || level > 7) level = 1;
  var view = params.get("view") || (params.has("level") ? "list" : progress.view) || "list";
  if (!validView(view)) view = "list";
  var lastPracticeView = validMode(view) ? view : progress.lastPracticeView || "gloss";
  var preferences = loadPreferences();
  var settingsOpen = false;
  var importNotice = "";
  var searchQueries = {};
  var searchScopes = {};
  var listFilters = {};
  var filteredPages = {};
  var searchBookmarks = {};
  var batchContext = null;
  var randomWordOrders = {};
  var pinyinWordOrders = {};
  var pinyinCollator = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true });
  var searchIndex = new Map(vocab.map(function (entry) {
    return [entry.id, normalizeSearch(entry.hanzi + " " + entry.pinyin + " " + entry.gloss)];
  }));

  var round = [];
  var questionIndex = 0;
  var answered = false;
  var correctCount = 0;
  var sessionSeed = fixedSeed;
  var roundComplete = false;
  var mistakes = [];
  var answers = [];
  var practiceKind = "normal";
  var reviewIds = null;
  var activeSessionKey = "";

  var app = document.getElementById("app");
  var player = document.createElement("audio");
  player.setAttribute("data-player", "");
  player.preload = "none";
  player.playbackRate = preferences.speed;
  document.body.appendChild(player);
  var nowPlaying = "";
  var audioError = "";
  var playback = window.HSK_AUDIO.create({
    player: player,
    resolveSrc: function (entry) { return window.HSK.audioPlaybackSrc(entry); },
    onChange: function (state) {
      nowPlaying = state.entry ? state.entry.hanzi + (state.entry.audioText ? "（例：" + state.entry.audioText + "）" : "") : "";
      markButtons();
      refreshRecording();
      refreshQueue();
    },
    onError: function (message) { audioError = message; refreshRecording(); refreshQueue(); }
  });
  var views = window.HSK_VIEWS.create({
    el: el,
    vocab: vocab,
    progress: function () { return progress; },
    saveProgress: function () { saveProgress(); },
    stopAudio: function () { stopAudio(); },
    playEntry: function (entry) { playEntry(entry); },
    listenButton: listenButton,
    makeAudioTarget: makeAudioTarget,
    markButtons: function () { markButtons(); },
    audioNote: audioNote,
    rewardGrammar: function (id) { return rewardCoin("grammar:" + id); },
    gachaShortcut: gachaShortcut,
    ui: ui,
    searchSlot: function () { return app.querySelector(".topbar-search"); }
  });

  /* "音声の例：好吧" when the recording says more than the word itself,
   * "音声の読み：shéi" when a word has two readings and one was recorded. */
  function audioNote(entry) {
    var parts = [];
    if (entry.audioText) parts.push("音声の例：" + entry.audioText);
    if (entry.audioReading) parts.push("音声の読み：" + entry.audioReading);
    return parts.join(" · ");
  }

  function normalizeSearch(value) {
    return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\s]/g, "");
  }

  function loadPreferences(source) {
    var saved = source || {};
    if (!source) try { saved = JSON.parse(localStorage.getItem("hsk3-study-preferences-v1")) || {}; } catch (error) {}
    var pinyinChosen = typeof saved.showPinyin === "boolean" && saved.pinyinChosen !== false;
    var speed = typeof saved.speed === "number" ? saved.speed : 1;
    return {
      speed: SPEEDS.indexOf(speed) !== -1 ? speed : 1,
      fontScale: FONT_SCALES.indexOf(saved.fontScale) !== -1 ? saved.fontScale : 1,
      showPinyin: pinyinChosen ? saved.showPinyin === true : level <= 2,
      pinyinChosen: pinyinChosen,
      dailyGoal: saved.dailyGoal === 10 ? 10 : 20,
      repeat: saved.repeat === 2 ? 2 : 1,
      gap: [0, 1, 2, 3].indexOf(saved.gap) !== -1 ? saved.gap : 2,
      showJapanese: saved.showJapanese !== false,
      wordOrder: saved.wordOrder === "random" ? "random" : "pinyin",
      questionCount: QUESTION_COUNTS.indexOf(saved.questionCount) !== -1 ? saved.questionCount : 10
    };
  }

  function savePreferences() {
    try { localStorage.setItem("hsk3-study-preferences-v1", JSON.stringify(preferences)); } catch (error) {}
  }

  function validMode(mode) { return typeof mode === "string" && Object.prototype.hasOwnProperty.call(window.HSK.MODES, mode); }
  function validView(name) { return (hasMaps && name === "map") || ["list", "kanji", "grammar", "gacha"].indexOf(name) !== -1 || validMode(name); }

  function loadProgress(source) {
    var saved = source;
    if (!source) try { saved = JSON.parse(localStorage.getItem(PROGRESS_KEY)); } catch (error) {}
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) saved = {};
    function ids(value) {
      return Array.isArray(value) ? Array.from(new Set(value.filter(function (id) { return entriesById.has(id); }))) : [];
    }
    function object(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
    function chars(value) {
      return Array.isArray(value) ? Array.from(new Set(value.filter(function (ch) { return typeof ch === "string" && knownChars.has(ch); }))) : [];
    }
    /* 文法: the open tab, whether the explanations are shown, and for 文法練習 per
     * level the question order and the chosen text for each question.
     * Right or wrong is worked out from the current data every time. */
    function grammarPractice(value) {
      var data = object(value);
      var sessions = {};
      Object.keys(object(data.sessions)).forEach(function (key) {
        var session = object(data.sessions[key]);
        var order = Array.isArray(session.ids) ? Array.from(new Set(session.ids.filter(function (id) { return practiceLevels.get(id) === key; }))) : [];
        if (!order.length) return;
        var picks = {};
        Object.keys(object(session.picks)).forEach(function (id) {
          if (order.indexOf(id) !== -1 && typeof session.picks[id] === "string") picks[id] = session.picks[id];
        });
        sessions[key] = {
          seed: Number.isInteger(session.seed) && session.seed > 0 ? session.seed : 1,
          ids: order, picks: picks,
          index: Number.isInteger(session.index) ? Math.max(0, Math.min(order.length, session.index)) : 0
        };
      });
      return { tab: data.tab === "practice" ? "practice" : "list", notes: data.notes !== false, count: data.count === "all" ? "all" : 10, sessions: sessions };
    }
    /* 書く練習：字 -> 復習の記録（単語の復習と同じ形）。大綱の書写字だけを残します。 */
    function writingRecords(value) {
      var today = window.HSK_STUDY.todayKey();
      var records = {};
      Object.keys(object(value)).forEach(function (ch) {
        if (writeChars.has(ch) && Object.keys(object(value[ch])).length) records[ch] = window.HSK_STUDY.sanitizeReview(value[ch], today);
      });
      return records;
    }
    var state = {
      level: Number.isInteger(saved.level) && saved.level >= 1 && saved.level <= 7 ? saved.level : 1,
      view: validView(saved.view) ? saved.view : "list",
      kanji: { read: chars(object(saved.kanji).read), write: chars(object(saved.kanji).write), writing: writingRecords(object(saved.kanji).writing) },
      grammar: grammarPractice(saved.grammar),
      lastPracticeView: validMode(saved.lastPracticeView) ? saved.lastPracticeView : "gloss",
      wrongIds: ids(saved.wrongIds), learnedIds: ids(saved.learnedIds),
      reviews: {}, learnedDates: {}, tipSeen: saved.tipSeen === true,
      sessions: {}, activeKinds: {}, listPositions: {}, randomSeeds: {},
      updatedAt: Number.isFinite(saved.updatedAt) ? saved.updatedAt : 0
    };
    var today = window.HSK_STUDY.todayKey();
    var savedGacha = saved.gacha;
    var legacyGacha = null;
    if (!source) {
      try {
        savedWalletText = localStorage.getItem(GACHA_KEY);
        var separateWallet = JSON.parse(savedWalletText);
        if (separateWallet && typeof separateWallet === "object" && !Array.isArray(separateWallet)) savedGacha = separateWallet;
        else savedWalletText = null;
      } catch (error) { savedWalletText = null; }
      if (!savedGacha) try { legacyGacha = JSON.parse(localStorage.getItem("hanziGacha_v1")); } catch (error) {}
    }
    state.gacha = gachaDeck.load(savedGacha, legacyGacha, today);
    Object.keys(object(saved.reviews)).forEach(function (key) {
      if (entriesById.has(Number(key))) state.reviews[String(Number(key))] = window.HSK_STUDY.sanitizeReview(saved.reviews[key], today);
    });
    state.wrongIds.forEach(function (id) {
      if (!state.reviews[id]) state.reviews[id] = window.HSK_STUDY.reviewWrong(null, today);
    });
    state.wrongIds = Object.keys(state.reviews).map(Number).filter(function (id) { return !window.HSK_STUDY.isMastered(state.reviews[id]); });
    Object.keys(object(saved.learnedDates)).forEach(function (key) {
      if (entriesById.has(Number(key)) && window.HSK_STUDY.isCalendarDay(saved.learnedDates[key])) state.learnedDates[String(Number(key))] = saved.learnedDates[key];
    });
    Object.keys(object(saved.sessions)).forEach(function (key) {
      if (/^[1-7]:(gloss|hanzi|pinyin|listen):(normal|review|batch|card|map)$/.test(key)) state.sessions[key] = saved.sessions[key];
    });
    Object.keys(object(saved.activeKinds)).forEach(function (key) {
      if (/^[1-7]:(gloss|hanzi|pinyin|listen)$/.test(key) && ["review", "batch", "card", "map"].indexOf(saved.activeKinds[key]) !== -1) state.activeKinds[key] = saved.activeKinds[key];
    });
    for (var n = 1; n <= 7; n += 1) {
      var position = object(object(saved.listPositions)[n]);
      var entry = entriesById.get(position.entryId);
      state.listPositions[n] = {
        batch: Number.isInteger(position.batch) && position.batch >= 0 ? Math.min(position.batch, Math.ceil(window.HSK.wordsForLevel(vocab, n).length / 20) - 1) : 0,
        entryId: entry && entry.level === n ? entry.id : null
      };
      var seed = object(saved.randomSeeds)[n];
      if (Number.isInteger(seed) && seed > 0 && seed <= 0x7fffffff) state.randomSeeds[n] = seed;
    }
    return state;
  }

  // Give the wallet its own key so existing study tabs cannot overwrite it.
  function syncGacha() {
    if (walletChanged) return false;
    try {
      var latest = localStorage.getItem(GACHA_KEY);
      if (latest === savedWalletText) return false;
      var data = JSON.parse(latest);
      if (!data || typeof data !== "object" || Array.isArray(data)) return false;
      savedWalletText = latest;
      var state = progress.gacha;
      var shared = gachaDeck.load(data, null, window.HSK_STUDY.todayKey());
      if (JSON.stringify(state) === JSON.stringify(shared)) return false;
      // The mounted gacha view may be holding a reference to its level's pool.
      Object.keys(state.pools).forEach(function (key) { Object.assign(state.pools[key], shared.pools[key]); });
      shared.pools = state.pools;
      Object.assign(state, shared);
      return true;
    } catch (error) { return false; }
  }

  function saveProgress() {
    syncGacha();
    if (walletChanged || !savedWalletText) try {
      var walletText = JSON.stringify(progress.gacha);
      localStorage.setItem(GACHA_KEY, walletText);
      savedWalletText = walletText;
      walletChanged = false;
    } catch (error) {}
    progress.level = level;
    progress.view = view;
    progress.lastPracticeView = lastPracticeView;
    progress.updatedAt = Date.now();
    if (activeSessionKey && round.length) {
      progress.sessions[activeSessionKey] = {
        seed: sessionSeed, reviewIds: reviewIds, answers: answers.slice(),
        questionIndex: questionIndex, complete: roundComplete, batchContext: batchContext,
        size: round.length
      };
    }
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); } catch (error) {}
  }

  window.addEventListener("storage", function (event) {
    if (event.key !== GACHA_KEY || !syncGacha()) return;
    var panel = app.querySelector(".gacha-panel");
    if (panel) panel.dispatchEvent(new Event("gacha-wallet-change"));
  });

  function setNavigation() {
    // Keep explicit shared links useful while allowing reload to keep the current screen.
    var url = new URL(window.location.href);
    if (view === "map" || url.searchParams.has("level")) url.searchParams.set("level", String(level));
    if (url.searchParams.has("level") || url.searchParams.has("view")) url.searchParams.set("view", view);
    if (hasMaps && maps) {
      var wordId = view === "map" && maps.center(level);
      if (wordId) url.searchParams.set("word", String(wordId));
      else url.searchParams.delete("word");
    }
    try { window.history.replaceState(null, "", url); } catch (error) {}
  }

  function activateRound() {
    var base = level + ":" + view;
    practiceKind = ["review", "batch", "card", "map"].indexOf(progress.activeKinds[base]) !== -1 ? progress.activeKinds[base] : "normal";
    activeSessionKey = base + ":" + practiceKind;
    var saved = progress.sessions[activeSessionKey];
    try {
      if (!saved || !Number.isInteger(saved.seed) || !Array.isArray(saved.answers)) throw new Error("invalid session");
      sessionSeed = saved.seed;
      reviewIds = practiceKind !== "normal" ? saved.reviewIds : null;
      batchContext = practiceKind === "batch" && saved.batchContext && typeof saved.batchContext === "object" ? saved.batchContext : null;
      if (batchContext) {
        var nextEntry = entriesById.get(batchContext.nextId);
        batchContext = { firstId: batchContext.firstId, nextId: nextEntry && nextEntry.level === level ? nextEntry.id : null, filter: ["new", "learned"].indexOf(batchContext.filter) !== -1 ? batchContext.filter : "all" };
      }
      var targetLimit = practiceKind === "card" ? 1 : practiceKind === "batch" ? 20 : 10;
      if (practiceKind !== "normal" && (!Array.isArray(reviewIds) || !reviewIds.length || reviewIds.length > targetLimit || new Set(reviewIds).size !== reviewIds.length || !reviewIds.every(function (id) { var entry = entriesById.get(id); return entry && entry.level === level; }))) throw new Error("invalid review");
      if (practiceKind === "map" && (!hasMaps || (view === "listen" && !reviewIds.some(function (id) { return window.HSK.listenable(entriesById.get(id)); })))) throw new Error("invalid map practice");
      if (practiceKind === "card" && view === "listen" && !window.HSK.listenable(entriesById.get(reviewIds[0]))) throw new Error("card uses an example recording");
      round = window.HSK.buildRound(vocab, level, view, sessionSeed, reviewIds ? reviewIds.length : Number.isInteger(saved.size) && saved.size > 0 ? saved.size : 10, reviewIds);
      questionIndex = saved.questionIndex;
      if (!Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex >= round.length || (saved.answers.length !== questionIndex && saved.answers.length !== questionIndex + 1) || !saved.answers.every(function (answer) { return Number.isInteger(answer) && answer >= 0 && answer < 4; }) || (saved.complete && saved.answers.length !== round.length)) throw new Error("invalid answers");
      answers = saved.answers.slice();
      answered = answers.length > questionIndex;
      roundComplete = saved.complete === true;
      correctCount = 0;
      mistakes = [];
      answers.forEach(function (answer, index) {
        if (window.HSK.scoreChoice(round[index], answer)) correctCount += 1;
        else mistakes.push(round[index]);
      });
    } catch (error) {
      practiceKind = "normal";
      progress.activeKinds[base] = "normal";
      sessionSeed = fixedSeed;
      startRound();
    }
  }

  function rememberedPosition() { return progress.listPositions[level]; }

  function dismissResume() {
    offerResume = false;
    var card = app.querySelector(".resume-card");
    if (card) card.remove();
  }

  function rememberEntry(entry) {
    suppressScrollSave = true;
    dismissResume();
    clearTimeout(scrollTimer);
    scrollTimer = null;
    var position = rememberedPosition();
    position.entryId = entry.id;
    position.batch = Math.floor(orderedWords(false).findIndex(function (word) { return word.id === entry.id; }) / batchSize);
    saveProgress();
  }

  function wrongWords(onlyDue) {
    return progress.wrongIds.filter(function (id) {
      return entriesById.get(id).level === level && (onlyDue === false || window.HSK_STUDY.isDue(progress.reviews[id]));
    });
  }

  function beginReview(ids, kind) {
    var targets = Array.from(new Set(ids)).slice(0, 10);
    if (!targets.length) return;
    saveProgress();
    if (!validMode(view)) view = lastPracticeView;
    if (kind === "card" && view === "listen" && !window.HSK.listenable(entriesById.get(targets[0]))) view = "gloss";
    sessionSeed = fixedSeed;
    startRound(targets, kind || "review");
    settingsOpen = false;
    offerResume = false;
    render();
    focusContent();
  }

  function rewardCoin(key) {
    syncGacha();
    var earned = window.HSK_GACHA.reward(progress.gacha, key, window.HSK_STUDY.todayKey());
    if (earned) walletChanged = true;
    return earned;
  }

  function gachaShortcut(label) {
    var button = el("button", "secondary-button gacha-shortcut", label || "単語ガチャを開く");
    button.type = "button";
    button.addEventListener("click", function () { openSection("gacha"); });
    return button;
  }

  function renderGacha() {
    syncGacha();
    return window.HSK_GACHA.render({
      el: el,
      level: level,
      levelName: levelName(level),
      state: progress.gacha,
      deck: gachaDeck,
      draw: function () {
        syncGacha();
        var card = gachaDeck.draw(progress.gacha, level);
        if (card) {
          walletChanged = true;
          saveProgress();
        }
        return card;
      },
      listenButton: listenButton,
      audioNote: audioNote,
      normalizeSearch: normalizeSearch,
      review: function (id) { beginReview([id], "card"); },
      practice: function () {
        var key = level + ":" + lastPracticeView;
        if (progress.activeKinds[key] === "card") progress.activeKinds[key] = "normal";
        openSection("practice");
      }
    });
  }

  function beginBatch(entries, context) {
    if (!entries.length) return;
    saveProgress();
    view = lastPracticeView;
    var ids = entries.map(function (entry) { return entry.id; });
    var saved = progress.sessions[level + ":" + view + ":batch"];
    if (saved && !saved.complete && Array.isArray(saved.reviewIds) && saved.reviewIds.length === ids.length && saved.reviewIds.every(function (id, index) { return id === ids[index]; })) {
      progress.activeKinds[level + ":" + view] = "batch";
      activateRound();
      if (practiceKind !== "batch") { sessionSeed = fixedSeed; startRound(ids, "batch", context); }
      else batchContext = context;
    } else {
      sessionSeed = fixedSeed;
      startRound(ids, "batch", context);
    }
    offerResume = false;
    render();
    focusContent();
  }

  function renderResume() {
    var box = el("section", "resume-card");
    box.setAttribute("aria-label", "前回の続き");
    var entry = entriesById.get(rememberedPosition().entryId);
    box.appendChild(el("p", "resume-text", entry ? "前回は「" + entry.hanzi + "」まで" : "前回の続きから学べます"));
    var button = el("button", "resume-button", "続きから学ぶ");
    button.type = "button";
    button.setAttribute("data-resume", "");
    button.addEventListener("click", function () {
      offerResume = false;
      entry = entriesById.get(rememberedPosition().entryId);
      searchQueries[level] = "";
      listFilters[level] = "all";
      render();
      focusContent();
      var row = entry && app.querySelector('.word[data-entry-id="' + entry.id + '"]');
      if (row) {
        row.tabIndex = -1;
        row.focus({ preventScroll: true });
        window.scrollBy({ top: row.getBoundingClientRect().top - stickyBottom() - 10, behavior: "instant" });
      }
    });
    box.appendChild(button);
    return box;
  }

  function renderReviewControls() {
    var box = el("div", "review-controls");
    var ids = wrongWords();
    var scheduled = wrongWords(false);
    var passed = Object.keys(progress.reviews).filter(function (id) { return entriesById.get(Number(id)).level === level && window.HSK_STUDY.passedToday(progress.reviews[id]); }).length;
    box.hidden = !scheduled.length && !passed;
    var button = el("button", "secondary-button", "HSK " + levelName(level) + "級の復習 " + ids.length + "語");
    button.type = "button";
    button.hidden = !ids.length;
    button.setAttribute("data-review-start", "");
    button.addEventListener("click", function () { beginReview(wrongWords()); });
    box.appendChild(button);
    var future = scheduled.map(function (id) { return progress.reviews[id].due; }).filter(function (day) { return day > window.HSK_STUDY.todayKey(); }).sort();
    box.appendChild(el("p", "review-summary", "HSK " + levelName(level) + "級：今日通過 " + passed + "語" + (future.length ? "・次回 " + future[0].slice(5).replace("-", "/") : "")));
    return box;
  }

  function todayLearned() {
    var today = window.HSK_STUDY.todayKey();
    return progress.learnedIds.filter(function (id) { return progress.learnedDates[id] === today; }).length;
  }

  function renderDaily() {
    var box = el("div", "daily-card");
    var count = todayLearned();
    var due = Object.keys(progress.reviews).filter(function (id) { return window.HSK_STUDY.isDue(progress.reviews[id]); }).length;
    var head = el("div", "daily-head");
    head.appendChild(el("h3", null, "今日の新しい単語"));
    head.appendChild(el("strong", "daily-progress", count + " / " + preferences.dailyGoal));
    box.appendChild(head);
    var meter = el("progress");
    meter.max = preferences.dailyGoal;
    meter.value = Math.min(count, preferences.dailyGoal);
    meter.setAttribute("aria-label", "今日の目標の達成状況");
    box.appendChild(meter);
    var goal = choiceRow("目標", "data-daily-goal", [[10, "10語"], [20, "20語"]], preferences.dailyGoal);
    goal.addEventListener("change", function () { preferences.dailyGoal = Number(goal.value); savePreferences(); refreshDaily(); });
    box.appendChild(goal);
    box.appendChild(el("p", "daily-note", (count >= preferences.dailyGoal ? "今日の目標達成！" : "全部の級の合計です。") + "今日の復習は " + due + "語。"));
    if (due) {
      var review = el("button", "secondary-button", "今日の復習を始める");
      review.type = "button";
      review.setAttribute("data-review-daily", "");
      review.addEventListener("click", function () {
        saveProgress();
        var first = Object.keys(progress.reviews).map(Number).find(function (id) { return window.HSK_STUDY.isDue(progress.reviews[id]); });
        level = entriesById.get(first).level;
        if (!preferences.pinyinChosen) preferences.showPinyin = level <= 2;
        beginReview(wrongWords());
      });
      box.appendChild(review);
    }
    return box;
  }

  function renderDailyMini() {
    var box = el("section", "daily-mini");
    box.setAttribute("aria-label", "今日の目標");
    var count = todayLearned();
    var head = el("div", "daily-mini-head");
    head.appendChild(el("h3", null, "今日の新しい単語"));
    head.appendChild(el("strong", null, count + " / " + preferences.dailyGoal));
    box.appendChild(head);
    var bar = el("div", "meter");
    var fill = el("span");
    fill.style.width = Math.min(100, count / preferences.dailyGoal * 100) + "%";
    bar.appendChild(fill);
    box.appendChild(bar);
    var due = wrongWords().length;
    if (due) {
      var button = el("button", "daily-mini-review", "今日の復習 " + due + "語");
      button.type = "button";
      button.addEventListener("click", function () { beginReview(wrongWords()); });
      box.appendChild(button);
    }
    return box;
  }

  function refreshDaily() {
    var box = app.querySelector(".daily-card");
    if (box) box.replaceWith(renderDaily());
    var mini = app.querySelector(".daily-mini");
    if (mini) mini.replaceWith(renderDailyMini());
  }

  function applyPreferences() {
    app.classList.toggle("hide-pinyin", !preferences.showPinyin);
    app.classList.toggle("hide-japanese", !preferences.showJapanese);
    // 文字の大きさは rem で決めているので、ここを変えるとページ全体の文字が変わります。
    document.documentElement.style.fontSize = preferences.fontScale === 1 ? "" : (preferences.fontScale * 100) + "%";
  }

  function words() {
    return window.HSK.wordsForLevel(vocab, level);
  }

  function orderedWords(reshuffle) {
    if (!pinyinWordOrders[level]) {
      pinyinWordOrders[level] = words().sort(function (a, b) {
        return pinyinCollator.compare(a.pinyin, b.pinyin) || a.id - b.id;
      });
    }
    if (preferences.wordOrder === "pinyin") return pinyinWordOrders[level];
    if (reshuffle || !randomWordOrders[level]) {
      var previous = randomWordOrders[level] || pinyinWordOrders[level];
      var shuffled = pinyinWordOrders[level].slice();
      if (reshuffle || !progress.randomSeeds[level]) progress.randomSeeds[level] = Math.floor(Math.random() * 0x7fffffff) + 1;
      var random = window.HSK.seededRandom(progress.randomSeeds[level]);
      for (var i = shuffled.length - 1; i > 0; i -= 1) {
        var j = Math.floor(random() * (i + 1));
        var entry = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = entry;
      }
      if (reshuffle && shuffled.length > 1 && shuffled.every(function (entry, index) { return entry.id === previous[index].id; })) {
        progress.randomSeeds[level] = progress.randomSeeds[level] % 0x7fffffff + 1;
        delete randomWordOrders[level];
        return orderedWords(false);
      }
      randomWordOrders[level] = shuffled;
    }
    return randomWordOrders[level];
  }

  function ensureSeed() {
    if (sessionSeed === null || Number.isNaN(sessionSeed)) {
      sessionSeed = Math.floor(Math.random() * 0x7fffffff) + 1;
    }
    return sessionSeed;
  }

  function startRound(targets, kind, context) {
    reviewIds = targets || null;
    practiceKind = kind || (reviewIds ? "review" : "normal");
    batchContext = kind === "batch" ? context : null;
    activeSessionKey = level + ":" + view + ":" + practiceKind;
    progress.activeKinds[level + ":" + view] = practiceKind;
    round = window.HSK.buildRound(vocab, level, view, ensureSeed(), reviewIds ? reviewIds.length : preferences.questionCount, reviewIds);
    questionIndex = 0;
    answered = false;
    correctCount = 0;
    roundComplete = false;
    mistakes = [];
    answers = [];
  }

  function currentQuestion() {
    return round[questionIndex] || null;
  }

  function stopAudio() {
    audioError = "";
    if (playback) playback.stop();
    nowPlaying = "";
  }

  function markButtons() {
    var state = playback ? playback.state() : null;
    var id = state && state.entry ? String(state.entry.id) : "";
    Array.prototype.forEach.call(app.querySelectorAll("[data-audio]"), function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-audio-id") === id ? "true" : "false");
    });
    Array.prototype.forEach.call(app.querySelectorAll("[data-audio-row]"), function (row) {
      row.classList.toggle("is-playing", row.getAttribute("data-audio-id") === id);
    });
  }

  function refreshRecording() {
    var current = app.querySelector("[data-role='recording']");
    if (!current) return;
    var focused = current.contains(document.activeElement) ? document.activeElement.getAttribute("data-player-control") : null;
    var next = renderRecording();
    current.replaceWith(next);
    var target = focused && next.querySelector('[data-player-control="' + focused + '"]');
    if (target) target.focus({ preventScroll: true });
  }

  function playEntry(entry) {
    if (!entry || !entry.audio) return;
    audioError = "";
    playback.setSpeed(preferences.speed);
    playback.play(entry);
  }

  function startBatchAudio(entries) {
    audioError = "";
    playback.start(entries.filter(function (entry) { return !!entry.audio; }), { repeat: preferences.repeat, gap: preferences.gap, speed: preferences.speed });
  }

  function refreshQueue() {
    refreshRecording();
  }

  function listenButton(entry, asWord) {
    var hanzi = entry.hanzi;
    var button = el("button", asWord ? "listen word-head" : "listen");
    button.type = "button";
    button.setAttribute("data-audio", hanzi);
    button.setAttribute("data-audio-id", String(entry.id));
    button.setAttribute("aria-pressed", "false");
    if (!entry.audio) { button.disabled = true; button.title = "音声は準備中です"; }
    button.setAttribute("aria-label", hanzi + (entry.audioText ? " の例「" + entry.audioText + "」を聞く" : " を聞く"));
    if (asWord) {
      button.appendChild(el("span", "pinyin", entry.pinyin));
      var text = el("span", "hanzi", hanzi);
      text.lang = "zh-CN";
      button.appendChild(text);
    } else {
      button.appendChild(icon("speaker"));
      button.appendChild(el("span", "listen-label", "聞く"));
    }
    button.addEventListener("click", function () {
      playEntry(entry);
    });
    return button;
  }

  function makeAudioTarget(row, entry) {
    if (!entry.audio) return;
    row.classList.add("audio-target");
    row.setAttribute("data-audio-row", entry.hanzi);
    row.setAttribute("data-audio-id", String(entry.id));
    row.addEventListener("click", function (event) {
      // The existing native button handles keyboard access and its own clicks.
      if (event.target.closest("button, a, input, select, textarea, details")) return;
      var selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.containsNode(row, true)) return;
      playEntry(entry);
    });
  }

  function render() {
    stopAudio();
    var practicing = validMode(view);
    app.textContent = "";
    app.className = "app is-" + (practicing ? "practice" : view);
    if (!practicing) app.appendChild(renderTopbar());
    app.appendChild(renderSheet());
    var content = el("main", "study-content");
    var pages = { list: renderList, map: renderMap, gacha: renderGacha, kanji: views.renderKanji, grammar: views.renderGrammar };
    content.appendChild((pages[view] || renderPractice)(level));
    app.appendChild(content);
    app.appendChild(renderRecording());
    applyPreferences();
    setNavigation();
    saveProgress();
    ui.measure(app);
    if (settingsOpen) openSheet();
    window.HSK_PAGE = {
      level: level,
      view: view,
      question: currentQuestion,
      vocab: vocab
    };
    autoplayListening();
  }

  function stickyBottom() {
    return [".topbar", ".group-bar", ".practice-head"].reduce(function (edge, name) {
      var node = app.querySelector(name);
      return node && getComputedStyle(node).position === "sticky" ? Math.max(edge, node.getBoundingClientRect().bottom) : edge;
    }, 0);
  }

  function renderTopbar() {
    var actions = [];
    var finds = { list: "単語を探す", kanji: "何級の字か調べる", grammar: "文法項目を探す" };
    if (finds[view]) {
      var find = iconButton("icon-button search-toggle", "search", finds[view]);
      find.setAttribute("data-search-toggle", "");
      find.addEventListener("click", function () {
        var bar = app.querySelector(".topbar");
        var open = bar.classList.toggle("is-searching");
        ui.measure(app);
        var input = bar.querySelector(".search");
        if (open && input) input.focus();
      });
      actions.push(find);
    }
    actions.push(ui.settingsButton(openSheet));
    var nav = ui.sections([
      { label: "単語", icon: "list", active: view === "list" || view === "map", choose: function () { openSection("list"); }, hooks: { "data-section": "list", "data-view": "list" } },
      { label: "練習", icon: "practice", choose: function () { openSection("practice"); }, hooks: { "data-section": "practice" } },
      { label: "漢字", letter: "漢", active: view === "kanji", choose: function () { openSection("kanji"); }, hooks: { "data-section": "kanji" } },
      { label: "文法", icon: "grammar", active: view === "grammar", choose: function () { openSection("grammar"); }, hooks: { "data-section": "grammar" } },
      { label: "様巻", icon: "exam", href: "exam/index.html?paper=" + (level >= 7 ? "S79" : "S" + level) + "#home", hooks: { "data-section": "exam", "data-exam-link": "" } },
      { label: "ガチャ", icon: "coin", active: view === "gacha", choose: function () { openSection("gacha"); }, hooks: { "data-section": "gacha" } }
    ]);
    return ui.topbar({
      root: app,
      title: "HSK 3.0",
      levelLabel: "HSK 3.0・" + levelName(level) + "級",
      levels: [1, 2, 3, 4, 5, 6, 7].map(function (n) {
        return { key: n, label: levelName(n) + "級", count: window.HSK.wordsForLevel(vocab, n).length.toLocaleString("ja-JP") + "語", active: n === level, choose: function () { chooseLevel(n); } };
      }),
      sections: nav,
      actions: actions
    });
  }

  function openSection(name) {
    dismissResume();
    saveProgress();
    if (validMode(view)) lastPracticeView = view;
    view = name === "practice" ? lastPracticeView : name;
    if (validMode(view)) activateRound();
    render();
    focusContent();
  }

  function chooseLevel(next) {
    dismissResume();
    saveProgress();
    level = next;
    if (!preferences.pinyinChosen) preferences.showPinyin = level <= 2;
    render();
    focusContent();
  }

  function walletChip() {
    var button = el("button", "wallet-chip");
    button.type = "button";
    button.setAttribute("data-section", "gacha");
    button.setAttribute("aria-label", "コイン " + progress.gacha.coins + "枚。単語ガチャを開く");
    button.appendChild(icon("coin"));
    button.appendChild(el("span", null, String(progress.gacha.coins)));
    button.addEventListener("click", function () { openSection("gacha"); });
    return button;
  }

  function paintTrack(track) {
    track.setAttribute("aria-valuenow", String(answers.length));
    track.textContent = "";
    var single = round.length > 30;
    track.classList.toggle("is-bar", single);
    if (single) {
      var fill = el("span", "is-right");
      fill.style.width = answers.length / round.length * 100 + "%";
      track.appendChild(fill);
      return;
    }
    round.forEach(function (item, index) {
      track.appendChild(el("span", index < answers.length ? (window.HSK.scoreChoice(item, answers[index]) ? "is-right" : "is-wrong") : null));
    });
  }

  function renderRecording() {
    var state = playback.state();
    var box = el("section", nowPlaying ? "recording is-playing" : audioError ? "recording is-error" : "recording");
    box.setAttribute("data-role", "recording");
    box.setAttribute("aria-label", "音声");
    box.appendChild(icon("speaker"));
    var name = view === "listen" && !roundComplete && !answered && round.length ? "問題の音声" : nowPlaying;
    var status = el("p", null, audioError || (nowPlaying ? (state.paused ? "一時停止：" : state.playing ? "再生中：" : "発音してみましょう：") + name : ""));
    status.setAttribute("role", "status");
    if (nowPlaying && state.batch) status.appendChild(el("span", "queue-status", (state.index + 1) + " / " + state.total));
    box.appendChild(status);
    function control(name, iconName, label, action) {
      var button = iconButton("player-button", iconName, label);
      button.setAttribute("data-player-control", name);
      button.setAttribute("data-audio-" + name, "");
      button.addEventListener("click", action);
      box.appendChild(button);
      return button;
    }
    if (nowPlaying && state.batch) {
      control("prev", "previous", "前の単語", function () { playback.previous(); }).disabled = state.index === 0;
      control("pause", state.paused ? "play" : "pause", state.paused ? "続ける" : "一時停止", function () { if (playback.state().paused) playback.resume(); else playback.pause(); });
      control("next", "next", "次の単語", function () { playback.next(); });
    }
    var button = el("button", "player-stop", audioError && !nowPlaying ? "閉じる" : "停止");
    button.type = "button";
    button.setAttribute("data-player-control", "stop");
    button.setAttribute("data-stop-audio", "");
    button.addEventListener("click", function () {
      stopAudio();
      markButtons();
      refreshRecording();
    });
    box.appendChild(button);
    return box;
  }

  function renderSettings() {
    var box = el("section", "settings-group");
    box.appendChild(el("h3", null, "表示と音声"));
    var speed = choiceRow("速さ", "data-speed", SPEEDS.map(function (value) { return [value, value.toFixed(2).replace(/0$/, "")]; }), preferences.speed);
    speed.addEventListener("change", function () {
      preferences.speed = Number(speed.value);
      playback.setSpeed(preferences.speed);
      savePreferences();
    });
    box.appendChild(speed);
    [["showPinyin", "ピンイン"], ["showJapanese", "日本語"]].forEach(function (setting) {
      var row = choiceRow(setting[1], "data-setting-row", [["on", "見せる"], ["off", "かくす"]], preferences[setting[0]] ? "on" : "off");
      row.setAttribute("data-setting", setting[0]);
      row.addEventListener("change", function () {
        preferences[setting[0]] = row.value === "on";
        if (setting[0] === "showPinyin") preferences.pinyinChosen = true;
        savePreferences();
        applyPreferences();
      });
      box.appendChild(row);
    });
    box.appendChild(el("p", "settings-note", "練習の問題文と選択肢は、いつも表示されます。"));
    var font = choiceRow("文字の大きさ", "data-font-scale", FONT_SCALES.map(function (value) { return [value, Math.round(value * 100) + "%"]; }), preferences.fontScale);
    font.addEventListener("change", function () {
      preferences.fontScale = Number(font.value);
      savePreferences();
      applyPreferences();
      ui.measure(app);
    });
    box.appendChild(font);
    var count = choiceRow("練習の問題数", "data-round-size", QUESTION_COUNTS.map(function (value) { return [value, value === "all" ? "全部" : value + "問"]; }), preferences.questionCount);
    count.addEventListener("change", function () {
      preferences.questionCount = count.value === "all" ? "all" : Number(count.value);
      savePreferences();
      var actions = app.querySelector(".practice-actions");
      if (actions) actions.replaceWith(renderPracticeActions());
    });
    box.appendChild(count);
    box.appendChild(el("p", "settings-note", "問題数は、次に始める練習から変わります。"));
    return box;
  }

  // 使い方動画（guide/）への入口。はじめての案内と、設定のいちばん上に置きます。
  function guideLink(className, text, note) {
    var link = el("a", className);
    link.href = "guide/index.html";
    link.setAttribute("data-guide-link", "");
    link.appendChild(ui.icon("play"));
    link.appendChild(el("strong", null, text));
    if (note) link.appendChild(el("span", null, note));
    return link;
  }

  function renderSheet() {
    var sheet = ui.sheet(function () { settingsOpen = false; });
    sheet.body.appendChild(guideLink("guide-row", "使い方動画", "はじめての方へ（約4分）"));
    sheet.body.appendChild(renderDaily());
    sheet.body.appendChild(renderReviewControls());
    sheet.body.appendChild(renderSettings());
    sheet.body.appendChild(el("section", "settings-group sheet-list-tools"));
    sheet.body.appendChild(renderBackup());
    return sheet;
  }

  function openSheet() {
    settingsOpen = true;
    ui.openSheet(app.querySelector(".sheet"));
  }

  function renderViews() {
    var bar = el("div", "views");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "練習の種類");
    var items = [
      ["gloss", "意味"],
      ["hanzi", "中国語"],
      ["pinyin", "ピンイン"],
      ["listen", "音声"]
    ];
    items.forEach(function (item) {
      if (item[0] === "listen" && practiceKind === "map" && !reviewIds.some(function (id) { return window.HSK.listenable(entriesById.get(id)); })) return;
      if (item[0] === "listen" && practiceKind === "card" && !window.HSK.listenable(entriesById.get(reviewIds[0]))) return;
      var button = el("button", null, item[1]);
      button.appendChild(el("span", "views-rest", item[0] === "listen" ? "で選ぶ" : "を選ぶ"));
      button.type = "button";
      button.setAttribute("data-view", item[0]);
      button.setAttribute("aria-pressed", view === item[0] ? "true" : "false");
      button.addEventListener("click", function () {
        if (view === item[0]) return;
        dismissResume();
        saveProgress();
        var targetKind = practiceKind;
        var targets = reviewIds ? reviewIds.slice() : null;
        var context = batchContext;
        view = item[0];
        lastPracticeView = view;
        progress.activeKinds[level + ":" + view] = targetKind;
        if (targetKind !== "normal" && targets) {
          var saved = progress.sessions[level + ":" + view + ":" + targetKind];
          var matches = saved && Array.isArray(saved.reviewIds) && saved.reviewIds.length === targets.length && saved.reviewIds.every(function (id, index) { return id === targets[index]; });
          if (matches) activateRound();
          if (!matches || practiceKind !== targetKind) { sessionSeed = fixedSeed; startRound(targets, targetKind, context); }
        } else activateRound();
        render();
        focusContent();
      });
      bar.appendChild(button);
    });
    return bar;
  }

  function renderExample(entry) {
    var example = window.HSK_EXAMPLES && window.HSK_EXAMPLES[entry.id];
    if (!example) return null;
    var box = el("details", "word-example");
    box.appendChild(el("summary", null, "例文"));
    var zh = el("p", "example-zh", example.zh);
    zh.lang = "zh-CN";
    box.appendChild(zh);
    box.appendChild(el("p", "example-pinyin", example.pinyin));
    box.appendChild(el("p", "example-ja", example.ja));
    return box;
  }

  /* English meaning, 品詞 in Japanese with the level of each use, syllabus page. */
  function renderWordDetails(entry) {
    var box = el("details", "word-example word-details");
    box.appendChild(el("summary", null, hasMaps ? "英語・品詞・マップ" : "英語・品詞"));
    box.appendChild(el("p", null, "英語：" + entry.english));
    var groups = window.HSK_SYLLABUS.posGroups(entry);
    if (groups.length) {
      var multiple = groups.length > 1;
      box.appendChild(el("p", null, "品詞：" + groups.map(function (group) {
        return group.pos.map(window.HSK_SYLLABUS.posJapanese).join("・") + (multiple && group.level ? "（" + window.HSK_SYLLABUS.levelText(group.level) + "級）" : "");
      }).join(" ／ ")));
      if (multiple) box.appendChild(el("p", "word-details-note", "（ ）の用法は大綱で上の級に入っています。"));
    } else box.appendChild(el("p", null, "品詞：大綱では品詞の表示なし（フレーズ・成語など）"));
    if (hasMaps) {
      var expand = el("button", "wm-from", "この単語からマップを開く");
      expand.type = "button";
      expand.addEventListener("click", function () {
        maps.fromWord(entry);
        level = entry.level;
        if (!preferences.pinyinChosen) preferences.showPinyin = level <= 2;
        openSection("map");
      });
      box.appendChild(expand);
    }
    if (entry.page) box.appendChild(el("p", "word-details-note", "出典：新版HSK考試大綱「詞彙大綱」p." + entry.page + "・No." + entry.id));
    return box;
  }

  function renderBackup() {
    var box = el("details", "backup-controls");
    box.appendChild(el("summary", null, "学習記録のバックアップ"));
    box.appendChild(el("p", null, "このブラウザの記録を保存し、別の端末でも読み込めます。"));
    var actions = el("div", "backup-actions");
    var exportButton = el("button", "secondary-button", "記録を書き出す");
    exportButton.type = "button";
    exportButton.setAttribute("data-export-progress", "");
    exportButton.addEventListener("click", function () {
      saveProgress();
      var data = { format: "hsk3-study-backup", version: 1, exportedAt: new Date().toISOString(), progress: progress, preferences: preferences };
      var url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      var link = el("a");
      link.href = url;
      link.download = "hsk3-study-" + window.HSK_STUDY.todayKey() + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      status.textContent = "学習記録を書き出しました。";
    });
    actions.appendChild(exportButton);
    var label = el("label");
    label.appendChild(el("span", null, "記録ファイルを選ぶ"));
    var input = el("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.setAttribute("data-import-progress", "");
    label.appendChild(input);
    actions.appendChild(label);
    box.appendChild(actions);
    var status = el("p", "backup-status", importNotice || "");
    status.setAttribute("role", "status");
    status.setAttribute("data-import-status", "");
    box.appendChild(status);
    var preview = el("div", "import-preview");
    preview.setAttribute("data-import-preview", "");
    preview.hidden = true;
    box.appendChild(preview);
    var pending = null;
    var request = 0;
    input.addEventListener("change", async function () {
      var token = ++request;
      pending = null;
      preview.hidden = true;
      status.textContent = "";
      var file = input.files[0];
      if (!file) return;
      try {
        if (file.size > 4 * 1024 * 1024) throw new Error("size");
        var data = JSON.parse(await file.text());
        if (token !== request) return;
        if (!data || data.format !== "hsk3-study-backup" || data.version !== 1 || !data.progress || !Array.isArray(data.progress.learnedIds) || !Array.isArray(data.progress.wrongIds) || !data.preferences || typeof data.preferences !== "object" || Array.isArray(data.preferences)) throw new Error("format");
        pending = { progress: loadProgress(data.progress), preferences: loadPreferences(data.preferences), hasWallet: !!data.progress.gacha };
        preview.textContent = "";
        preview.appendChild(el("p", null, "学習済み " + pending.progress.learnedIds.length + " 語・復習記録 " + Object.keys(pending.progress.reviews).length + " 語。このブラウザの記録を置き換えます。"));
        if (pending.hasWallet) preview.appendChild(el("p", null, "単語ガチャ · " + pending.progress.gacha.coins + " コイン・カード " + Object.keys(pending.progress.gacha.owned).length + " 種類"));
        var confirm = el("button", "secondary-button", "この記録を読み込む");
        confirm.type = "button";
        confirm.setAttribute("data-confirm-import", "");
        confirm.addEventListener("click", function () {
          if (!pending) return;
          clearTimeout(scrollTimer);
          scrollTimer = null;
          stopAudio();
          syncGacha();
          if (!pending.hasWallet) pending.progress.gacha = progress.gacha;
          progress = pending.progress;
          walletChanged = pending.hasWallet;
          preferences = pending.preferences;
          level = progress.level;
          view = progress.view;
          lastPracticeView = progress.lastPracticeView;
          if (!preferences.pinyinChosen) preferences.showPinyin = level <= 2;
          searchQueries = {};
          searchBookmarks = {};
          listFilters = {};
          filteredPages = {};
          randomWordOrders = {};
          activeSessionKey = "";
          round = [];
          offerResume = true;
          importNotice = "学習記録を読み込みました。";
          if (validMode(view)) activateRound();
          savePreferences();
          saveProgress();
          render();
          var restored = app.querySelector(".backup-controls");
          if (restored) restored.open = true;
        });
        var cancel = el("button", "secondary-button", "キャンセル");
        cancel.type = "button";
        cancel.setAttribute("data-cancel-import", "");
        cancel.addEventListener("click", function () { pending = null; preview.hidden = true; input.value = ""; status.textContent = "読み込みをキャンセルしました。"; });
        preview.appendChild(confirm);
        preview.appendChild(cancel);
        preview.hidden = false;
      } catch (error) {
        if (token === request) status.textContent = "このファイルは読み込めません。HSKのバックアップファイルを選んでください。";
      }
    });
    return box;
  }

  function toggleLearned(entry) {
    var index = progress.learnedIds.indexOf(entry.id);
    if (index === -1) {
      progress.learnedIds.push(entry.id);
      if (!progress.learnedDates[entry.id]) progress.learnedDates[entry.id] = window.HSK_STUDY.todayKey();
    } else progress.learnedIds.splice(index, 1);
    saveProgress();
  }

  var maps = hasMaps && window.HSK_WORD_MAP.create({
    entries: entriesById, vocab: vocab, data: window.HSK_WORD_MAPS, ui: ui,
    isLearned: function (id) { return progress.learnedIds.indexOf(id) !== -1; },
    toggleLearned: function (entry) { toggleLearned(entry); refreshDaily(); },
    play: playEntry, stop: stopAudio, audioNote: audioNote,
    normalize: normalizeSearch, searchIndex: searchIndex, onCenter: setNavigation,
    practice: function (ids, mode) {
      if (!ids.length) return;
      saveProgress();
      view = mode;
      sessionSeed = fixedSeed;
      startRound(ids, "map");
      offerResume = false;
      render();
      focusContent();
    }
  });

  if (maps && view === "map") {
    var sharedWord = entriesById.get(Number(params.get("word")));
    if (sharedWord && sharedWord.level === level) maps.fromWord(sharedWord);
  }

  function wordViews() {
    var row = el("div", "wm-switch");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "単語の学び方");
    [["list", "単語一覧"], ["map", "単語マップ"]].forEach(function (item) {
      var button = el("button", null, item[1]);
      button.type = "button";
      button.setAttribute("data-word-view", item[0]);
      button.setAttribute("aria-pressed", String(view === item[0]));
      button.addEventListener("click", function () {
        if (view !== item[0]) openSection(item[0]);
      });
      row.appendChild(button);
    });
    return row;
  }

  function renderMap() {
    return maps.render(level, wordViews());
  }

  function renderList() {
    var panel = el("section", "panel list");
    var listWords = orderedWords(false);
    var position = rememberedPosition();
    var filter = listFilters[level] || "all";
    if (position.entryId) position.batch = Math.floor(listWords.findIndex(function (entry) { return entry.id === position.entryId; }) / batchSize);
    var visible = [];
    var source = [];
    var pageNumber = position.batch;

    // いま見ている20語。スマートフォンでは上の帯の続きとして固定します。
    var group = el("div", "group-bar");
    var previous = iconButton("group-step", "left", "前の20語");
    previous.setAttribute("data-batch-prev", "");
    group.appendChild(previous);
    var info = el("div", "group-info");
    var heading = el("h2");
    heading.appendChild(el("span", "sr-only", "HSK " + levelName(level) + "級 "));
    var batchStatus = el("span", "batch-status");
    heading.appendChild(batchStatus);
    var total = el("span", "group-total");
    total.appendChild(document.createTextNode(" / "));
    var shown = el("span", null, String(listWords.length));
    shown.setAttribute("data-current-level", String(level));
    total.appendChild(shown);
    total.appendChild(document.createTextNode("語"));
    heading.appendChild(total);
    info.appendChild(heading);
    var learnedCount = el("p", "learned-count");
    learnedCount.setAttribute("role", "status");
    info.appendChild(learnedCount);
    group.appendChild(info);
    var nextBatch = iconButton("group-step", "right", "次の20語");
    nextBatch.setAttribute("data-batch-next", "");
    group.appendChild(nextBatch);
    var queue = el("button", "play-all");
    queue.type = "button";
    queue.setAttribute("data-play-batch", "");
    queue.appendChild(icon("play"));
    queue.appendChild(el("span", null, "まとめて聞く"));
    queue.addEventListener("click", function () { startBatchAudio(visible.slice()); });
    group.appendChild(queue);
    panel.appendChild(group);

    var searchWrap = el("div", "search-wrap");
    searchWrap.appendChild(icon("search"));
    var search = el("input", "search");
    search.type = "search";
    search.value = searchQueries[level] || "";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.placeholder = "中国語・ピンイン・意味";
    search.setAttribute("aria-label", "単語を探す");
    searchWrap.appendChild(search);
    var clear = iconButton("search-clear", "close", "検索をクリア");
    clear.hidden = !search.value;
    searchWrap.appendChild(clear);
    app.querySelector(".topbar-search").appendChild(searchWrap);
    if (search.value) app.querySelector(".topbar").classList.add("is-searching");

    var tools = app.querySelector(".sheet-list-tools");
    tools.appendChild(el("h3", null, "単語一覧"));
    var orderSelect = choiceRow("ならび順", "data-word-order", [["pinyin", "ピンイン順"], ["random", "ランダム"]], preferences.wordOrder);
    tools.appendChild(orderSelect);
    var shuffle = el("button", "secondary-button shuffle-words", "もう一度ならべかえる");
    shuffle.type = "button";
    shuffle.setAttribute("data-shuffle", "");
    shuffle.setAttribute("aria-label", "単語の順番をもう一度シャッフル");
    shuffle.hidden = preferences.wordOrder !== "random";
    tools.appendChild(shuffle);
    var learnedFilter = choiceRow("見る単語", "data-learned-filter", [["all", "すべて"], ["new", "未学習"], ["learned", "覚えた"]], filter);
    tools.appendChild(learnedFilter);
    var scope = choiceRow("検索の範囲", "data-search-scope", [["current", "この級"], ["all", "すべての級"]], searchScopes[level] || "current");
    tools.appendChild(scope);
    var repeat = choiceRow("くり返し", "data-audio-repeat", [[1, "1回"], [2, "2回"]], preferences.repeat);
    repeat.addEventListener("change", function () { preferences.repeat = Number(repeat.value); savePreferences(); stopAudio(); });
    tools.appendChild(repeat);
    var gap = choiceRow("間をあける", "data-audio-gap", [[0, "0秒"], [1, "1秒"], [2, "2秒"], [3, "3秒"]], preferences.gap);
    gap.addEventListener("change", function () { preferences.gap = Number(gap.value); savePreferences(); stopAudio(); });
    tools.appendChild(gap);
    tools.appendChild(el("p", "settings-note", "くり返しと間は「まとめて聞く」で使います。"));

    var main = el("div", "list-main");
    if (hasMaps) main.appendChild(wordViews());
    var status = el("p", "search-status");
    status.setAttribute("role", "status");
    main.appendChild(status);
    if (offerResume) main.appendChild(renderResume());
    var tip = el("div", "first-use-note");
    tip.hidden = progress.tipSeen || offerResume;
    var tipText = el("p", null, "単語をタップすると音声が流れます。覚えたら ○ を押しましょう。");
    tipText.appendChild(guideLink("first-use-movie", "使い方動画（約4分）"));
    tip.appendChild(tipText);
    var dismiss = el("button", "secondary-button", "わかった");
    dismiss.type = "button";
    dismiss.addEventListener("click", function () { progress.tipSeen = true; tip.hidden = true; saveProgress(); });
    tip.appendChild(dismiss);
    main.appendChild(tip);
    var list = el("ul", "words");
    main.appendChild(list);
    var empty = el("div", "empty-state");
    var emptyTitle = el("strong");
    var emptyText = el("p");
    empty.appendChild(emptyTitle);
    empty.appendChild(emptyText);
    var reset = el("button", "reset-search", "検索をクリア");
    reset.type = "button";
    empty.appendChild(reset);
    var searchAll = el("button", "secondary-button", "すべての級から探す");
    searchAll.type = "button";
    searchAll.setAttribute("data-search-all", "");
    empty.appendChild(searchAll);
    var resetFilter = el("button", "secondary-button", "すべての単語を表示");
    resetFilter.type = "button";
    resetFilter.addEventListener("click", function () { filter = "all"; learnedFilter.value = filter; listFilters[level] = filter; draw(search.value); });
    empty.appendChild(resetFilter);
    main.appendChild(empty);
    panel.appendChild(main);

    var batchActions = el("div", "batch-actions");
    var practice = el("button", "next");
    practice.type = "button";
    practice.setAttribute("data-practice-batch", "");
    practice.addEventListener("click", function () {
      var next = source[(pageNumber + 1) * batchSize];
      beginBatch(visible, { nextId: next ? next.id : null, firstId: visible[0].id, filter: filter });
    });
    batchActions.appendChild(practice);
    var further = el("button", "secondary-button next-group", "次の20語へ");
    further.type = "button";
    further.addEventListener("click", function () { changeBatch(1); });
    batchActions.appendChild(further);
    panel.appendChild(batchActions);
    panel.appendChild(renderDailyMini());

    function updateLearned() {
      var number = visible.filter(function (entry) { return progress.learnedIds.indexOf(entry.id) !== -1; }).length;
      learnedCount.textContent = visible.length && number === visible.length ? "全部覚えました！" : "覚えた " + number + " / " + visible.length;
    }

    function draw(query) {
      var needle = normalizeSearch(query.trim());
      var pool = needle && scope.value === "all" ? vocab : listWords;
      source = pool.filter(function (entry) {
        if (needle) return searchIndex.get(entry.id).indexOf(needle) !== -1;
        var learned = progress.learnedIds.indexOf(entry.id) !== -1;
        return filter === "all" || (filter === "learned" ? learned : !learned);
      });
      pageNumber = filter === "all" ? position.batch : filteredPages[level + ":" + filter] || 0;
      pageNumber = Math.min(pageNumber, Math.max(0, Math.ceil(source.length / batchSize) - 1));
      if (!needle && filter !== "all") filteredPages[level + ":" + filter] = pageNumber;
      visible = needle ? source : source.slice(pageNumber * batchSize, (pageNumber + 1) * batchSize);
      var paged = !needle && source.length > 0;
      previous.hidden = nextBatch.hidden = !paged;
      previous.disabled = pageNumber === 0;
      nextBatch.disabled = (pageNumber + 1) * batchSize >= source.length;
      further.hidden = nextBatch.disabled;
      batchStatus.textContent = needle ? "検索結果 " + source.length + "語"
        : (filter === "new" ? "未学習 " : filter === "learned" ? "覚えた " : "") + (source.length ? (pageNumber * batchSize + 1) + "〜" + Math.min((pageNumber + 1) * batchSize, source.length) : "0");
      shown.textContent = String(needle ? listWords.length : source.length);
      total.hidden = !!needle;
      batchActions.hidden = !paged;
      practice.textContent = "この" + visible.length + "語を練習";
      queue.hidden = !paged;
      queue.disabled = !visible.some(function (entry) { return !!entry.audio; });
      updateLearned();
      var fragment = document.createDocumentFragment();
      visible.forEach(function (entry) {
        var item = el("li", "word");
        item.setAttribute("data-entry-id", String(entry.id));
        item.setAttribute("data-hanzi", entry.hanzi);
        item.setAttribute("data-level", String(entry.level));
        item.appendChild(listenButton(entry, true));
        var text = el("div", "word-text");
        var meaning = el("p", "word-meaning");
        meaning.appendChild(el("span", "gloss", entry.gloss));
        if (entry.pos) {
          var pos = el("span", "pos", entry.pos);
          pos.setAttribute("data-pos", entry.pos);
          pos.lang = "zh-CN";
          meaning.appendChild(pos);
        }
        if (needle && scope.value === "all") {
          var badge = el("span", "word-level", levelName(entry.level) + "級");
          badge.setAttribute("data-search-level", String(entry.level));
          meaning.appendChild(badge);
        }
        text.appendChild(meaning);
        var note = audioNote(entry);
        if (note) text.appendChild(el("span", "audio-note", note));
        var example = renderExample(entry);
        if (example) text.appendChild(example);
        text.appendChild(renderWordDetails(entry));
        if (needle) {
          var from = el("button", "study-from", "ここから学ぶ");
          from.type = "button";
          from.setAttribute("data-study-from", "");
          from.addEventListener("click", function () {
            saveProgress();
            level = entry.level;
            if (!preferences.pinyinChosen) preferences.showPinyin = level <= 2;
            searchQueries[level] = "";
            listFilters[level] = "all";
            rememberEntry(entry);
            render();
            focusContent();
          });
          text.appendChild(from);
        }
        item.appendChild(text);
        var learned = el("button", "word-complete");
        learned.type = "button";
        learned.setAttribute("data-mark-learned", "");
        learned.appendChild(icon("check"));
        function labelLearned() {
          var complete = progress.learnedIds.indexOf(entry.id) !== -1;
          learned.setAttribute("aria-pressed", complete ? "true" : "false");
          learned.setAttribute("aria-label", entry.hanzi + (complete ? " を未学習に戻す" : " を覚えたにする"));
          learned.title = complete ? "覚えた" : "覚えたにする";
        }
        labelLearned();
        learned.addEventListener("click", function () {
          toggleLearned(entry);
          labelLearned();
          updateLearned();
          refreshDaily();
          if (!needle && filter !== "all") {
            var oldIndex = visible.indexOf(entry);
            draw(search.value);
            var next = list.querySelectorAll("[data-mark-learned]")[Math.min(oldIndex, list.children.length - 1)];
            if (next) next.focus({ preventScroll: true });
          }
        });
        item.appendChild(learned);
        makeAudioTarget(item, entry);
        item.addEventListener("click", function (event) {
          if (!needle && filter === "all" && !event.target.closest("details")) rememberEntry(entry);
        });
        fragment.appendChild(item);
      });
      list.replaceChildren(fragment);
      empty.hidden = source.length > 0;
      emptyTitle.textContent = needle ? "見つかりませんでした" : filter === "new" ? "未学習の単語はありません" : "覚えた単語はまだありません";
      emptyText.textContent = needle ? "声調なしのピンインや、別のことばでも探せます。" : "○ を押すと、覚えた単語として記録できます。";
      reset.hidden = !needle;
      searchAll.hidden = !needle || scope.value === "all";
      resetFilter.hidden = !!needle;
      status.hidden = !needle;
      status.textContent = needle ? source.length + " 語が見つかりました / " + (scope.value === "all" ? "全級" : "HSK " + levelName(level) + "級") : "";
      markButtons();
    }

    search.addEventListener("input", function () {
      dismissResume();
      stopAudio();
      if ((searchQueries[level] || "").trim() && !search.value.trim()) { clearSearch(); return; }
      if (!searchQueries[level] && search.value.trim()) searchBookmarks[level] = { y: window.scrollY, entryId: position.entryId };
      clear.hidden = !search.value;
      searchQueries[level] = search.value;
      draw(search.value);
    });
    learnedFilter.addEventListener("change", function () { stopAudio(); filter = learnedFilter.value; listFilters[level] = filter; draw(search.value); });
    scope.addEventListener("change", function () { searchScopes[level] = scope.value; draw(search.value); });
    searchAll.addEventListener("click", function () { scope.value = "all"; searchScopes[level] = "all"; draw(search.value); search.focus(); });
    orderSelect.addEventListener("change", function () {
      dismissResume();
      stopAudio();
      preferences.wordOrder = orderSelect.value;
      savePreferences();
      shuffle.hidden = preferences.wordOrder !== "random";
      listWords = orderedWords(false);
      position.batch = 0;
      position.entryId = listWords[0].id;
      filteredPages = {};
      draw(search.value);
      saveProgress();
    });
    shuffle.addEventListener("click", function () {
      dismissResume();
      stopAudio();
      listWords = orderedWords(true);
      position.batch = 0;
      position.entryId = listWords[0].id;
      filteredPages = {};
      draw(search.value);
      saveProgress();
    });
    function clearSearch() {
      stopAudio();
      search.value = "";
      searchQueries[level] = "";
      clear.hidden = true;
      draw("");
      search.focus({ preventScroll: true });
      var bookmark = searchBookmarks[level];
      if (bookmark) {
        suppressScrollSave = true;
        clearTimeout(scrollTimer);
        scrollTimer = null;
        position.entryId = bookmark.entryId;
        saveProgress();
        window.scrollTo({ top: bookmark.y, behavior: "instant" });
        delete searchBookmarks[level];
      }
    }
    function changeBatch(delta) {
      dismissResume();
      pageNumber = Math.max(0, Math.min(Math.ceil(source.length / batchSize) - 1, pageNumber + delta));
      if (filter === "all") {
        position.batch = pageNumber;
        position.entryId = source[pageNumber * batchSize].id;
      } else filteredPages[level + ":" + filter] = pageNumber;
      stopAudio();
      draw(search.value);
      saveProgress();
      focusContent();
    }
    previous.addEventListener("click", function () { changeBatch(-1); });
    nextBatch.addEventListener("click", function () { changeBatch(1); });
    clear.addEventListener("click", clearSearch);
    reset.addEventListener("click", clearSearch);
    draw(search.value);
    return panel;
  }

  function practiceHead(text) {
    var head = el("header", "practice-head");
    var row = el("div", "practice-head-row");
    var backText = practiceKind === "map" ? "単語マップに戻る" : "単語にもどる";
    var back = iconButton("icon-button back-button", "left", backText);
    back.setAttribute("data-section", "list");
    back.appendChild(el("span", "back-label", backText));
    back.addEventListener("click", function () {
      dismissResume();
      saveProgress();
      lastPracticeView = view;
      view = hasMaps && practiceKind === "map" ? "map" : "list";
      render();
      focusContent();
    });
    row.appendChild(back);
    var titles = el("div", "practice-titles");
    titles.appendChild(el("h2", null, text));
    row.appendChild(titles);
    row.appendChild(walletChip());
    row.appendChild(ui.settingsButton(openSheet));
    head.appendChild(row);
    return head;
  }

  function renderPractice() {
    if (!round.length || round[0].level !== level || round[0].mode !== view) {
      activateRound();
    }
    if (roundComplete) return renderSummary();
    var question = currentQuestion();
    var panel = el("section", "panel practice");
    panel.setAttribute("data-mode", view);
    var head = practiceHead("HSK " + levelName(level) + "級の練習");
    var titles = head.querySelector(".practice-titles");
    titles.appendChild(el("p", "practice-kind", practiceKind === "map" ? "単語マップ・" + round.length + "語" : practiceKind === "review" ? "復習" : practiceKind === "card" ? "カードの復習" : practiceKind === "batch" ? "このグループの" + round.length + "語" : "ランダム" + round.length + "問"));
    var numbers = el("div", "practice-numbers");
    numbers.appendChild(el("p", "progress-label", (questionIndex + 1) + " / " + round.length + " 問"));
    numbers.appendChild(el("p", "score", "正解 " + correctCount));
    titles.after(numbers);
    var track = el("div", "progress-track");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", "回答済みの問題数");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", String(round.length));
    paintTrack(track);
    head.appendChild(track);
    panel.appendChild(head);
    var body = el("div", "practice-body");
    body.appendChild(renderViews());
    var columns = el("div", "practice-columns");
    var promptRow = el("div", "prompt-row");
    promptRow.appendChild(el("p", "practice-instruction", view === "gloss" ? "このことばの意味を選びましょう" : view === "hanzi" ? "意味に合う中国語を選びましょう" : view === "listen" ? "聞こえたことばを選びましょう" : "正しいピンインを選びましょう"));
    var questionEntry = entriesById.get(question.entryId);
    if (view === "gloss") promptRow.appendChild(el("span", "supplement-pinyin", questionEntry.pinyin));
    if (view === "listen") {
      // 答えるまでは音だけ。答えたあとに単語を見せます。
      var replay = listenButton(questionEntry);
      replay.classList.add("listen-big");
      replay.setAttribute("data-audio", "question");
      replay.setAttribute("aria-label", "音声を聞く（もう一度）");
      promptRow.appendChild(replay);
      promptRow.appendChild(el("p", "listen-hint", "何度でも聞けます。"));
      var reveal = el("div", "listen-reveal");
      reveal.setAttribute("data-listen-reveal", "");
      reveal.hidden = true;
      promptRow.appendChild(reveal);
    } else {
      var prompt = el("div", question.prompt.length > 4 ? "prompt is-long" : "prompt", question.prompt);
      if (view !== "hanzi") prompt.lang = "zh-CN";
      promptRow.appendChild(prompt);
    }
    if (view === "pinyin") promptRow.appendChild(el("span", "supplement-japanese", questionEntry.gloss));
    if (view === "gloss" || view === "pinyin") {
      promptRow.appendChild(listenButton(questionEntry));
      if (audioNote(questionEntry)) promptRow.appendChild(el("span", "audio-note", audioNote(questionEntry)));
    }
    if (view !== "hanzi") makeAudioTarget(promptRow, questionEntry);
    columns.appendChild(promptRow);

    var side = el("div", "answer-side");
    var choices = el("div", "choices");
    question.choices.forEach(function (choice, index) {
      var button = el("button", "choice", choice.text);
      button.type = "button";
      button.setAttribute("data-choice-index", String(index));
      if (view === "hanzi" || view === "listen") button.lang = "zh-CN";
      button.addEventListener("click", function () {
        onChoose(index);
      });
      choices.appendChild(button);
    });
    side.appendChild(choices);

    var feedback = el("p", "feedback", "");
    feedback.setAttribute("data-feedback", "");
    feedback.setAttribute("aria-live", "polite");
    feedback.textContent = "正解すると 1 コインもらえます";
    side.appendChild(feedback);

    var bar = el("div", "practice-bar");
    var next = el("button", "next", questionIndex + 1 < round.length ? "次の問題" : "結果を見る");
    next.type = "button";
    next.disabled = true;
    next.setAttribute("data-next", "");
    next.addEventListener("click", onNext);
    bar.appendChild(next);
    side.appendChild(bar);
    columns.appendChild(side);
    body.appendChild(columns);
    body.appendChild(renderPracticeActions());
    panel.appendChild(body);
    if (answered) paintAnswer(panel, answers[questionIndex]);
    return panel;
  }

  /* "10問" … or "全部（291問）": every word of the level this mode can ask. */
  function roundLabel(value) {
    var count = value === undefined ? preferences.questionCount : value;
    if (count !== "all") return count + "問";
    var words = window.HSK.wordsForLevel(vocab, level);
    return "全部（" + (view === "listen" ? words.filter(window.HSK.listenable) : words).length + "問）";
  }

  function renderCountField(onChange) {
    var label = el("label", "count-field");
    label.appendChild(el("span", null, "問題数"));
    var select = el("select");
    select.setAttribute("data-question-count", "");
    QUESTION_COUNTS.forEach(function (value) {
      var option = el("option", null, roundLabel(value));
      option.value = String(value);
      select.appendChild(option);
    });
    select.value = String(preferences.questionCount);
    select.addEventListener("change", function () {
      preferences.questionCount = select.value === "all" ? "all" : Number(select.value);
      savePreferences();
      onChange();
    });
    label.appendChild(select);
    return label;
  }

  function renderPracticeActions() {
    var actions = el("div", "practice-actions");
    var restart = el("button", "secondary-button");
    restart.type = "button";
    restart.setAttribute("data-practice-restart", "");
    var confirm = el("div", "restart-confirm");
    confirm.hidden = true;
    var confirmText = el("p");
    confirm.appendChild(confirmText);
    function label() {
      restart.textContent = "新しく" + roundLabel() + "を始める";
      confirmText.textContent = "この練習を終了して、新しく" + roundLabel() + "を始めますか？";
    }
    label();
    actions.appendChild(renderCountField(label));
    var yes = el("button", "secondary-button", "新しく始める");
    yes.type = "button";
    yes.setAttribute("data-confirm-restart", "");
    yes.addEventListener("click", function () {
      sessionSeed = fixedSeed;
      startRound();
      render();
      focusContent();
    });
    var no = el("button", "secondary-button", "練習を続ける");
    no.type = "button";
    no.setAttribute("data-cancel-restart", "");
    no.addEventListener("click", function () { confirm.hidden = true; restart.hidden = false; restart.focus(); });
    confirm.appendChild(yes);
    confirm.appendChild(no);
    restart.addEventListener("click", function () { confirm.hidden = false; restart.hidden = true; no.focus(); });
    actions.appendChild(restart);
    actions.appendChild(confirm);
    if (practiceKind !== "normal" && progress.sessions[level + ":" + view + ":normal"]) {
      var back = el("button", "secondary-button", "通常の練習に戻る");
      back.type = "button";
      back.setAttribute("data-return-practice", "");
      back.addEventListener("click", function () {
        saveProgress();
        progress.activeKinds[level + ":" + view] = "normal";
        activateRound();
        render();
        focusContent();
      });
      actions.appendChild(back);
    }
    return actions;
  }

  function practiceTitle(mode) {
    if (mode === "gloss") return "意味を選ぶ";
    if (mode === "hanzi") return "中国語を選ぶ";
    if (mode === "listen") return "音声で選ぶ";
    return "ピンインを選ぶ";
  }

  function focusContent() {
    suppressScrollSave = true;
    clearTimeout(scrollTimer);
    scrollTimer = null;
    var heading = app.querySelector(".panel h2");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderSummary() {
    var panel = el("section", "panel round-summary");
    var head = practiceHead("おつかれさまでした！");
    head.querySelector(".practice-titles").appendChild(el("p", "practice-kind", "HSK " + levelName(level) + "級・" + practiceTitle(view)));
    panel.appendChild(head);
    var body = el("div", "practice-body");
    body.appendChild(renderViews());
    var result = el("div", "summary-card");
    var score = el("div", "summary-score");
    score.setAttribute("aria-label", round.length + " 問中 " + correctCount + " 問正解");
    score.appendChild(el("strong", null, String(correctCount)));
    score.appendChild(el("span", null, "/ " + round.length + " 問正解"));
    result.appendChild(score);
    result.appendChild(el("p", "summary-message", mistakes.length ? "間違えたことばを、もう一度見て・聞いて覚えましょう。" : "全問正解です。この調子で、次のことばへ。"));
    if (practiceKind === "review") result.appendChild(el("p", "summary-message", "今日通過した単語は、日をあけてもう一度復習します。"));
    body.appendChild(result);
    var actions = el("div", "summary-actions");
    if (practiceKind === "batch" && batchContext && entriesById.has(batchContext.nextId)) {
      var continueBatch = el("button", "next", "次のグループを学ぶ");
      continueBatch.type = "button";
      continueBatch.setAttribute("data-batch-continue", "");
      continueBatch.addEventListener("click", function () {
        var nextId = batchContext.nextId;
        view = "list";
        searchQueries[level] = "";
        var nextFilter = batchContext.filter || "all";
        listFilters[level] = nextFilter;
        if (nextFilter === "all") rememberedPosition().entryId = nextId;
        else {
          var filtered = orderedWords(false).filter(function (entry) { var learned = progress.learnedIds.indexOf(entry.id) !== -1; return nextFilter === "learned" ? learned : !learned; });
          var offset = filtered.findIndex(function (entry) { return entry.id === nextId; });
          filteredPages[level + ":" + nextFilter] = Math.max(0, Math.floor(offset / batchSize));
        }
        render();
        focusContent();
      });
      actions.appendChild(continueBatch);
    }
    if (mistakes.length) {
      var retry = el("button", "next is-review", "間違えた" + mistakes.length + "語をもう一度");
      retry.type = "button";
      retry.setAttribute("data-review-mistakes", "");
      retry.addEventListener("click", function () { beginReview(mistakes.map(function (question) { return question.entryId; })); });
      actions.appendChild(retry);
    }
    var restart = el("button", actions.children.length ? "secondary-button" : "next", (practiceKind === "normal" ? "もう一度、" : "この級からランダム") + roundLabel());
    restart.type = "button";
    restart.setAttribute("data-restart", "");
    restart.addEventListener("click", function () {
      if (fixedSeed === null) sessionSeed = null;
      startRound();
      render();
      focusContent();
    });
    actions.appendChild(restart);
    var back = el("button", "secondary-button", practiceKind === "map" ? "単語マップに戻る" : "単語に戻る");
    back.type = "button";
    back.setAttribute("data-return-list", "");
    back.addEventListener("click", function () {
      lastPracticeView = view;
      view = hasMaps && practiceKind === "map" ? "map" : "list";
      render();
      focusContent();
    });
    actions.appendChild(back);
    actions.appendChild(gachaShortcut(practiceKind === "card" ? "単語ガチャに戻る" : "ためたコインで単語ガチャ"));
    body.appendChild(actions);
    if (mistakes.length) {
      body.appendChild(el("h3", "review-heading", "振り返ることば " + mistakes.length + "語"));
      var review = el("ul", "review-words");
      mistakes.forEach(function (question) {
        var entry = entriesById.get(question.entryId);
        var row = el("li", "review-word");
        var text = el("div");
        var hanzi = el("strong", null, entry.hanzi);
        hanzi.lang = "zh-CN";
        text.appendChild(hanzi);
        text.appendChild(el("span", null, entry.pinyin));
        text.appendChild(el("p", null, entry.gloss));
        if (audioNote(entry)) text.appendChild(el("p", "audio-note", audioNote(entry)));
        row.appendChild(text);
        row.appendChild(listenButton(entry));
        makeAudioTarget(row, entry);
        review.appendChild(row);
      });
      body.appendChild(review);
    }
    if (practiceKind !== "normal") body.appendChild(renderPracticeActions());
    panel.appendChild(body);
    return panel;
  }

  function onChoose(index) {
    if (answered) return;
    dismissResume();
    answered = true;
    var question = currentQuestion();
    var ok = window.HSK.scoreChoice(question, index);
    var coinEarned = false;
    answers[questionIndex] = index;
    if (ok) {
      correctCount += 1;
      coinEarned = rewardCoin(view + ":" + question.entryId);
      if (practiceKind === "review" || ((practiceKind === "card" || practiceKind === "map") && progress.reviews[question.entryId])) {
        progress.reviews[question.entryId] = window.HSK_STUDY.reviewCorrect(progress.reviews[question.entryId]);
        if (window.HSK_STUDY.isMastered(progress.reviews[question.entryId])) progress.wrongIds = progress.wrongIds.filter(function (id) { return id !== question.entryId; });
      }
    } else {
      mistakes.push(question);
      progress.reviews[question.entryId] = window.HSK_STUDY.reviewWrong(progress.reviews[question.entryId]);
      if (progress.wrongIds.indexOf(question.entryId) === -1) progress.wrongIds.push(question.entryId);
    }
    saveProgress();
    paintAnswer(app.querySelector(".practice"), index, coinEarned);
    app.querySelector("[data-next]").focus({ preventScroll: true });
    var review = app.querySelector(".review-controls");
    if (review) review.replaceWith(renderReviewControls());
    refreshDaily();
  }

  function paintAnswer(panel, index, coinEarned) {
    var question = currentQuestion();
    var ok = window.HSK.scoreChoice(question, index);
    var feedback = panel.querySelector("[data-feedback]");
    feedback.textContent = ok ? "正解！" + (coinEarned ? " 1 コイン獲得" : "") : "不正解";
    feedback.setAttribute("data-result", ok ? "right" : "wrong");
    if (view === "hanzi") feedback.insertAdjacentElement("afterend", listenButton(entriesById.get(question.entryId)));
    if (!ok) {
      var correct = question.choices.find(function (choice) { return choice.keyed; });
      feedback.insertAdjacentElement("afterend", el("p", "answer-explanation", "正しい答え：" + correct.text));
      var example = renderExample(entriesById.get(question.entryId));
      if (example) feedback.insertAdjacentElement("afterend", example);
    }
    Array.prototype.forEach.call(panel.querySelectorAll(".choice"), function (button) {
      var choiceIndex = Number(button.getAttribute("data-choice-index"));
      button.disabled = true;
      if (question.choices[choiceIndex].keyed) button.classList.add("is-right");
      if (choiceIndex === index && !ok) button.classList.add("is-wrong");
    });
    panel.querySelector(".score").textContent = "正解 " + correctCount;
    var track = panel.querySelector(".progress-track");
    paintTrack(track);
    var chip = panel.querySelector(".wallet-chip");
    if (chip) chip.replaceWith(walletChip());
    var reveal = panel.querySelector("[data-listen-reveal]");
    if (reveal) {
      var heard = entriesById.get(question.entryId);
      reveal.textContent = "";
      var word = el("span", "listen-word", heard.hanzi);
      word.lang = "zh-CN";
      reveal.appendChild(word);
      reveal.appendChild(el("span", "supplement-pinyin", heard.pinyin));
      reveal.appendChild(el("span", "supplement-japanese", heard.gloss));
      if (audioNote(heard)) reveal.appendChild(el("span", "audio-note", audioNote(heard)));
      reveal.hidden = false;
      panel.querySelector(".listen-hint").hidden = true;
    }
    panel.querySelector("[data-next]").disabled = false;
  }

  /* The listening question plays by itself only right after a tap or click
   * (browsers block sound on page load); otherwise the student presses ▶. */
  function autoplayListening() {
    if (view !== "listen" || roundComplete || answered || !round.length) return;
    var activation = navigator.userActivation;
    if (!activation || !activation.isActive) return;
    playEntry(entriesById.get(currentQuestion().entryId));
  }

  function onNext() {
    if (!answered) return;
    if (questionIndex + 1 < round.length) {
      questionIndex += 1;
      answered = false;
      render();
      focusContent();
      return;
    }
    roundComplete = true;
    render();
    focusContent();
  }

  var scrollTimer;
  var suppressScrollSave = true;
  function rememberVisibleWord() {
    scrollTimer = null;
    if (suppressScrollSave) return;
    if (view !== "list" || (searchQueries[level] || "").trim() || (listFilters[level] && listFilters[level] !== "all")) return;
    var boundary = Math.max(0, stickyBottom());
    var rows = app.querySelectorAll(".word");
    for (var i = 0; i < rows.length; i += 1) {
      var rect = rows[i].getBoundingClientRect();
      if (rect.bottom > boundary + 12 && rect.top < window.innerHeight) {
        rememberedPosition().entryId = Number(rows[i].getAttribute("data-entry-id"));
        saveProgress();
        break;
      }
    }
  }
  function userScrolls() { suppressScrollSave = false; }
  window.addEventListener("wheel", userScrolls, { passive: true });
  window.addEventListener("touchmove", userScrolls, { passive: true });
  window.addEventListener("pointerdown", function (event) { if (event.clientX >= document.documentElement.clientWidth) userScrolls(); }, { passive: true });
  window.addEventListener("keydown", function (event) {
    if (["PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp", " "].indexOf(event.key) !== -1 && !event.target.closest("input, select, textarea, button, summary")) userScrolls();
  });
  window.addEventListener("scroll", function () {
    if (suppressScrollSave) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(rememberVisibleWord, 150);
  }, { passive: true });
  function flushProgress() {
    if (scrollTimer) {
      clearTimeout(scrollTimer);
      rememberVisibleWord();
    }
    saveProgress();
  }
  window.addEventListener("pagehide", flushProgress);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) flushProgress();
    else { refreshDaily(); var review = app.querySelector(".review-controls"); if (review) review.replaceWith(renderReviewControls()); }
  });
  window.addEventListener("resize", function () { ui.measure(app); });
  if (validMode(view)) activateRound();
  render();
})();
