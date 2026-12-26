/* Кондуит — весь подсчёт идёт в браузере читателя: страница читает файлы из
   data/ и считает рейтинг на месте. Сервера и базы данных нет.

   Темы двухуровневые: раздел (Алгебра, Геометрия, Комбинаторика, Теория чисел)
   и необязательный подраздел. Единица фильтрации — «лист»: раздел без
   подразбиения или пара раздел+подраздел. Задаче разбитого раздела подраздел
   ставят всегда; если он всё же пуст или незнаком, лист заводится по факту
   данных — иначе такая задача молча выпала бы из рейтинга. */

(function () {
  "use strict";

  var DATA = null;    // {config, types, students, series}
  var UNITS = [];     // плоский список единиц зачёта: решившие, вес, лист темы
  var CAT = {};       // id раздела -> раздел
  var LEAVES = [];    // [{key, catId, catName, subId, subName, slot, label}]
  var LEAF = {};      // key -> лист
  var NAME = {};      // id -> имя; в этой карте есть и выбывшие из списка
  var GONE = {};      // id -> true у выбывших: их строки в кондуите приглушены

  var state = {
    view: "rating",
    leaves: new Set(),
    series: new Set(),
    kinds: new Set(["problem", "exercise", "grave"]),
    openSeries: 1,
    openStudent: null,
    openArchive: null     // какой раздел архива раскрыт; пока один — зачёт
  };

  var GRAVES = "graves";   // такая же «серия» в списке кондуитов, только без даты

  /* Упражнение — не тема, а вид задания: узнаётся по нулевому номеру (0, 0а).
     То же правило в редакторе — одно на оба места, иначе задача считалась бы
     упражнением на сайте и задачей в редакторе. */
  function numPrefix(id) {
    var m = String(id).match(/^(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function isExercise(p) { return numPrefix(p.id) === 0; }

  /* Кому корона и подпись. Оба — про одного человека, и заданы они здесь, а не
     в настройках: настройка, у которой одно верное значение и то навсегда, —
     не настройка, а лишний рычаг, который однажды дёрнут по ошибке.

     Ключ — id ученика, а не имя: переименование в редакторе id не меняет,
     поэтому и корона с подписью его переживают. */
  var HONOURED = "aksenova-elizaveta";
  var HONOUR = "Totus tuus";

  function signature(id) {
    return id === HONOURED ? HONOUR : null;
  }

  /* Корона — только у неё. Первого в рейтинге и так видно местом, и второго
     знака ему не нужно; корона же говорит не «сейчас впереди», а совсем другое,
     и двух разных смыслов на одном значке быть не должно. */
  function isHonoured(id) { return id === HONOURED; }

  /* Вес задачи = n − число решивших, где n — сколько человек стояло за задачей:
     задача, которую давали десятерым, и задача на весь кружок стоят по-разному —
     и правильно. Единица снизу — на пустой список: n = 0 обнулило бы всё.

     Чем считать n, у каждой серии решается отдельно: обычно это её список, но
     бывает и иначе — задачу разбирали при половине зала, серию раздали всему
     кружку, цену назначили руками. Способ выбирается в редакторе и лежит в файле
     серии; не выбран — берётся общий, из настроек. */
  var N_MODES = ["roster", "present", "all"];

  function baseOf(list) { return Math.max((list || []).length, 1); }

  /* Настройка приводится к одному виду. Всё непонятное читается как «не задано»:
     считать по случайному числу, попавшему в поле, хуже, чем по общему правилу. */
  function scoringOf(x) {
    if (!x) return null;
    if (x.mode === "fixed") {
      var n = x.n;
      return typeof n === "number" && isFinite(n) && n >= 1
        ? { mode: "fixed", n: Math.round(n) } : null;
    }
    return N_MODES.indexOf(x.mode) !== -1 ? { mode: x.mode } : null;
  }

  // общий способ; по умолчанию — список серии, как было до всякой настройки
  function defaultScoring() {
    return scoringOf(DATA.config.scoring) || { mode: "roster" };
  }

  function scoringFor(s) { return scoringOf(s && s.scoring) || defaultScoring(); }

  /* n серии по выбранному способу. Отметок посещения может не быть вовсе — у
     серий, записанных до того, как их стали ставить; тогда «по пришедшим»
     читается как её список: пришли все, кто в нём есть. */
  function baseFor(s) {
    var sc = scoringFor(s);
    if (sc.mode === "fixed") return sc.n;
    if (sc.mode === "all") return baseOf(DATA.students);
    if (sc.mode === "present" && attended(s)) return baseOf(s.present);
    return baseOf(rosterOf(s));
  }

  /* Гроб к занятию не привязан: ни списка, ни пришедших у него нет, и оба этих
     способа читаются для гробов как «вся группа». Назначенное число — считается:
     оно про цену задач вообще, а не про состав какого-то занятия. */
  function gravesBase() {
    var sc = defaultScoring();
    return sc.mode === "fixed" ? sc.n : baseOf(DATA.students);
  }

  /* Ниже одного очка вес не опускается. Задача, которую взяли все, всё-таки
     была решена: обнулять её значило бы, что плюс за неё не стоит ничего — а он
     стоит, просто самую малость. Правило то же в редакторе. */
  function weightOf(solvers, base) { return Math.max(base - solvers, 1); }

  /* Цену задачи можно задать вручную — тогда формула к ней не применяется.
     Ставится она в редакторе: формула знает только число решивших, а задача
     бывает дорога и не поэтому. */
  function priceOf(p, solvers, base) {
    var w = p && p.weight;
    return typeof w === "number" && isFinite(w) && w >= 0
      ? Math.round(w) : weightOf(solvers, ownBase(p) || base);
  }

  /* Штраф — задача, сданная нечестно (поле `penalty` серии, той же формы, что
     `solved`). Плюса за неё нет, и в решившие человек не идёт: цена задачи
     для честно сдавших считается без него. Сверх того у него отнимается
     цена этой задачи — та самая, что досталась честно сдавшим; у гроба —
     цена гроба, без надбавок: надбавка личная, за чужое решение.
     В кондуите на месте плюса по-прежнему стоит «−1»: это знак штрафа,
     а не число очков. Сколько отнято на самом деле, видно в карточке
     и в гробарии. Первый случай — Жучков, 16-3 и 18-3 (владелец,
     2026-11-15); цена задачи, а не одно очко, — по слову владельца
     от 2026-12-06. */
  var FINE_MARK = "−1";

  function fineOf(u) { return u.weight; }

  function finedIn(s, id, pid) {
    var list = s.penalty && s.penalty[id];
    return Array.isArray(list) && list.indexOf(pid) !== -1;
  }

  /* Своё n у задачи (поле `base`) — когда за ней стояло не столько человек,
     сколько за остальными задачами серии. Так в сериях 11 и 12: задачи 1–6
     сборники решали на сборах, в турах, а седьмую — нет, и за неё n = 23
     вместо общих 30 (владелец, 2026-10-18). Формула та же, меняется только n;
     своя цена, если задана, важнее. */
  function ownBase(p) {
    var n = p && p.base;
    return typeof n === "number" && isFinite(n) && n >= 1 ? Math.round(n) : null;
  }

  /* Номер серии — то, что видно снаружи. В файле рядом лежит служебный слот n:
     он же имя файла и ключ внутри редактора, и меняться он не должен, чтобы
     перенумерованная серия не потеряла свой файл. */
  function seriesNo(s) {
    return s.series === undefined || s.series === null ? s.n : s.series;
  }

  // единицы зачёта помнят слот серии — наружу показывается её номер
  function seriesNoBySlot(sn) {
    var s = DATA.series.filter(function (x) { return x.n === sn; })[0];
    return s ? seriesNo(s) : sn;
  }

  /* Список серии — те, кто по ней занимался. Он задаётся, когда серию заводят, и
     за общим списком дальше не следует: уехавшие на турнир занятие не пропустили
     — его у них просто не было. Имена берутся из общего списка, в нём же
     остаются выбывшие, иначе старый кондуит потерял бы фамилии.

     У серии без своего списка он равен нынешнему общему — так читаются файлы,
     записанные до того, как списки появились. */
  function rosterOf(s) {
    if (Array.isArray(s.roster)) return s.roster;
    return DATA.students.map(function (x) { return x.id; });
  }

  function rosterRows(s) {
    return rosterOf(s).map(function (id) {
      return { id: id, name: NAME[id] || id, gone: !!GONE[id] };
    });
  }

  /* Серия, по которой занятие ещё не прошло: листок и темы у неё уже есть, а
     кондуит пуст и ничего не говорит. Такую серию не считаем нигде — иначе она
     отняла бы у всех проценты, ничего не дав взамен. */
  function held(s) { return s.held !== false; }

  // дата выдачи: у серий, заведённых до того, как дат стало две, её нет
  function givenDate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s.given)) ? s.given : null;
  }

  /* Серия без сборников: они были на сборах, и занятия у них не было. Из списка
     серии их убирает редактор, когда ставит отметку; здесь отметка нужна
     рейтингу — отобрать серии, где сборники были, — и подписи серии. */
  function squadAway(s) { return s.squadAway === true; }

  /* Серия без пропусков — та, где был каждый из её списка. Список у серии свой,
     поэтому уехавшие на турнир её не портят: их в этом списке нет. */
  function noMisses(s) {
    if (!attended(s) || !held(s)) return false;
    return rosterOf(s).every(function (id) { return s.present.indexOf(id) !== -1; });
  }

  /* В кондуите ученики стоят по алфавиту, а не по результату серии: кондуит —
     ведомость, в ней ищут человека, а не место. Полное имя сравнивается
     целиком, поэтому однофамильцы идут по именам. */
  function byName(rows) {
    return rows.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name, "ru");
    });
  }

  function hasTasks(s) { return (s.problems || []).length > 0; }

  /* Посещаемость. Считаются только прошедшие занятия и только те, кто был в
     списке серии: занятие, которого у человека не было, он не пропускал. */
  function attended(s) { return Array.isArray(s.present); }

  function wasThere(s, id) {
    return attended(s) && s.present.indexOf(id) !== -1;
  }

  function attendance(id) {
    var was = 0, of = 0;
    DATA.series.forEach(function (s) {
      if (!attended(s) || !held(s)) return;
      if (rosterOf(s).indexOf(id) === -1) return;
      of += 1;
      if (wasThere(s, id)) was += 1;
    });
    return { was: was, of: of };
  }

  /* Строка «скачать pdf». Называется листок везде одинаково — «Листок»: чей он,
     видно по месту, где он лежит. А вот у скачанного файла имя должно говорить
     само за себя, поэтому оно приходит отдельно. */
  function pdfRow(file, download, size) {
    var row = el("a", "lik-row");
    row.href = "data/pdf/" + encodeURIComponent(file);
    row.setAttribute("download", download + ".pdf");
    var main = el("span", "lik-main");
    main.appendChild(el("span", "lik-title", "Листок"));
    main.appendChild(el("span", "lik-meta",
      "PDF" + (fileSize(size) ? " · " + fileSize(size) : "")));
    row.appendChild(main);
    row.appendChild(el("span", "lik-get", "↓"));
    return row;
  }

  // в рейтинге только прошедшие занятия: в остальных считать нечего
  function realSeries() {
    return DATA.series.filter(function (s) { return hasTasks(s) && held(s); });
  }

  var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  var MONTHS_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн",
    "июл", "авг", "сен", "окт", "ноя", "дек"];

  // ── мелкие помощники ────────────────────────────────────

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function num(n) { return Number(n).toLocaleString("ru-RU"); }

  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function prettyDate(iso, short) {
    var p = String(iso).split("-");
    if (p.length !== 3) return iso;
    var m = (short ? MONTHS_SHORT : MONTHS)[Number(p[1]) - 1];
    return Number(p[2]) + " " + m;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // с годом: имя скачанного файла живёт дольше учебного года
  function fullDate(iso) {
    var p = String(iso).split("-");
    return p.length === 3 ? prettyDate(iso) + " " + p[0] : String(iso);
  }

  function pct(x) { return Math.round(x * 100) + "%"; }

  /* Средний балл — сколько очков в среднем приносит один плюс: видно, берёт
     человек дорогие задачи или много дешёвых. */
  function avgScore(score, pluses) {
    return pluses ? (score / pluses).toFixed(3) : "—";
  }

  function isAdmin(id) { return DATA.config.admin && id === DATA.config.admin; }

  /* Имя со значками. Значки — настоящие элементы, а не псевдоэлемент: их может
     быть два сразу, у каждого свой цвет, и порядок важен — сначала редактор,
     потом корона. Имя обрезается, значки — никогда. */
  function nameCell(tag, cls, student) {
    var node = el(tag, cls);
    var box = el("span", "name-box");
    box.appendChild(el("span", "nm", student.name));
    if (isAdmin(student.id)) box.appendChild(el("i", "badge-admin", "◆"));
    if (isHonoured(student.id)) box.appendChild(el("i", "badge-leader"));
    /* Выбывший стоит в кондуите тех серий, где занимался, на своём месте
       по алфавиту, — только приглушённым (владелец, 2026-10-18: «ненавязчиво»).
       Слово рядом с фамилией на телефоне обрезало бы её саму; подсказка
       и текст для читалки говорят то, чего не видно. */
    if (student.gone) {
      node.classList.add("gone");
      node.title = "уже не в кружке";
      box.appendChild(el("span", "sr-only", ", уже не в кружке"));
    }
    node.appendChild(box);
    return node;
  }

  // ── подготовка данных ───────────────────────────────────

  function leafKey(catId, subId) { return catId + "/" + (subId || ""); }

  /* Задача, чей подраздел удалили из списка тем, остаётся без темы: лист под
     неё не заводится, и в рейтинг она не идёт, пока ей не выберут тему заново.
     В кондуите она при этом видна — с серой полоской вместо цветной. */
  function unitLeaf(p) {
    var key = leafKey(p.type, p.sub);
    return LEAF[key] ? key : null;
  }

  /* Гробарий — задачи вне серий: они не привязаны ко дню и потому не попадают
     под отбор по сериям, зато включаются и выключаются отдельным признаком. */
  function graves() { return (DATA.graves && DATA.graves.problems) || []; }

  /* Гроборешение — отдельная запись «кто какой гроб взял». Гробы штучные, и
     сетка «ученики × гробы» под них не годится: она почти пуста, а надбавку за
     конкретное решение в клетке «+» показать нечем.

     У файлов, записанных до разделения, вместо списка решений лежит карта
     solved — читаем и её, иначе на старых данных гробарий оказался бы пуст. */
  function graveSolutions() {
    var g = DATA.graves || {};
    if (Array.isArray(g.solutions)) return g.solutions;
    var out = [];
    Object.keys(g.solved || {}).forEach(function (sid) {
      (g.solved[sid] || []).forEach(function (pid) {
        out.push({ student: sid, problem: pid, bonus: 0 });
      });
    });
    return out;
  }

  /* Надбавка ставится за само решение, а не человеку вообще: она прибавляется
     к цене гроба и вместе с ней достаётся тому, кто его взял. */
  function solutionBonus(s) {
    var v = s && s.bonus;
    return typeof v === "number" && isFinite(v) && v > 0 ? v : 0;
  }

  // сколько принёс этот плюс имеющему его ученику: цена задачи плюс надбавка
  function unitValue(u, id) {
    return u.weight + ((u.bonus && u.bonus[id]) || 0);
  }

  /* Архив — листки прошлых лет целиком, отдельной стопкой. Со счётом они
     не связаны так же, как зачёт: это архив, к которому отсылают номера задач
     вроде «Лаг10-2-1». Список в data/zadachniki.json, файлы — в data/zadachniki/. */
  function zadachniki() {
    var items = DATA.zadachniki && DATA.zadachniki.items;
    return Array.isArray(items) ? items : [];
  }

  /* Размер словами: килобайты до мегабайта, дальше мегабайты с десятой. Точный
     байт никому не нужен — важно понять, ждать ли загрузку с телефона. */
  function fileSize(n) {
    if (typeof n !== "number" || !isFinite(n) || n <= 0) return "";
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " КБ";
    return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " МБ";
  }

  function buildIndex() {
    CAT = {};
    DATA.types.forEach(function (t) { CAT[t.id] = t; });

    LEAVES = [];
    LEAF = {};
    DATA.types.forEach(function (t) {
      var subs = t.subs || [];
      subs.forEach(function (sub) {
        add(t, sub.id, sub.name, t.name + " · " + sub.name, sub.icon);
      });
      /* Раздел без подразбиения — один лист на весь раздел, и значок у него
         тоже свой, разделa. */
      if (!subs.length) add(t, null, null, t.name, t.icon);
    });

    function add(t, subId, subName, label, icon) {
      var leaf = {
        key: leafKey(t.id, subId),
        catId: t.id,
        catName: t.name,
        subId: subId,
        subName: subName,
        slot: t.slot,
        icon: icon,
        label: label
      };
      LEAVES.push(leaf);
      LEAF[leaf.key] = leaf;
    }

    UNITS = [];
    DATA.series.forEach(function (s) {
      if (!held(s)) return;    // занятие ещё не прошло — считать нечего
      var ids = rosterOf(s);
      var base = baseFor(s);
      s.problems.forEach(function (p) {
        /* Решившие — только из списка серии. Плюс человека, которого в этом
           списке нет, остался от прежнего состава: он лежит в файле, но в счёт
           не идёт, иначе сдвинул бы цену задачи. */
        var fined = ids.filter(function (id) { return finedIn(s, id, p.id); });
        // штраф сильнее плюса: если в файле стоят оба, плюса нет
        var solvers = ids.filter(function (id) {
          var list = s.solved[id];
          return list && list.indexOf(p.id) !== -1 && fined.indexOf(id) === -1;
        });
        UNITS.push({
          sn: s.n,
          id: p.id,
          leafKey: unitLeaf(p),
          catId: p.type,
          kind: isExercise(p) ? "exercise" : "problem",
          solvers: solvers,
          solverSet: new Set(solvers),
          fined: new Set(fined),
          roster: new Set(ids),
          weight: priceOf(p, solvers.length, base)
        });
      });
    });

    /* Гроб собирается из своих решений: чужой ученик в счёт не идёт, повтор —
       тоже. И то и другое сдвинуло бы число решивших, а значит и цену гроба. */
    var known = {};
    DATA.students.forEach(function (s) { known[s.id] = true; });
    var solutions = graveSolutions();

    /* Штраф у гроба — поле `penalty` гробария, той же формы, что у серии,
       и считается так же. Первый случай — Жучков, Г13 (владелец, 2026-11-16). */
    var gfine = (DATA.graves && DATA.graves.penalty) || {};

    graves().forEach(function (p) {
      var fined = Object.keys(gfine).filter(function (id) {
        return known[id] && finedIn(DATA.graves, id, p.id);
      });
      var solvers = [];
      var bonus = {};
      solutions.forEach(function (s) {
        if (s.problem !== p.id || !known[s.student]) return;
        if (solvers.indexOf(s.student) !== -1) return;
        // штраф сильнее плюса: если в файле стоят оба, плюса нет
        if (fined.indexOf(s.student) !== -1) return;
        solvers.push(s.student);
        bonus[s.student] = solutionBonus(s);
      });
      UNITS.push({
        sn: null,
        id: p.id,
        leafKey: unitLeaf(p),
        catId: p.type,
        kind: "grave",
        solvers: solvers,
        solverSet: new Set(solvers),
        roster: null,          // гроб доступен всем: он не привязан к занятию
        fined: new Set(fined),
        bonus: bonus,
        weight: priceOf(p, solvers.length, gravesBase())
      });
    });

    state.leaves = new Set(LEAVES.map(function (l) { return l.key; }));
    state.series = new Set(realSeries().map(function (s) { return s.n; }));
    /* Открыт по умолчанию последний кондуит, а не последняя серия: у серии, по
       которой занятия ещё не было, показывать нечего. */
    var live = realSeries();
    state.openSeries = live.length ? live[live.length - 1].n
      : (DATA.series.length ? DATA.series[DATA.series.length - 1].n : GRAVES);
  }

  var KINDS = [["problem", "Задачи"], ["exercise", "Упражнения"], ["grave", "Гробы"]];

  function catLeaves(catId) {
    return LEAVES.filter(function (l) { return l.catId === catId; });
  }

  function computeRating(seriesSet, leafSet, kindSet) {
    kindSet = kindSet || state.kinds;
    var rows = DATA.students.map(function (s) {
      return {
        id: s.id, name: s.name, score: 0, pluses: 0, bonus: 0, fines: 0,
        fineSum: 0, avail: 0, ceil: 0
      };
    });
    var byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });

    var available = 0, ceiling = 0;
    UNITS.forEach(function (u) {
      if (u.sn !== null && !seriesSet.has(u.sn)) return;
      if (!leafSet.has(u.leafKey) || !kindSet.has(u.kind)) return;
      available += 1;
      ceiling += u.weight;
      /* Потолок у каждого свой: серия, в списке которой человека не было, ему не
         в укор — она не входит ни в его задачи, ни в его возможные очки. */
      rows.forEach(function (r) {
        if (u.roster && !u.roster.has(r.id)) return;
        r.avail += 1;
        r.ceil += u.weight;
      });
      u.solvers.forEach(function (id) {
        var r = byId[id];
        if (!r) return;
        // надбавка за решение достаётся только тому, кому её поставили
        var extra = (u.bonus && u.bonus[id]) || 0;
        r.score += u.weight + extra;
        r.pluses += 1;
        r.bonus += extra;
      });
      // штраф идёт за задачей: отобрана серия или тема — отобран и он
      u.fined.forEach(function (id) {
        var r = byId[id];
        if (!r) return;
        r.score -= fineOf(u);
        r.fines += 1;
        r.fineSum += fineOf(u);
      });
    });

    /* Сначала очки, при равенстве — по алфавиту. Место у каждого своё: делить
       одно место на двоих в таблице из двух десятков человек неудобно. */
    rows.sort(function (a, b) {
      return b.score - a.score || a.name.localeCompare(b.name, "ru");
    });
    rows.forEach(function (r, i) { r.rank = i + 1; });

    return { rows: rows, available: available, ceiling: ceiling };
  }

  function filtered() { return computeRating(state.series, state.leaves, state.kinds); }

  // Считаем заново с полными наборами. Выбор на экране остаётся нетронутым.
  function fullRating() {
    var days = realSeries();
    var last = days[days.length - 1];
    var rating = computeRating(
      new Set(days.map(function (s) { return s.n; })),
      new Set(LEAVES.map(function (l) { return l.key; })),
      new Set(KINDS.map(function (pair) { return pair[0]; }))
    );
    function cells(score, count) {
      return [num(score), String(count), avgScore(score, count)];
    }
    return {
      subtitle: DATA.config.subtitle,
      series: last ? "После серии " + seriesNo(last) : "",
      date: last && last.date ? fullDate(last.date) : "",
      rows: rating.rows.map(function (r) {
        return {
          rank: String(r.rank), name: r.name, values: cells(r.score, r.pluses),
          admin: isAdmin(r.id), crown: isHonoured(r.id)
        };
      }),
      total: cells(rating.ceiling, rating.available)
    };
  }

  function ratingDownload(message) {
    var button = el("button", "ghost-btn rating-pdf");
    button.type = "button";
    button.title = "Скачать полный рейтинг в PDF без учёта фильтров";
    button.setAttribute("aria-label", button.title);
    button.appendChild(el("span", "rating-pdf-label", "Полный рейтинг"));
    button.appendChild(el("span", "", "PDF"));
    button.addEventListener("click", async function () {
      if (DATA.incompleteRating) {
        message.textContent = "Не все данные рейтинга загрузились. Обновите страницу.";
        return;
      }
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      message.textContent = "";
      try {
        var pdf = await import("./rating-pdf.js?v=" + encodeURIComponent(DATA.config.build));
        await pdf.downloadRating(fullRating());
      } catch (error) {
        console.error(error);
        message.textContent = "Не удалось создать PDF. Обновите страницу и попробуйте ещё раз.";
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    });
    return button;
  }

  // ── общие детали ────────────────────────────────────────

  /* Знак темы. Рисунок лежит в спрайте (assets/icons.js), сюда приходит только
     ключ; цвет раздела значок получает через color, потому что нарисован
     currentColor. Раньше на этом месте стоял просто цветной кружок: он говорил
     раздел, но молчал о подразделе. Значок говорит и то, и другое.

     Темы у задачи может не быть вовсе — тогда серый пустой квадрат: место
     занято, но ничего не сказано, и в рейтинг такая задача не идёт. */
  function mark(icon, slot, title) {
    var g = Icons.make(icon, title);
    g.style.color = slot ? "var(--s" + slot + ")" : "var(--axis)";
    return g;
  }

  function leafMark(leaf, title) {
    return leaf ? mark(leaf.icon, leaf.slot, title) : mark("none", 0, title);
  }

  function mini(text, fn) {
    var b = el("button", "mini-btn", text);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  // кнопка серии: номер и дата под ним
  function seriesChip(s, pressed, extraClass, onClick) {
    var b = el("button", "chip day" + (extraClass ? " " + extraClass : ""));
    b.type = "button";
    b.setAttribute("aria-pressed", pressed ? "true" : "false");
    b.appendChild(el("b", null, seriesNo(s)));
    // у серии, по которой занятия ещё не было, дата — намерение, а не факт
    b.appendChild(el("small", null, held(s) ? prettyDate(s.date, true) : "скоро"));
    b.addEventListener("click", onClick);
    return b;
  }

  /* До первой серии считать нечего — показываем список учеников, чтобы страница
     не выглядела сломанной. Серия при этом может уже быть заведена, но пустой:
     говорить «серий нет» тогда неправда. */
  function viewEmpty(host) {
    var card = el("div", "card");
    card.appendChild(el("div", "section-title",
      DATA.series.length ? "Задач пока нет" : "Серий пока нет"));
    host.appendChild(card);

    var sh = el("div", "section-head");
    sh.appendChild(el("span", "section-title", "Ученики"));
    host.appendChild(sh);

    var wrap = el("div", "table-wrap");
    var table = el("table", "data");
    var tbody = el("tbody");
    DATA.students.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name, "ru");
    }).forEach(function (s, i) {
      var tr = el("tr");
      tr.appendChild(el("td", "rank", i + 1));
      tr.appendChild(nameCell("td", "left name", s));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    host.appendChild(wrap);
  }

  /* Плитки одинаковы все, кроме двух. Подкраска когда-то была у каждой своя —
     из-за неё страница и выглядела пёстрой рядом с редактором, где панель одна
     на всех; её убрали совсем. Цвет вернулся точечно: две плашки по краям ряда,
     и обе перечислены в README поимённо. */
  function tile(label, value, note, cls) {
    var t = el("div", "tile" + (cls ? " " + cls : ""));
    t.appendChild(el("div", "tile-label", label));
    t.appendChild(el("div", "tile-value", value));
    if (note) t.appendChild(el("div", "tile-note", note));
    return t;
  }

  function th(text, cls) { return el("th", cls, text); }

  // ── фильтры ─────────────────────────────────────────────

  // развёрнут ли отбор; null — ещё не решали, решит ширина экрана
  var filtersOpen = null;

  function renderFilters(host) {
    var card = el("div", "card filters");

    /* Отбор сворачивается в одну строку. На телефоне он свёрнут с самого
       начала: сюда приходят за местом в рейтинге, а два десятка ярлыков тем
       занимали весь первый экран. Строка говорит, что сейчас отобрано, —
       свёрнутый отбор не должен прятать то, что он что-то отсекает. */
    if (filtersOpen === null) filtersOpen = false;
    var nSeries = realSeries().length;
    var tg = el("button", "filters-toggle");
    tg.type = "button";
    tg.setAttribute("aria-expanded", filtersOpen ? "true" : "false");
    tg.appendChild(el("span", "filters-toggle-title", "Фильтр"));
    tg.appendChild(el("span", "filters-toggle-sum",
      (state.leaves.size === LEAVES.length ? "все темы"
        : "тем " + state.leaves.size + " из " + LEAVES.length) +
      (nSeries ? " · " + (state.series.size === nSeries ? "все серии"
        : "серий " + state.series.size + " из " + nSeries) : "")));
    tg.appendChild(el("span", "filters-toggle-chev"));
    /* Открытие — без перерисовки: меняется один класс, таблица встаёт на
       новое место сразу. Раньше перерисовывался весь экран и каждая из
       трёх десятков строк доезжала до места своим движением — на телефоне
       это было видно как рывок. */
    tg.addEventListener("click", function () {
      filtersOpen = !filtersOpen;
      tg.setAttribute("aria-expanded", filtersOpen ? "true" : "false");
      card.classList.toggle("collapsed", !filtersOpen);
    });
    var tools = el("div", "rating-tools");
    var message = el("div", "rating-message");
    message.setAttribute("role", "status");
    tools.appendChild(tg);
    tools.appendChild(ratingDownload(message));
    card.appendChild(tools);
    card.appendChild(message);
    if (!filtersOpen) card.classList.add("collapsed");

    // темы
    var r1 = el("div", "filter-row");
    var h1 = el("div", "filter-head");
    h1.appendChild(el("span", "filter-title", "Темы"));
    h1.appendChild(mini("все", function () {
      state.leaves = new Set(LEAVES.map(function (l) { return l.key; }));
      render();
    }));
    h1.appendChild(mini("ни одной", function () {
      state.leaves = new Set();
      render();
    }));
    r1.appendChild(h1);

    DATA.types.forEach(function (t) {
      var leaves = catLeaves(t.id);
      if (!leaves.length) return;
      var on = leaves.filter(function (l) { return state.leaves.has(l.key); }).length;

      var group = el("div", "tgroup");

      var cat = el("button", "chip cat" + (on && on < leaves.length ? " partial" : ""));
      cat.type = "button";
      cat.setAttribute("aria-pressed", on ? "true" : "false");
      /* Цвет раздела уходит переменной: из неё стили собирают и заливку
         плашки, и цвет значка — а на включённой плашке значок белеет. Красить
         его здесь нельзя, иначе он останется цветным на цветном. */
      cat.style.setProperty("--accent", "var(--s" + t.slot + ")");
      cat.style.setProperty("--fill", "var(--f" + t.slot + ")");
      cat.style.setProperty("--lift", "var(--g" + t.slot + ")");
      // светлая пара краски: значок на чёрной плашке включённого раздела
      cat.style.setProperty("--accent-on", "var(--l" + t.slot + ")");
      cat.appendChild(Icons.make(t.icon));
      cat.appendChild(document.createTextNode(t.name));
      cat.addEventListener("click", function () {
        var all = on === leaves.length;
        leaves.forEach(function (l) {
          if (all) state.leaves.delete(l.key); else state.leaves.add(l.key);
        });
        render();
      });
      group.appendChild(cat);

      if (leaves.length > 1 || leaves[0].subName) {
        var subs = el("div", "subs");
        leaves.forEach(function (l) {
          var b = el("button", "chip sub");
          b.type = "button";
          b.setAttribute("aria-pressed", state.leaves.has(l.key) ? "true" : "false");
          b.appendChild(leafMark(l));
          b.appendChild(document.createTextNode(l.subName || t.name));
          b.addEventListener("click", function () {
            if (state.leaves.has(l.key)) state.leaves.delete(l.key);
            else state.leaves.add(l.key);
            render();
          });
          subs.appendChild(b);
        });
        group.appendChild(subs);
      }

      r1.appendChild(group);
    });
    card.appendChild(r1);

    // вид задания — признак, с темой не связанный
    var r3 = el("div", "filter-row");
    var h3 = el("div", "filter-head");
    h3.appendChild(el("span", "filter-title", "Что считаем"));
    r3.appendChild(h3);

    /* Те же ярлыки, что и у тем: слитный переключатель здесь пробовали, но он
       был единственным предметом такого вида на всей странице — и разъезжался,
       когда включённая часть набирала вес шрифта и становилась шире. */
    var c3 = el("div", "chips");
    KINDS.forEach(function (pair) {
      var on = state.kinds.has(pair[0]);
      // тихая пилюля: тот же вид, что у подразделов и у «все» / «ни одной»
      var b = el("button", "chip quiet", pair[1]);
      b.type = "button";
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.addEventListener("click", function () {
        if (on) state.kinds.delete(pair[0]); else state.kinds.add(pair[0]);
        render();
      });
      c3.appendChild(b);
    });
    r3.appendChild(c3);
    card.appendChild(r3);

    // пустые серии сюда не попадают — считать в них нечего
    var days = realSeries();
    if (!days.length) {   // отбирать нечего: до первой серии строка пуста
      host.appendChild(card);
      return filtered();
    }

    var r2 = el("div", "filter-row");
    var h2 = el("div", "filter-head");
    h2.appendChild(el("span", "filter-title", "Серии"));
    h2.appendChild(mini("все", function () {
      state.series = new Set(days.map(function (s) { return s.n; }));
      render();
    }));
    h2.appendChild(mini("последние 5", function () {
      state.series = new Set(days.slice(-5).map(function (s) { return s.n; }));
      render();
    }));
    /* Отбор по сериям, где был весь список серии. Показываем только когда он
       и правда что-то отсекает: иначе это была бы вторая кнопка «все». */
    var clean = days.filter(noMisses);
    if (clean.length && clean.length < days.length) {
      h2.appendChild(mini("где все были", function () {
        state.series = new Set(clean.map(function (s) { return s.n; }));
        render();
      }));
    }
    h2.appendChild(mini("ни одной", function () {
      state.series = new Set();
      render();
    }));
    r2.appendChild(h2);

    var c2 = el("div", "chips");
    days.forEach(function (s) {
      c2.appendChild(seriesChip(s, state.series.has(s.n), null, function () {
        if (state.series.has(s.n)) state.series.delete(s.n);
        else state.series.add(s.n);
        render();
      }));
    });
    r2.appendChild(c2);
    card.appendChild(r2);

    host.appendChild(card);
    return filtered();
  }

  // ── вид: рейтинг ────────────────────────────────────────

  /* Объявления — data/notices.json, правится руками: редактор их не знает.
     Плашка стоит над рейтингом, а объявление про ученика — ещё и в его
     карточке, под именем. Новые сверху. Убрать плашку — убрать запись. */
  function notices(studentId) {
    var items = DATA.notices && DATA.notices.items;
    if (!Array.isArray(items)) return [];
    return items.filter(function (n) {
      return n && (studentId === undefined || n.student === studentId);
    }).sort(function (a, b) {
      return String(b.date || "").localeCompare(String(a.date || ""));
    });
  }

  // в карточке ученика заголовок плашки не нужен: его имя стоит прямо над ней
  function noticeCard(n, inCard) {
    var card = el("div", "card notice");
    var head = el("div", "notice-head");
    if (n.tag) head.appendChild(el("span", "notice-tag", n.tag));
    if (n.date) head.appendChild(el("span", "notice-date", fullDate(n.date)));
    card.appendChild(head);
    if (n.title && !inCard) card.appendChild(el("div", "notice-title", n.title));
    var text = Array.isArray(n.text) ? n.text : n.text ? [n.text] : [];
    text.forEach(function (p) { card.appendChild(noticePara(p)); });
    return card;
  }

  /* Номер задачи через дефис — «15-4б», «Лаг10-2-1» — не рвётся по строкам:
     «15-» в конце строки и «4б» в начале следующей читаются как две разные
     вещи. Тире привязано к слову перед ним, чтобы не начинать им строку. */
  var REF_RE = /[0-9A-Za-zА-Яа-яЁё]+(?:-[0-9A-Za-zА-Яа-яЁё]+)+/g;

  function noticePara(text) {
    var p = el("p", "notice-text");
    var s = String(text).replace(/ — /g, " — ");
    var at = 0, m;
    REF_RE.lastIndex = 0;
    while ((m = REF_RE.exec(s))) {
      if (m.index > at) p.appendChild(document.createTextNode(s.slice(at, m.index)));
      p.appendChild(el("span", "nobr", m[0]));
      at = m.index + m[0].length;
    }
    if (at < s.length) p.appendChild(document.createTextNode(s.slice(at)));
    return p;
  }

  function viewRating(host) {
    if (!UNITS.length) return viewEmpty(host);

    notices().forEach(function (n) { host.appendChild(noticeCard(n)); });

    var f = renderFilters(host);

    /* Ширины колонок закреплены: при автоматической раскладке они зависят от
       самого длинного числа в столбце, и таблица переезжала при каждом
       переключении фильтра. */
    var wrap = el("div", "table-wrap");
    var table = el("table", "data fixed");
    var thead = el("thead");
    var hr = el("tr");
    hr.appendChild(th("№", "rank"));
    hr.appendChild(th("Ученик", "left"));
    hr.appendChild(th("Очки", "c-score"));
    hr.appendChild(th("Задачи", "c-tasks"));
    hr.appendChild(th("Ср. балл", "c-avg"));
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el("tbody");
    f.rows.forEach(function (r) {
      var tr = el("tr", "clickable");
      tr.addEventListener("click", function () {
        state.openStudent = r.id;
        render();
      });

      var rank = el("td", "rank" + (r.rank <= 3 ? " rank-top" : "") +
        (r.rank === 1 ? " rank-1" : ""));
      rank.appendChild(el("b", "rank-num", r.rank));
      tr.appendChild(rank);

      tr.dataset.id = r.id;

      var nm = nameCell("td", "left name", r);
      // Полоска доли: сколько человек взял от своего потолка. Плоская заливка.
      var bar = el("span", "rowbar");
      var share = (r.ceil + r.bonus) ? r.score / (r.ceil + r.bonus) : 0;
      bar.style.width = Math.max(0, Math.min(100, Math.round(share * 100))) + "%";
      nm.insertBefore(bar, nm.firstChild);
      tr.appendChild(nm);

      tr.appendChild(el("td", "score", num(r.score)));
      tr.appendChild(el("td", "muted", r.pluses));
      tr.appendChild(el("td", "muted", avgScore(r.score, r.pluses)));

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    // строка «Всего» — сколько очков даёт всё учтённое, если решить целиком
    var tfoot = el("tfoot");
    var fr = el("tr", "total-row");
    fr.appendChild(el("td", "rank"));
    fr.appendChild(el("td", "left name", "Всего"));
    fr.appendChild(el("td", "score", num(f.ceiling)));
    fr.appendChild(el("td", "muted", f.available));
    fr.appendChild(el("td", "muted", avgScore(f.ceiling, f.available)));
    tfoot.appendChild(fr);
    table.appendChild(tfoot);

    wrap.appendChild(table);
    host.appendChild(wrap);
  }

  /* Кондуит собран из двух таблиц: слева фамилии, справа прокручиваемые клетки.
     Раньше столбец фамилий залипал внутри одной таблицы, и на телефоне клетки
     при прокрутке налезали на имена — залипание конфликтует со слоями, которые
     браузер заводит под анимации. Две таблицы такого конфликта не создают.
     Высоты строк заданы жёстко, поэтому половинки идут вровень. */
  function conduitTables(problems, rows, cellFor, footFor, countFor, att) {
    var split = el("div", "conduit-split");

    var names = el("table", "conduit names");
    var nHead = el("thead");
    var nhr = el("tr");
    nhr.appendChild(el("th", "pname", "Ученик"));
    nHead.appendChild(nhr);
    names.appendChild(nHead);

    var nBody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr", "crow");
      tr.appendChild(nameCell("td", "pname", r));
      nBody.appendChild(tr);
    });
    names.appendChild(nBody);

    var nFoot = el("tfoot");
    var nf1 = el("tr");
    nf1.appendChild(el("td", "pname", "решили"));
    nFoot.appendChild(nf1);
    var nf2 = el("tr", "weights");
    nf2.appendChild(el("td", "pname", "вес"));
    nFoot.appendChild(nf2);
    names.appendChild(nFoot);
    split.appendChild(names);

    var scroll = el("div", "conduit-scroll");
    var cells = el("table", "conduit cells");

    var thead = el("thead");
    var hr = el("tr");
    problems.forEach(function (p, i) {
      var leaf = LEAF[leafKey(p.type, p.sub)];
      var cell = el("th", "phead-cell");
      cell.dataset.col = i;
      var box = el("div", "phead");
      box.appendChild(el("div", "phead-id" + (leaf ? "" : " untyped"), p.id));
      /* Подпись значку нужна только здесь: во всех прочих местах рядом стоит
         название темы, а в шапке столбца его нет. */
      box.appendChild(leafMark(leaf, leaf ? leaf.label : "без темы"));
      cell.appendChild(box);
      /* Касание номера задачи гасит остальные столбцы: «кто взял эту» — самый
         частый вопрос к кондуиту, а глазами вести по строке неудобно. */
      cell.addEventListener("click", function () { setHot(i); });
      hr.appendChild(cell);
    });
    hr.appendChild(el("th", "pcount", "всего"));
    if (att) hr.appendChild(el("th", "pcount patt", "был"));
    thead.appendChild(hr);
    cells.appendChild(thead);

    var total = 0;
    var tbody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr", "crow");
      problems.forEach(function (p, i) {
        var td = el("td", "cell");
        td.dataset.col = i;
        td.appendChild(cellFor(p, r));
        tr.appendChild(td);
      });
      var n = countFor(r);
      total += n;
      tr.appendChild(el("td", "pcount rowcount", n));

      /* Пустая строка сама по себе двусмысленна: то ли ничего не решил, то ли
         его на занятии не было. Столбец посещаемости и отвечает на это. */
      if (att) {
        var acell = el("td", "cell patt");
        var mark = el("div", "mark att" + (att.was(r.id) ? " on" : ""));
        acell.appendChild(mark);
        tr.appendChild(acell);
      }
      tbody.appendChild(tr);
    });
    cells.appendChild(tbody);

    var tfoot = el("tfoot");
    var f1 = el("tr");
    var f2 = el("tr", "weights");
    problems.forEach(function (p, i) {
      var pair = footFor(p);
      var c1 = el("td", null, pair[0]);
      var c2 = el("td", null, pair[1]);
      c1.dataset.col = i;
      c2.dataset.col = i;
      f1.appendChild(c1);
      f2.appendChild(c2);
    });
    f1.appendChild(el("td", "pcount total", total));
    f2.appendChild(el("td", "pcount"));
    if (att) {
      f1.appendChild(el("td", "pcount patt", att.count));
      f2.appendChild(el("td", "pcount patt"));
    }
    tfoot.appendChild(f1);
    tfoot.appendChild(f2);
    cells.appendChild(tfoot);

    scroll.appendChild(cells);
    split.appendChild(scroll);

    var hot = null;

    function setHot(i) {
      hot = hot === i ? null : i;
      cells.classList.toggle("has-hot", hot !== null);
      Array.prototype.forEach.call(cells.querySelectorAll("[data-col]"),
        function (n) {
          n.classList.toggle("hot", Number(n.dataset.col) === hot);
        });
    }

    return split;
  }

  // ── вид: кондуиты ───────────────────────────────────────

  function viewSeries(host) {
    if (!DATA.series.length && !graves().length) {
      var none = el("div", "card");
      none.appendChild(el("div", "section-title", "Серий пока нет"));
      host.appendChild(none);
      return;
    }

    var picker = el("div", "card");

    // до первой серии строка выбора пуста — показывать её незачем
    if (DATA.series.length) {
      var r1 = el("div", "filter-row");
      var head = el("div", "filter-head");
      head.appendChild(el("span", "filter-title", "Серия"));
      r1.appendChild(head);
      var chips = el("div", "chips");
      DATA.series.forEach(function (s) {
        chips.appendChild(seriesChip(s, s.n === state.openSeries, "pick", function () {
          state.openSeries = s.n;
          render();
        }));
      });
      r1.appendChild(chips);
      picker.appendChild(r1);
    }

    /* Гробарий — не серия, поэтому стоит отдельной строкой, а не в их ряду.
       Пустого не показываем: кнопка вела бы на «гробов пока нет». */
    if (graves().length) {
      var r2 = el("div", "filter-row");
      var gb = el("button", "chip day wide");
      gb.type = "button";
      gb.setAttribute("aria-pressed", state.openSeries === GRAVES ? "true" : "false");
      gb.appendChild(el("b", null, "Гробарий"));
      gb.addEventListener("click", function () {
        state.openSeries = GRAVES;
        render();
      });
      r2.appendChild(gb);
      picker.appendChild(r2);
    }

    host.appendChild(picker);

    if (state.openSeries === GRAVES) return viewGraveList(host);

    var s = DATA.series.filter(function (x) { return x.n === state.openSeries; })[0];
    if (!s) return;

    var sh = el("div", "section-head");
    sh.appendChild(el("span", "section-title", "Серия " + seriesNo(s)));
    sh.appendChild(el("span", "section-note", seriesNote(s)));
    host.appendChild(sh);

    if (s.pdf && s.pdf.file) {
      var pcard = el("div", "card");
      pcard.appendChild(pdfRow(s.pdf.file, "Серия " + seriesNo(s), s.pdf.size));
      host.appendChild(pcard);
    }

    /* Занятия ещё не было: листок уже выдан, а кондуит пуст и ничего не значит.
       Показывать пустую сетку — только вводить в заблуждение. */
    if (!held(s)) {
      var soon = el("div", "card");
      soon.appendChild(el("div", "section-title", "Занятие ещё не прошло"));
      host.appendChild(soon);
      return;
    }

    // в пустой серии показывать нечего — одна шапка с датой
    if (!s.problems.length) return;

    var byId = {};
    UNITS.forEach(function (u) { if (u.sn === s.n) byId[u.id] = u; });

    // в кондуите — список этой серии, а не нынешний общий
    var order = byName(rosterRows(s));

    host.appendChild(conduitTables(s.problems, order, function (p, r) {
      if (byId[p.id].fined.has(r.id)) return fineMark();
      return byId[p.id].solverSet.has(r.id) ? el("div", "mark on", "+") : el("div", "mark");
    }, function (p) {
      return [byId[p.id].solvers.length, byId[p.id].weight];
    }, function (r) {
      return s.problems.filter(function (p) {
        return byId[p.id].solverSet.has(r.id);
      }).length;
    }, attended(s) ? {
      was: function (id) { return wasThere(s, id); },
      count: s.present.length
    } : null));
  }

  /* Клетка штрафа: на месте плюса — «−1», знак штрафа, а не число очков.
     Не пустая, потому что пустая значит «не сдал», а тут другое; и без
     цвета — список мест для цвета закрыт. */
  function fineMark() {
    var m = el("div", "mark fine", FINE_MARK);
    m.appendChild(el("span", "sr-only", " — штраф"));
    return m;
  }

  /* Подпись под номером серии: когда её выдали и когда по ней было занятие.
     Обычно это разные дни — листок раздают заранее. */
  function seriesNote(s) {
    var out = [];
    var g = givenDate(s);
    if (g) out.push("выдана " + prettyDate(g));
    out.push("занятие " + prettyDate(s.date));
    if (held(s) && attended(s)) {
      out.push("был " + s.present.length + " из " + rosterOf(s).length);
    }
    if (squadAway(s)) out.push("без сборников");
    return out.join(" · ");
  }

  // порядок по номеру: файл обычно уже отсортирован, но полагаться на это незачем
  function graveNum(id) {
    var m = String(id).match(/(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  /* Гробарий — списком, а не сеткой. Гробы штучные: сетка «ученики × гробы»
     стоит почти пустой, и в клетке «+» негде показать надбавку за решение.

     Стоят все гробы подряд, взятые и нет: гробарий — это ещё и объявление,
     что вообще лежит нерешённым, а тема у каждого говорит, за что браться. */
  function viewGraveList(host) {
    var list = graves();
    if (!list.length) {
      var none = el("div", "card");
      none.appendChild(el("div", "section-title", "Гробов пока нет"));
      host.appendChild(none);
      return;
    }

    var byId = {};
    UNITS.forEach(function (u) { if (u.kind === "grave") byId[u.id] = u; });

    var student = {};
    DATA.students.forEach(function (s) { student[s.id] = s; });

    var sh = el("div", "section-head");
    sh.appendChild(el("span", "section-title", "Гробарий"));
    host.appendChild(sh);

    var gpdf = DATA.graves && DATA.graves.pdf;
    if (gpdf && gpdf.file) {
      var gcard = el("div", "card");
      gcard.appendChild(pdfRow(gpdf.file,
        "Гробарий" + (gpdf.at ? " " + fullDate(gpdf.at) : ""), gpdf.size));
      host.appendChild(gcard);
    }

    var card = el("div", "card");
    list.slice().sort(function (a, b) {
      return graveNum(a.id) - graveNum(b.id);
    }).forEach(function (p) {
      var u = byId[p.id];
      var leaf = LEAF[leafKey(p.type, p.sub)];

      var block = el("div", "tblock");

      var head = el("div", "grave-head");
      head.appendChild(el("b", "grave-num", p.id));
      var theme = el("span", "grave-theme");
      theme.appendChild(leafMark(leaf));
      theme.appendChild(el("span", "ell", leaf ? leaf.label : "без темы"));
      head.appendChild(theme);
      block.appendChild(head);

      if (u.solvers.length >= GRAVE_FOLD) {
        block.appendChild(graveFold(
          byName(u.solvers.map(function (sid) { return student[sid]; })), u));
      } else if (u.solvers.length) {
        byName(u.solvers.map(function (sid) { return student[sid]; }))
          .forEach(function (st) { block.appendChild(graveLine(st, u)); });
      } else if (!u.fined.size) {
        // цену нерешённого не пишем: она сложится, только когда его возьмут
        block.appendChild(el("div", "block-none", "пока никто"));
      }
      // штраф — строкой под решившими: в кондуите он тоже стоит на виду
      byName(Array.from(u.fined).map(function (sid) { return student[sid]; }))
        .forEach(function (st) { block.appendChild(graveFineLine(st, u)); });

      card.appendChild(block);
    });
    host.appendChild(card);
  }

  /* Гроб, который взяли разом — как Г12 всей группой после подсказки, —
     строкой на каждого растянул бы гробарий на экран. Такой гроб стоит одной
     строкой: сколько решивших и сколько это принесло каждому, а фамилии
     раскрываются по нажатию. Сворачивает число решивших, а не флаг в данных:
     следующий такой гроб свернётся сам. Родной <details>, как у подтем
     зачёта, — без скрипта и без состояния. */
  var GRAVE_FOLD = 4;

  function graveFold(list, u) {
    var box = el("details", "grave-fold");
    var head = el("summary", "grave-fold-head");
    head.appendChild(el("span", "grave-who",
      list.length + " " + plural(list.length, "решивший", "решивших", "решивших")));

    // с надбавкой у кого-то одна цифра на всех была бы неправдой: «от»
    var extra = list.some(function (st) { return (u.bonus && u.bonus[st.id]) > 0; });
    var val = el("span", "grave-val");
    if (extra) val.appendChild(el("i", "grave-sum", "от "));
    val.appendChild(document.createTextNode("+" + num(u.weight)));
    if (!extra) val.appendChild(el("i", "grave-sum", " каждому"));
    head.appendChild(val);
    box.appendChild(head);

    list.forEach(function (st) { box.appendChild(graveLine(st, u)); });
    return box;
  }

  /* Строка решения: кто взял и сколько это принесло. Надбавку показываем
     слагаемым — иначе 31 у одного и 23 у другого за один и тот же гроб
     выглядели бы опечаткой. */
  function graveLine(st, u) {
    var line = el("div", "grave-line");
    line.appendChild(nameCell("span", "grave-who", st));

    var extra = (u.bonus && u.bonus[st.id]) || 0;
    var val = el("span", "grave-val");
    if (extra) {
      val.appendChild(el("i", "grave-sum", "+" + num(u.weight) + " +" + num(extra) + " ="));
      val.appendChild(document.createTextNode(" " + num(u.weight + extra)));
    } else {
      val.appendChild(document.createTextNode("+" + num(u.weight)));
    }
    line.appendChild(val);
    return line;
  }

  // строка штрафа: кто и сколько отнято — цена гроба со знаком минус
  function graveFineLine(st, u) {
    var line = el("div", "grave-line");
    line.appendChild(nameCell("span", "grave-who", st));
    var val = el("span", "grave-val");
    val.appendChild(el("i", "grave-sum", "штраф "));
    val.appendChild(document.createTextNode("−" + num(fineOf(u))));
    line.appendChild(val);
    return line;
  }

  // ── вид: зачёт ──────────────────────────────────────────

  /* Список файлов и больше ничего: сюда заходят с одной целью — забрать pdf,
     поэтому вся строка и есть кнопка скачивания. */
  function zachetParts() {
    var p = DATA.zachet && DATA.zachet.parts;
    return Array.isArray(p) ? p : [];
  }

  /* Строка приложенного файла. Вопросы и ответы зачёта отличаются цветом
     плашки: на одной странице лежат две стопки, и разница должна быть видна
     раньше, чем прочитан заголовок.

     `dir` — папка файла. Каждая стопка лежит своей папкой: сборной свалки
     файлов лучше не заводить. */
  function fileRow(dir, it, cls) {
    var row = el("a", "lik-row" + (cls ? " " + cls : ""));
    row.href = "data/" + dir + "/" + encodeURIComponent(it.file);
    // без этого телефон открывает pdf во вкладке, а его просили скачать
    row.setAttribute("download", it.title + ".pdf");

    var main = el("span", "lik-main");
    main.appendChild(el("span", "lik-title", it.title));
    main.appendChild(el("span", "lik-meta",
      "PDF" + (fileSize(it.size) ? " · " + fileSize(it.size) : "")));
    row.appendChild(main);
    row.appendChild(el("span", "lik-get", "\u2193"));
    return row;
  }

  /* Одна подтема: заголовок со ссылкой на файл и свёрнутый список вопросов.

     Свёрнуто нарочно. Вопросов сто сорок семь, и развёрнутыми они превращают
     страницу в простыню, по которой не найти нужную подтему. В свёрнутом виде
     экран — это оглавление зачёта: двадцать семь строк, у каждой видно, сколько
     вопросов и есть ли ответ. Раскрывается родным <details>, без скрипта:
     ломаться нечему, и работает до того, как страница досчитает рейтинг. */
  function zachetTopic(t) {
    var box = el("details", "zt-topic" + (t.file ? "" : " zt-empty"));
    var head = el("summary", "zt-head");

    var main = el("span", "zt-main");
    var line = el("span", "zt-line");
    line.appendChild(el("span", "zt-code", t.code));
    line.appendChild(el("span", "zt-title", t.title));
    main.appendChild(line);

    var meta = plural(t.questions.length, "вопрос", "вопроса", "вопросов");
    meta = t.questions.length + " " + meta;
    /* Состояние ответа идёт этой же строкой, а не подписью справа: справа она
       отжимала заголовок, и на телефоне длинные названия ломались пополам
       ради трёх слов. Здесь она стоит там же, где у готовой подтемы вес
       файла, — то есть на своём месте по смыслу. */
    meta += t.file
      ? " · PDF" + (fileSize(t.size) ? " · " + fileSize(t.size) : "")
      : " · файл ещё не готов";
    main.appendChild(el("span", "zt-meta" + (t.file ? "" : " zt-meta-none"), meta));
    head.appendChild(main);

    if (t.file) {
      /* Ссылка живёт внутри summary: нажатие на неё не должно заодно
         раскрывать список — за файлом и за вопросами приходят порознь. */
      var get = el("a", "zt-get", "↓");
      get.href = "data/zachet/" + encodeURIComponent(t.file);
      get.setAttribute("download", t.title + ".pdf");
      get.title = "Скачать «" + t.title + "»";
      get.addEventListener("click", function (e) { e.stopPropagation(); });
      head.appendChild(get);
    }

    box.appendChild(head);

    var list = el("ol", "zt-qs");
    t.questions.forEach(function (q) {
      var li = el("li", "zt-q");
      li.appendChild(el("span", "zt-qcode", q.code));
      var txt = el("span", "zt-qtext");
      /* Текст вопроса приходит готовым html: формулы переведены в <sup>/<sub>
         и юникод на стороне сборки, потому что рендерить их здесь нечем. */
      txt.innerHTML = q.html;
      li.appendChild(txt);
      list.appendChild(li);
    });
    box.appendChild(list);
    return box;
  }

  /* Содержимое зачёта — то, что раскрывается под его кнопкой в архиве:
     список вопросов, подтемы по разделам и в конце оценки. Посвящение и
     «все файлы готовы» стояли здесь, пока зачёт был впереди; в архиве им
     не место. */
  function zachetBody(host) {
    var parts = zachetParts();
    var v = DATA.zachet && DATA.zachet.voprosy;
    if (v) {
      var qcard = el("div", "card");
      qcard.appendChild(fileRow("zachet", {
        file: v.file, size: v.size, title: "Список вопросов",
      }, "lik-ask"));
      host.appendChild(qcard);
    }

    parts.forEach(function (p) {
      var ready = p.topics.filter(function (t) { return t.file; }).length;

      var sh = el("div", "section-head zt-part-head");
      sh.appendChild(el("span", "section-title", p.code + ". " + p.title));
      sh.appendChild(el("span", "section-note",
        ready + " из " + p.topics.length));
      host.appendChild(sh);

      var card = el("div", "card");
      p.topics.forEach(function (t) { card.appendChild(zachetTopic(t)); });
      host.appendChild(card);
    });

    var g = zachetGrades();
    if (g) {
      var gh = el("div", "section-head");
      gh.appendChild(el("span", "section-title", "Оценки"));
      gh.appendChild(el("span", "section-note",
        g.rows.length + " " + plural(g.rows.length, "ученик", "ученика", "учеников")));
      host.appendChild(gh);
      host.appendChild(gradeTables(g));
    }
  }

  /* Оценки за зачёт — отдельный файл, data/zachet-ocenki.json: zachet.json
     перестраивает выкладка из хранилища владельца, и лежи оценки в нём, их
     стёрла бы первая же выкладка.

       { "columns": [{ "code": "I", "title": "Анализ" }, …],
         "total": "итог",
         "rows": [{ "id": "ivanov-artem", "marks": ["5", "4", …], "total": "5" }] }

     Столбцы любые — по разделам, по вопросам, одна оценка на всех: таблица
     берёт их из файла. «total» необязателен; есть он — справа встаёт итоговый
     столбец. Ученик задан id, как в сериях, и имя берётся из общего списка
     (в нём есть и выбывшие); у строки без id имя стоит полем name. */
  function zachetGrades() {
    var g = DATA.zachetGrades;
    if (!g || !Array.isArray(g.columns) || !Array.isArray(g.rows)) return null;
    return g.rows.length ? g : null;
  }

  /* Клетка оценки. Плюс рисуется как в кондуите — залитым квадратом, пусто —
     пустым; оценка — тихой пилюлей, той же, что у подразделов в отборе:
     подложка без рамки, без блика и тени. Подкраска по баллу была и убрана —
     читается число, а цвет спорил с ним.

     «5++» — особая: по пилюле раз в несколько секунд проходит блик, вокруг
     мигают искры. Выше этой оценки нет.

     Дефисы в файле, как их набрали, а на экране — знак минуса: два дефиса
     подряд в «3--» сливаются в тире, и оценка читается как «3—». */
  /* Искры у «5++»: звёздочки мигают по краям пилюли, пылинки всплывают
     из-под неё и гаснут. Места и ритм заданы списком, а не случаем: пилюля
     на каждой перерисовке должна мерцать одинаково, а не «по-новому». Цвет
     каждой — свой оттенок фиолетового, его раздаёт CSS по порядку. */
  var SPARKS = [
    // вид, x и y в процентах от пилюли, размер в пикселях, задержка и период в секундах
    ["star", -10, 22, 8, 0, 2.6], ["star", 108, 12, 7, 0.7, 2.9],
    ["star", 18, -28, 6, 1.3, 2.4], ["star", 84, -24, 8, 2.0, 2.8],
    ["star", 100, 96, 6, 0.4, 2.5], ["star", 4, 112, 7, 1.7, 3.0],
    ["star", 50, -36, 5, 2.4, 2.7], ["star", 64, 126, 6, 1.0, 2.6],
    ["dot", 30, 88, 3, 0.3, 3.2], ["dot", 72, 80, 3, 1.5, 3.4],
    ["dot", -4, 60, 2.5, 2.2, 3.0], ["dot", 110, 52, 2.5, 0.9, 3.6]
  ];

  function gradeMark(v) {
    if (v === null || v === undefined || v === "") return el("div", "mark");
    if (v === "+") return el("div", "mark on", "+");

    var text = String(v).trim();
    var best = /^5\s*\+\+$/.test(text);

    var box = el("div", "gchip-box");
    box.appendChild(el("div", "gchip" + (best ? " gx" : ""),
      text.replace(/-/g, "−")));
    if (best) {
      SPARKS.forEach(function (s) {
        var sp = el("i", "spark " + s[0]);
        sp.style.setProperty("--x", s[1] + "%");
        sp.style.setProperty("--y", s[2] + "%");
        sp.style.setProperty("--s", s[3] + "px");
        sp.style.setProperty("--d", s[4] + "s");
        sp.style.setProperty("--p", s[5] + "s");
        box.appendChild(sp);
      });
    }
    return box;
  }

  /* Таблица оценок собрана как кондуит — фамилии слева, клетки справа,
     прокрутка вбок у клеток, — но без подвала «решили / вес»: считать по
     оценкам нечего. Порядок строк — по алфавиту, как в ведомости.

     Шапки нет, пока ей нечего сказать: у единственного столбца без подписи
     «Ученик» над фамилиями и черта под ним были только рамкой вокруг
     пустоты. Появятся подписи столбцов или итог — появится и шапка. */
  function gradeTables(g) {
    var rows = byName(g.rows.map(function (r) {
      return { id: r.id, name: (r.id && NAME[r.id]) || r.name || r.id || "—", src: r };
    }));
    var hasTotal = rows.some(function (r) {
      return r.src.total !== undefined && r.src.total !== null && r.src.total !== "";
    });
    var head = hasTotal || g.columns.some(function (c) { return c.code; });
    if (!head && g.columns.length === 1) return gradeList(rows);

    var split = el("div", "conduit-split grades" + (head ? "" : " headless"));

    var names = el("table", "conduit names");
    if (head) {
      var nHead = el("thead");
      var nhr = el("tr");
      nhr.appendChild(el("th", "pname"));
      nHead.appendChild(nhr);
      names.appendChild(nHead);
    }
    var nBody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr", "crow");
      tr.appendChild(nameCell("td", "pname", r));
      nBody.appendChild(tr);
    });
    names.appendChild(nBody);
    split.appendChild(names);

    var scroll = el("div", "conduit-scroll");
    var cells = el("table", "conduit cells");
    if (head) {
      var thead = el("thead");
      var hr = el("tr");
      g.columns.forEach(function (c) {
        var th = el("th", "phead-cell");
        var box = el("div", "phead");
        var id = el("div", "phead-id", c.code);
        if (c.title) id.title = c.title;
        box.appendChild(id);
        th.appendChild(box);
        hr.appendChild(th);
      });
      if (hasTotal) hr.appendChild(el("th", "pcount", g.total || "итог"));
      thead.appendChild(hr);
      cells.appendChild(thead);
    }

    var tbody = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr", "crow");
      var marks = Array.isArray(r.src.marks) ? r.src.marks : [];
      g.columns.forEach(function (c, i) {
        var td = el("td", "cell");
        td.appendChild(gradeMark(marks[i]));
        tr.appendChild(td);
      });
      if (hasTotal) {
        var t = r.src.total;
        tr.appendChild(el("td", "pcount total", t === undefined || t === null ? "" : t));
      }
      tbody.appendChild(tr);
    });
    cells.appendChild(tbody);

    scroll.appendChild(cells);
    split.appendChild(scroll);
    return split;
  }

  /* Одна оценка на человека — не таблица, а ведомость: фамилия слева, оценка
     у правого края строки. Две таблицы кондуита тут давали узкую полоску
     посреди широкой панели. Список же на широком экране сам встаёт в две-три
     колонки — по алфавиту сверху вниз, как в бумажной ведомости, — а на
     телефоне идёт одной, во всю ширину. */
  function gradeList(rows) {
    var list = el("div", "card grade-list");
    rows.forEach(function (r) {
      var row = el("div", "grade-row");
      row.appendChild(nameCell("span", "grade-name", r));
      var marks = Array.isArray(r.src.marks) ? r.src.marks : [];
      row.appendChild(gradeMark(marks[0]));
      list.appendChild(row);
    });
    return list;
  }

  // ── вид: архив ──────────────────────────────────────────

  /* Архив — стопка прошлого: сначала задачники, за ними зачёт. Задачник —
     файл, его строка сразу скачивает. Зачёт — не файл, а целый раздел, поэтому
     его строка раскрывается: под ней встают вопросы с ответами и оценки.
     Раскрытым держится один раздел за раз. */
  var ZACHET = "zachet";
  var ARCH_KIND = { "Лагерь": "camp", "Кружок": "city" };

  function zachetNote() {
    var z = DATA.zachet || {};
    var qn = 0;
    zachetParts().forEach(function (p) {
      p.topics.forEach(function (t) { qn += t.questions.length; });
    });
    var out = [];
    if (z.date) out.push(fullDate(z.date));
    out.push(qn + " " + plural(qn, "вопрос", "вопроса", "вопросов"));
    if (zachetGrades()) out.push("оценки");
    return out.join(" · ");
  }

  function archToggle(key, title, note) {
    var open = state.openArchive === key;
    /* Цвет — фиолетовый ответов зачёта, а не зелёный задачников: строка
       та же плашка, но за ней не файл, а раздел, и это видно до чтения. */
    var row = el("button", "lik-row lik-ans arch-toggle");
    row.type = "button";
    row.setAttribute("aria-expanded", open ? "true" : "false");
    var main = el("span", "lik-main");
    main.appendChild(el("span", "lik-title", title));
    main.appendChild(el("span", "lik-meta", note));
    row.appendChild(main);
    row.appendChild(el("span", "lik-get arch-chev"));
    row.addEventListener("click", function () {
      state.openArchive = open ? null : key;
      render();
    });
    return row;
  }

  function viewArchive(host) {
    var items = zadachniki();
    var hasZachet = zachetParts().length > 0;
    if (!items.length && !hasZachet) {
      var none = el("div", "card");
      none.appendChild(el("div", "section-title", "Пока пусто"));
      host.appendChild(none);
      return;
    }

    /* Задачники — не плашки, а два списка на белых листах: лагерь и
       кружок. Род задачника — первое слово его названия. Металлическая плашка на странице одна — зачёт: за ней
       не файл, а раздел. */
    var groups = [], byKind = {};
    items.forEach(function (it) {
      var kind = String(it.title).split(/\s+/)[0];
      if (!byKind[kind]) {
        byKind[kind] = { title: kind, items: [] };
        groups.push(byKind[kind]);
      }
      byKind[kind].items.push(it);
    });
    if (groups.length) {
      var cols = el("div", "arch-cols");
      groups.forEach(function (g) {
        var col = el("div", "arch-col");
        /* Заголовка у листа нет: что это за лист, говорит орнамент в его
           углу. У незнакомого рода орнамента нет — ему оставлено слово. */
        var pic = ARCH_KIND[g.title];
        if (!pic) {
          var gh = el("div", "section-head");
          gh.appendChild(el("span", "section-title", g.title));
          col.appendChild(gh);
        }
        var list = el("div", "card arch-list" + (pic ? " arch-list-" + pic : ""));
        g.items.forEach(function (it) {
          list.appendChild(fileRow("zadachniki", it, "lik-flat"));
        });
        col.appendChild(list);
        cols.appendChild(col);
      });
      host.appendChild(cols);
    }
    if (hasZachet) {
      var zc = el("div", "card arch-zachet");
      zc.appendChild(archToggle(ZACHET,
        (DATA.zachet && DATA.zachet.title) || "Зачёт", zachetNote()));
      host.appendChild(zc);
    }

    if (hasZachet && state.openArchive === ZACHET) {
      var body = el("div", "arch-body");
      zachetBody(body);
      host.appendChild(body);
    }
  }

  // ── вид: ученики ────────────────────────────────────────

  function viewStudentCard(host, id) {
    var student = DATA.students.filter(function (s) { return s.id === id; })[0];
    var f = filtered();
    var row = f.rows.filter(function (r) { return r.id === id; })[0];

    var sh = el("div", "section-head big");
    // стрелка назад: из карточки в рейтинг, туда же, куда ведёт вкладка
    var back = el("button", "card-back", "←");
    back.type = "button";
    back.setAttribute("aria-label", "Назад в рейтинг");
    back.addEventListener("click", function () {
      state.openStudent = null;
      render();
    });
    sh.appendChild(back);
    sh.appendChild(nameCell("span", "section-title", student));
    host.appendChild(sh);

    notices(id).forEach(function (n) { host.appendChild(noticeCard(n, true)); });

    /* Плотные плашки стоят по краям ряда: «Место» — то, ради чего карточку
       открывают, «Самый ценный плюс» — то, ради чего её дочитывают. Четыре
       подробности между ними остаются стеклянными. Температуры разные и не
       случайно: место — холодное, итоговое, про сравнение с другими; лучший
       плюс — тёплый, про один свой вечер. */
    var tiles = el("div", "tiles");
    tiles.appendChild(tile("Место", row.rank + " / " + DATA.students.length,
      null, "solid cold"));
    /* Потолок у каждого свой: серии, в списках которых его не было, в него не
       входят. С надбавками этого ученика — они начислены за его решения, и без
       них «11 из 6» выглядело бы ошибкой счёта. */
    tiles.appendChild(tile("Очки", num(row.score),
      "из " + num(row.ceil + row.bonus) +
      (row.fines ? " · штраф −" + num(row.fineSum) : "")));
    tiles.appendChild(tile("Задачи", row.pluses + " / " + row.avail));

    // половина задач — рубеж, который стоит отметить
    var share = row.avail ? row.pluses / row.avail : 0;
    var pctTile = tile("Процент", pct(share));
    if (share >= 0.5) pctTile.className = "tile hi";
    tiles.appendChild(pctTile);

    var att = attendance(id);
    if (att.of) {
      tiles.appendChild(tile("Занятия", att.was + " / " + att.of,
        att.was === att.of ? "ни одного пропуска" : null));
    }

    var best = bestProblem(id);
    tiles.appendChild(tile("Самый ценный плюс", best ? "+" + best.value : "—",
      best ? (best.u.sn === null ? "гроб " + best.u.id
        : "серия " + seriesNoBySlot(best.u.sn) + ", задача " + best.u.id) : null,
      "solid warm"));
    host.appendChild(tiles);

    var sh2 = el("div", "section-head");
    sh2.appendChild(el("span", "section-title", "По темам"));
    host.appendChild(sh2);

    var card = el("div", "card");
    DATA.types.forEach(function (t) {
      var leaves = catLeaves(t.id);
      if (!leaves.length) return;

      var catStat = statFor(leaves.map(function (l) { return l.key; }), id);
      if (!catStat.total) return;   // тема без задач ничего не говорит

      var block = el("div", "tblock");
      block.appendChild(statLine(t.name, mark(t.icon, t.slot), catStat, t.slot, false));

      if (leaves.length > 1 || leaves[0].subName) {
        leaves.forEach(function (l) {
          var st = statFor([l.key], id);
          if (!st.total) return;
          // у подраздела значок свой: раньше здесь не было метки вовсе
          block.appendChild(statLine(l.subName || t.name, leafMark(l), st, t.slot, true));
        });
      }

      card.appendChild(block);
    });
    host.appendChild(card);

    // гробы — списком: их немного, и каждый стоит дорого
    if (graves().length) {
      var sh3 = el("div", "section-head");
      sh3.appendChild(el("span", "section-title", "Гробы"));
      host.appendChild(sh3);

      var box = el("div", "series-mini");
      var mine = UNITS.filter(function (u) {
        return u.kind === "grave" && (u.solverSet.has(id) || u.fined.has(id));
      });
      if (mine.length) {
        // штраф стоит среди плюсов, на месте своего гроба — как в сериях
        mine.forEach(function (u) {
          var fine = u.fined.has(id);
          var chip = el("span", "smini" + (fine ? " fine" : ""));
          chip.appendChild(el("b", null, u.id));
          chip.appendChild(document.createTextNode(
            fine ? " −" + num(fineOf(u)) : " +" + unitValue(u, id)));
          if (fine) chip.appendChild(el("span", "sr-only", " — штраф"));
          box.appendChild(chip);
        });
      } else {
        box.appendChild(el("span", "muted", "—"));
      }
      host.appendChild(box);
    }

    // пока серий нет, разбор по сериям — одна шапка; показывать нечего
    if (realSeries().length) {
      host.appendChild(seriesBlocks(id));
    }

    var sign = signature(id);
    if (sign) host.appendChild(el("div", "egg", sign));
  }

  /* Строка «название — шкала — сколько из скольких». Ширины колонок заданы
     жёстко, чтобы шкала стояла на одном месте независимо от длины названия;
     у подтемы шкала мельче, но начинается там же. */
  function statLine(name, mark, stat, slot, small) {
    var line = el("div", "pline" + (small ? " sub" : ""));

    var label = el("span", "pline-name");
    if (mark) label.appendChild(mark);
    label.appendChild(el("span", "ell", name));
    line.appendChild(label);

    line.appendChild(meter(stat.total ? stat.got / stat.total : 0, slot, small));
    line.appendChild(el("span", "pline-val", stat.got + "/" + stat.total));
    return line;
  }

  /* По сериям — график и разбор одной серии под ним. Столбец серии: серое —
     сколько очков в ней можно было взять, чёрное — сколько взято. Нажатие на
     столбец показывает, что именно взято: номера задач с ценой, штрафы на
     своих местах. Раньше все серии стояли списком друг под другом — к зиме
     это два экрана, и хода по времени в нём не видно. Сведения те же, только
     по одной серии за раз; сначала открыта последняя. */
  function seriesBlocks(id) {
    var wrap = el("div", "schart-wrap");
    var card = el("div", "card schart-card");
    var rows = [];

    realSeries().forEach(function (s) {
      // серия, в списке которой его не было, к нему и не относится
      if (rosterOf(s).indexOf(id) === -1) return;
      var mine = 0, chips = [], total = 0, score = 0, ceiling = 0;
      UNITS.forEach(function (u) {
        if (u.sn !== s.n) return;
        total += 1;
        ceiling += u.weight;
        if (u.solverSet.has(id)) {
          mine += 1;
          chips.push({ u: u, text: " +" + unitValue(u, id) });
          score += unitValue(u, id);
        } else if (u.fined.has(id)) {
          chips.push({ u: u, text: " −" + num(fineOf(u)), fine: true });
          score -= fineOf(u);
        }
      });
      rows.push({
        s: s, mine: mine, total: total, score: score, ceiling: ceiling, chips: chips,
        miss: attended(s) && !wasThere(s, id)
      });
    });

    if (!rows.length) return wrap;

    /* Сумма очков — линия нарастающего итога по тем же сериям и в тех же
       столбцах, что столбики под ней. Выбор серии у двух графиков общий:
       на линии отмечена точка и подписано, сколько очков набралось к ней. */
    var cum = [], run = 0, peak = 1, n = rows.length;
    rows.forEach(function (r) {
      run += r.score;
      cum.push(run);
      if (run > peak) peak = run;
    });
    function px(i) { return (i + .5) / n * 100; }
    function py(v) { return 100 - Math.max(v, 0) / peak * 100; }

    var NS = "http://www.w3.org/2000/svg";
    var cumCard = el("div", "card cum-card");
    var cumBox = el("div", "cum");
    cumBox.setAttribute("role", "group");
    cumBox.setAttribute("aria-label", "Сумма очков по сериям");
    var plot = el("div", "cum-plot");
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    var line = document.createElementNS(NS, "polyline");
    line.setAttribute("points", cum.map(function (v, i) {
      return px(i).toFixed(3) + "," + py(v).toFixed(3);
    }).join(" "));
    svg.appendChild(line);
    plot.appendChild(svg);
    var dots = cum.map(function (v, i) {
      var d = el("span", "cum-dot");
      d.style.left = px(i) + "%";
      d.style.top = py(v) + "%";
      plot.appendChild(d);
      return d;
    });
    var cumVal = el("span", "cum-val");
    plot.appendChild(cumVal);
    cumBox.appendChild(plot);
    var cumCols = rows.map(function (r, i) {
      var c = el("button", "cum-col" + (r.miss ? " miss" : ""));
      c.type = "button";
      c.setAttribute("aria-label", "После серии " + seriesNo(r.s) + ": " + num(cum[i]));
      c.appendChild(el("span", "sbar-n", String(seriesNo(r.s))));
      c.addEventListener("click", function () { show(i); });
      cumBox.appendChild(c);
      return c;
    });
    cumCard.appendChild(cumBox);

    var top = 1;
    rows.forEach(function (r) { if (r.ceiling > top) top = r.ceiling; });

    var chart = el("div", "schart");
    chart.setAttribute("role", "group");
    chart.setAttribute("aria-label", "Очки по сериям");
    var detail = el("div", "schart-detail");
    var bars = [];

    function show(i) {
      bars.forEach(function (b, j) {
        b.setAttribute("aria-pressed", j === i ? "true" : "false");
        cumCols[j].setAttribute("aria-pressed", j === i ? "true" : "false");
        dots[j].classList.toggle("sel", j === i);
      });
      cumVal.textContent = num(cum[i]);
      cumVal.style.left = px(i) + "%";
      cumVal.style.top = py(cum[i]) + "%";
      detail.textContent = "";
      detail.appendChild(seriesBlock(rows[i]));
    }

    rows.forEach(function (r, i) {
      var b = el("button", "sbar" + (r.miss ? " miss" : ""));
      b.type = "button";
      b.setAttribute("aria-label", "Серия " + seriesNo(r.s) + ": " +
        num(r.score) + " из " + num(r.ceiling) + (r.miss ? ", не был" : ""));
      b.appendChild(el("span", "sbar-val", num(r.score)));
      var track = el("span", "sbar-track");
      var cap = el("span", "sbar-cap");
      cap.style.height = (r.ceiling / top * 100) + "%";
      var fill = el("span", "sbar-fill");
      fill.style.height = (Math.max(r.score, 0) / top * 100) + "%";
      track.appendChild(cap);
      track.appendChild(fill);
      b.appendChild(track);
      b.appendChild(el("span", "sbar-n", String(seriesNo(r.s))));
      b.addEventListener("click", function () { show(i); });
      bars.push(b);
      chart.appendChild(b);
    });

    card.appendChild(chart);
    card.appendChild(detail);

    var h1 = el("div", "section-head");
    h1.appendChild(el("span", "section-title", "Сумма очков"));
    wrap.appendChild(h1);
    wrap.appendChild(cumCard);
    var h2 = el("div", "section-head");
    h2.appendChild(el("span", "section-title", "По сериям"));
    wrap.appendChild(h2);
    wrap.appendChild(card);
    show(rows.length - 1);
    return wrap;
  }

  function seriesBlock(r) {
    var block = el("div", "tblock");

    var head = el("div", "dblock-head");
    var name = el("span", "dblock-name", "Серия " + seriesNo(r.s));
    name.appendChild(el("span", "dblock-date", prettyDate(r.s.date, true)));
    if (r.miss) name.appendChild(el("span", "dblock-miss", "не был"));
    head.appendChild(name);
    head.appendChild(el("span", "dblock-val",
      "задач " + r.mine + " из " + r.total + " · очков " + num(r.score) + " из " + num(r.ceiling)));
    block.appendChild(head);

    // штраф стоит среди плюсов, на месте своей задачи
    if (r.chips.length) {
      var box = el("div", "series-mini");
      r.chips.forEach(function (c) {
        var chip = el("span", "smini" + (c.fine ? " fine" : ""));
        chip.appendChild(el("b", null, c.u.id));
        chip.appendChild(document.createTextNode(c.text));
        if (c.fine) chip.appendChild(el("span", "sr-only", " — штраф"));
        box.appendChild(chip);
      });
      block.appendChild(box);
    } else {
      block.appendChild(el("div", "block-none", "ни одной"));
    }
    return block;
  }

  function statFor(keys, studentId) {
    var set = new Set(keys);
    var total = 0, got = 0, score = 0;
    UNITS.forEach(function (u) {
      if (u.sn !== null && !state.series.has(u.sn)) return;
      if (u.roster && !u.roster.has(studentId)) return;
      if (!set.has(u.leafKey) || !state.kinds.has(u.kind)) return;
      total += 1;
      if (u.solverSet.has(studentId)) { got += 1; score += u.weight; }
    });
    return { total: total, got: got, score: score };
  }

  /* Шкала набрана мелкими блоками, а не одной заливкой. Причина внешняя: в
     Samsung Internet крупная плоская заливка гаснет, а мелкая — нет; кружок
     темы 9×9 и полоска в кондуите 20×3 приходят нетронутыми, широкая полоса
     решаемости — приглушённой. Побочная польза: долю теперь видно по числу
     закрашенных блоков, а не только по цвету. */
  var METER_STEPS = 10;   // одна шкала на весь сайт: 10 квадратов — это 100%

  function meter(share, slot, small) {
    var box = el("div", "meter" + (small ? " small" : ""));
    var on = Math.round(share * METER_STEPS);
    if (share > 0 && on === 0) on = 1;   // ненулевую долю показываем всегда
    for (var i = 0; i < METER_STEPS; i++) {
      var seg = el("i");
      if (i < on) seg.style.background = "var(--s" + slot + ")";
      box.appendChild(seg);
    }
    return box;
  }

  /* Самый ценный плюс — по тому, сколько он принёс этому ученику: у гроба с
     надбавкой цена своя, и сравнивать голые веса было бы неверно. */
  function bestProblem(id) {
    var best = null;
    UNITS.forEach(function (u) {
      if (!u.solverSet.has(id)) return;
      var v = unitValue(u, id);
      if (!best || v > best.value) best = { u: u, value: v };
    });
    return best;
  }

  // ── каркас ──────────────────────────────────────────────

  var lastScene = null;

  // всё движение выключается системной настройкой — она не про красоту
  function reduced() {
    return !!(window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /* Смена экрана идёт переходом браузера: он снимает кадр «до», кадр «после» и
     проявляет один в другой. Имя открываемого ученика помечено общей меткой и
     поэтому переезжает из строки в заголовок карточки, а не мигает. Где такого
     API нет, остаётся прежнее появление классом.

     Смена отбора — не смена экрана: строки те же, у них меняются только места.
     Их доигрываем сами, переход браузера тут был бы лишним. */

  /* Указатель полосы вкладок. Он один и переезжает с вкладки на вкладку;
     положение считается по месту самой вкладки, поэтому остаётся верным при
     любой ширине экрана. Координата берётся в системе содержимого полосы, то
     есть вместе с её прокруткой, — тогда указатель едет с ней заодно. */
  var thumbReady = false;

  function moveThumb() {
    var tabs = document.querySelector(".tabs");
    if (!tabs) return;
    var active = tabs.querySelector('.tab[aria-selected="true"]');
    if (!active) return;

    var t = tabs.getBoundingClientRect();
    var a = active.getBoundingClientRect();
    var edge = parseFloat(getComputedStyle(tabs).borderLeftWidth) || 0;

    // первый раз ставим без переезда: указателю неоткуда ехать
    if (!thumbReady) tabs.classList.add("no-anim");
    tabs.style.setProperty("--thumb-x", (a.left - t.left - edge + tabs.scrollLeft) + "px");
    tabs.style.setProperty("--thumb-w", a.width + "px");
    if (!thumbReady) {
      void tabs.offsetWidth;
      tabs.classList.remove("no-anim");
      thumbReady = true;
    }

    /* Вкладок может быть больше, чем помещается: подвозим выбранную к краю,
       чтобы указатель не уезжал за пределы видимого. */
    var pad = 12;
    if (a.left < t.left + pad) {
      tabs.scrollBy({ left: a.left - t.left - pad - 8, behavior: "smooth" });
    } else if (a.right > t.right - pad) {
      tabs.scrollBy({ left: a.right - t.right + pad + 8, behavior: "smooth" });
    }
  }

  function syncTabs() {
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      t.setAttribute("aria-selected", t.dataset.view === state.view ? "true" : "false");
    });
    moveThumb();
  }


  function render() {
    /* Указатель трогается сразу, не дожидаясь содержимого: он живёт в полосе
       вкладок, а она при смене вкладки не перерисовывается вовсе. */
    syncTabs();

    var scene = state.view + "/" + (state.openStudent || "");
    var moved = scene !== lastScene;
    lastScene = scene;

    /* Экран меняется сразу, без движения — и вкладка, и карточка ученика,
       и возврат из неё. Проявление, сдвиг и переезд здесь пробовались и
       сняты: на телефоне важнее, чтобы экран появился в тот же миг. */
    if (moved) {
      window.scrollTo(0, 0);
      paint();
      return;
    }

    /* Перерисовка на месте: сменили отбор, экран тот же. Прокрутку держим —
       иначе страница прыгала к началу на каждое касание ярлыка. Высоту на это
       время придерживаем: опустевший на мгновение экран короче, и браузер
       успевал прижать прокрутку сам. */
    var main = document.getElementById("main");
    var keep = window.scrollY;
    main.style.minHeight = main.offsetHeight + "px";
    paint();
    main.style.minHeight = "";
    if (window.scrollY !== keep) window.scrollTo(0, keep);
  }

  /* Отрисовка экрана. Сама она мгновенная и собирает всё разом: появление
     навешивается снаружи, одним движением на весь #main. Поэлементного
     появления здесь нет нарочно — пока экран проявлялся по частям, было видно,
     как страница складывается, особенно на рейтинге, где строк три десятка. */
  function paint() {
    var main = document.getElementById("main");
    clear(main);
    syncTabs();

    if (state.view === "rating") {
      if (state.openStudent) viewStudentCard(main, state.openStudent);
      else viewRating(main);
    } else if (state.view === "series") viewSeries(main);
    else if (state.view === "archive") viewArchive(main);

  }

  /* Где стояли строки до перерисовки. Приём известен как FLIP: запомнить
     положение, перерисовать, сдвинуть обратно и отпустить — разница доигрывается
     сама. Без этого работа фильтра не видна: места меняются подменой кадра. */
  function setupChrome() {
    /* В шапке стоит знак, а не название: заполнять её из настроек больше нечем.
       Название с подзаголовком остались у вкладки браузера — там они и нужны,
       чтобы отличить страницу среди десятка открытых. */
    document.title = DATA.config.title + " — " + (DATA.config.subtitle || "");

    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      t.addEventListener("click", function () {
        state.view = t.dataset.view;
        state.openStudent = null;
        render();
      });
    });
  }

  /* Если страница пришла из кэша, а данные уже новее — перезагружаемся по
     адресу с новой меткой: тот же кэш по нему промахнётся и отдаст свежий HTML.
     Метка в адресе заодно защищает от петли: второй раз условие не сработает. */
  function checkStale(config) {
    var meta = document.querySelector('meta[name="build"]');
    var page = meta ? meta.content : null;
    var fresh = config.build;
    if (!page || !fresh || page === fresh) return false;
    if (new URLSearchParams(location.search).get("b") === fresh) return false;
    location.replace(location.pathname + "?b=" + fresh);
    return true;
  }

  function boot(data) {
    if (checkStale(data.config)) return;
    DATA = data;
    DATA.graves = DATA.graves || { problems: [], solved: {} };
    DATA.graves.problems = DATA.graves.problems || [];
    DATA.graves.solved = DATA.graves.solved || {};
    DATA.zachet = DATA.zachet || { parts: [] };
    DATA.zachet.parts = DATA.zachet.parts || [];
    DATA.zadachniki = DATA.zadachniki || { items: [] };
    DATA.zadachniki.items = DATA.zadachniki.items || [];
    DATA.zachetGrades = DATA.zachetGrades || null;
    DATA.notices = DATA.notices || { items: [] };
    /* Выбывшего помечают, а не стирают: в общем списке и в рейтинге его больше
       нет, но имя нужно — оно стоит в кондуитах тех серий, где он занимался. */
    NAME = {};
    GONE = {};
    DATA.students.forEach(function (st) {
      NAME[st.id] = st.name;
      if (st.out) GONE[st.id] = true;
    });
    DATA.students = DATA.students.filter(function (st) { return !st.out; });
    DATA.students.sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); });
    /* Порядок ленты — по номеру серии: он и есть её место в череде занятий.
       Дата разрешает спор, если два файла носят один номер. */
    DATA.series.sort(function (a, b) {
      return seriesNo(a) - seriesNo(b) ||
        String(a.date).localeCompare(String(b.date));
    });
    buildIndex();
    setupChrome();
    render();
  }

  function loadFromFiles() {
    var base = "data/";
    function get(path) {
      return fetch(base + path, { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error(path + ": " + r.status);
        return r.json();
      });
    }
    // гробария может не быть — это не повод не открыть сайт
    var soft = get("graves.json").catch(function () { return null; });
    /* И список серий тоже: без него страница покажет учеников и гробарий, но
       откроется. Пусть любая порча данных отнимает часть, а не всё. */
    var days = get("series/manifest.json").catch(function () { return null; });
    // файлов зачёта может не быть вовсе — это не повод не открыть сайт
    var zach = get("zachet.json").catch(function () { return { parts: [] }; });
    // задачников тоже может не быть — это не повод не открыть сайт
    var zad = get("zadachniki.json").catch(function () { return { items: [] }; });
    // оценок за зачёт нет, пока их не выставили, — тогда нет и таблицы
    var marks = get("zachet-ocenki.json").catch(function () { return null; });
    // объявлений обычно нет вовсе — нет файла, нет и плашек
    var notes = get("notices.json").catch(function () { return { items: [] }; });

    return Promise.all([
      get("config.json"), get("types.json"), get("students.json"), days, soft,
      zach, zad, marks, notes
    ]).then(function (res) {
      var files = res[3] && Array.isArray(res[3].series) ? res[3].series : [];
      /* Пропавший файл серии не должен ронять страницу целиком: раз в списке
         осталась запись без файла, показываем остальные дни, а не пустой
         экран с ошибкой. */
      return Promise.all(files.map(function (f) {
        return get("series/" + f).catch(function () { return null; });
      })).then(function (series) {
        return {
          config: res[0], types: res[1], students: res[2],
          series: series.filter(Boolean), graves: res[4], zachet: res[5],
          incompleteRating: !res[4] || !Array.isArray(res[3] && res[3].series) ||
            series.indexOf(null) !== -1,
          zadachniki: res[6], zachetGrades: res[7], notices: res[8]
        };
      });
    });
  }

  /* Отклик на касание сделан классом и анимацией, а не :active. На телефоне
     :active почти не виден: браузер придерживает его, пока не поймёт, что
     касание — не начало прокрутки, и на быстром тапе состояние успевает
     появиться и исчезнуть за несколько миллисекунд. Анимация же, раз начавшись,
     доигрывает до конца независимо от того, как долго держали палец. */
  var TAPPABLE = "button:not(.mark), .chip, a.ghost-btn, a.lik-row, a.zt-get, tr.clickable";

  function enableTapFeedback() {
    document.addEventListener("pointerdown", function (e) {
      var node = e.target.closest && e.target.closest(TAPPABLE);
      if (!node || node.disabled) return;
      node.classList.remove("tap");
      void node.offsetWidth;      // перезапуск анимации на повторном касании
      node.classList.add("tap");
    }, { passive: true });

    /* Жёлтый контур — по нажатию, а не по касанию: пока палец лежит на кнопке,
       ничего не горит; увёл палец или начал прокрутку — нажатия не было, и
       контура тоже. Слушатель стоит на перехвате, раньше обработчика самой
       кнопки: тот может перерисовать страницу, и мерить стало бы нечего. */
    document.addEventListener("click", function (e) {
      var node = e.target.closest && e.target.closest(TAPPABLE);
      if (!node || node.disabled) return;
      stroke(node);
    }, true);

    /* Знак «МЦ» при нажатии вдавливается: буквы съезжают на свою тень и
       отпружинивают. Вести ему некуда, это только отклик. */
    var mc = document.querySelector(".brand-mc");
    if (mc) {
      mc.addEventListener("click", function () {
        mc.classList.remove("press");
        void mc.offsetWidth;      // перезапуск на повторном нажатии
        mc.classList.add("press");
      });
      mc.addEventListener("animationend", function () { mc.classList.remove("press"); });
    }
  }

  /* Отклик на нажатие: контур кнопки на миг желтеет. Сама кнопка не
     двигается и не меняется — отзывается только её край.

     Жёлтый контур — отдельный элемент поверх страницы, а не часть кнопки.
     Ярлык отбора при нажатии перерисовывается вместе со всем экраном,
     и анимация на самом ярлыке обрывалась бы на первой же сотне миллисекунд;
     слою поверх страницы перерисовка не мешает, а ярлыки при ней с места
     не сходят.

     У строки рейтинга, вкладок, свёрнутого отбора и знака отклик свой. */
  var NO_STROKE = "tr, .tab, .filters-toggle, .owner-mark, .sbar, .cum-col, .card-back";

  function stroke(node) {
    /* Желтеют только маленькие кнопки. Большая строка — задачник, листок,
       раскрывающийся зачёт — целиком не отзывается: золотое кольцо встаёт
       на её круглой кнопке справа, стрелке скачивания или разворота. */
    if (node.matches(".lik-row")) {
      node = node.querySelector(".lik-get");
      if (!node) return;
    }
    if (node.matches(NO_STROKE) || reduced()) return;
    var r = node.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var cs = getComputedStyle(node);
    var fx = document.createElement("i");
    fx.className = "stroke-fx";
    // на полпикселя шире кнопки: иначе из-под золота видна кромка её обводки
    var pad = .5;
    fx.style.left = (r.left + window.scrollX - pad) + "px";
    fx.style.top = (r.top + window.scrollY - pad) + "px";
    fx.style.width = (r.width + 2 * pad) + "px";
    fx.style.height = (r.height + 2 * pad) + "px";
    fx.style.borderRadius = "calc(" + cs.borderRadius.split(" ")[0] + " + " + pad + "px)";
    fx.addEventListener("animationend", function () { fx.remove(); });
    // вкладка в фоне анимаций не играет, и событие не придёт: убираем по времени
    setTimeout(function () { fx.remove(); }, 900);
    document.body.appendChild(fx);
  }

  /* Смена темы — нажатием на знак владельца. Тему до отрисовки уже поставил
     скрипт в <head> — меткой data-theme на <html>; здесь её только меняют.
     Вспышку лучей знак играет сам, общим откликом. Нажатие запоминает
     выбор в localStorage, и дальше он важнее системы. Пока выбора нет, тема
     идёт за системой и на лету: сменилась настройка — сменилась и страница.
     Ключ с именем сайта: все сайты владельца живут на одном адресе
     conduit-admin.github.io, и localStorage у них общий — голый «theme»
     подхватил бы чужой выбор. Тот же ключ читает скрипт в <head>. */
  var THEME_KEY = "conduit-city-26:theme";

  /* site-theme:start */
  function enableThemeSwitch(selector) {
    var btn = document.querySelector(selector);
    if (!btn) return;
    var root = document.documentElement;
    var meta = document.querySelector('meta[name="theme-color"]');
    var media = window.matchMedia("(prefers-color-scheme: dark)");

    function saved() {
      try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; }
    }

    function show(theme) {
      root.setAttribute("data-theme", theme);
      if (meta) meta.content = theme === "dark" ? "#000000" : "#FFFFFF";
      btn.setAttribute("aria-pressed", String(theme === "dark"));
    }

    show(root.getAttribute("data-theme") === "dark" ? "dark" : "light");

    function reduced() {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    /* Новая тема раскрывается кругом из центра знака: браузер снимает кадр
       «до», ставит тему, и новый кадр открывается окружностью, пока не
       накроет экран. Где такого перехода нет или движение выключено
       в системе, тема меняется сразу.

       Центр и радиус считаются в координатах кадра, а не окна: на телефоне
       кадр больше окна — захватывает место под строкой адреса. Поэтому знак
       на время перехода снимается отдельным слоем: его место в кадре —
       точный центр круга, размер кадра даёт радиус. */
    var CIRCLE_MS = 550;
    var active = null;
    var wanted = root.getAttribute("data-theme");

    function switchTo(theme) {
      wanted = theme;
      // При повторном нажатии завершаем начатый круг. Даже если
      // снимок ещё не готов, его обработчик применит последний выбор.
      if (active) {
        active.skipTransition();
        show(wanted);
        return;
      }
      if (!document.startViewTransition || reduced()) { show(theme); return; }
      btn.style.viewTransitionName = "theme-origin";
      var vt = active = document.startViewTransition(function () {
        root.setAttribute("data-theme-changing", "");
        show(wanted);
      });
      vt.ready.then(function () {
        var c = circleFrom();
        var at = "px at " + c.x + "px " + c.y + "px)";
        root.animate(
          { clipPath: ["circle(0" + at, "circle(" + c.r + at] },
          { duration: CIRCLE_MS, easing: "cubic-bezier(.4, 0, .2, 1)",
            pseudoElement: "::view-transition-new(root)" });
      }).catch(function () { /* переход прерван — тема уже стоит */ });
      vt.finished.then(finish, finish);
    }

    function finish() {
      active = null;
      btn.style.viewTransitionName = "";
      root.removeAttribute("data-theme-changing");
    }

    function circleFrom() {
      var mark = getComputedStyle(root, "::view-transition-group(theme-origin)");
      var frame = getComputedStyle(root, "::view-transition-group(root)");
      var m = /matrix\(([^)]+)\)/.exec(mark.transform);
      var w = parseFloat(mark.width), h = parseFloat(mark.height);
      var W = parseFloat(frame.width), H = parseFloat(frame.height);
      var x, y;
      if (m && w && h) {
        var p = m[1].split(",");
        x = parseFloat(p[4]) + w / 2;
        y = parseFloat(p[5]) + h / 2;
      } else {
        var b = btn.getBoundingClientRect();
        x = b.left + b.width / 2;
        y = b.top + b.height / 2;
      }
      if (!W || !H) {
        W = window.innerWidth;
        H = Math.max(window.innerHeight, screen.height || 0);
      }
      var r = Math.hypot(Math.max(x, W - x), Math.max(y, H - y));
      return { x: x, y: y, r: Math.ceil(r) + 2 };
    }

    btn.addEventListener("click", function () {
      var next = wanted === "dark" ? "light" : "dark";
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
      switchTo(next);
    });

    function follow(e) {
      var s = saved();
      if (s === "light" || s === "dark") return;
      wanted = e.matches ? "dark" : "light";
      show(wanted);
    }
    if (media.addEventListener) media.addEventListener("change", follow);
    else if (media.addListener) media.addListener(follow);
  }
  /* site-theme:end */

  document.addEventListener("DOMContentLoaded", function () {
    enableTapFeedback();
    enableThemeSwitch(".owner-mark");
    // при повороте экрана вкладки меняют ширину, указатель должен успеть за ними
    window.addEventListener("resize", moveThumb);
    loadFromFiles().then(boot).catch(function (err) {
      var main = document.getElementById("main");
      clear(main);
      var box = el("div", "card");
      box.appendChild(el("div", "section-title", "Не удалось загрузить данные"));
      box.appendChild(el("div", "tile-note", String(err.message || err)));
      main.appendChild(box);
    });
  });
})();
