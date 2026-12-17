(() => {
  "use strict";

  const root = typeof window !== "undefined" ? window : self;
  const HAS_DOM = typeof document !== "undefined";

  root.AdduCompanion = root.AdduCompanion || {};
  if (root.AdduCompanion.__storageLoaded) return;
  root.AdduCompanion.__storageLoaded = true;

  const DAY_ORDER = ["M", "T", "W", "Th", "F", "Sa"];
  const DAY_ORDER_ALL = [...DAY_ORDER, "Su"];
  const DAY_NAMES = {
    M: "Monday",
    T: "Tuesday",
    W: "Wednesday",
    Th: "Thursday",
    F: "Friday",
    Sa: "Saturday",
    Su: "Sunday",
  };

  const BUILDINGS = {
    F: "Finster Hall",
    M: "Martin Hall",
    J: "Jubilee Hall",
    D: "Dotterweich Hall",
    B: "Bellarmine Hall",
    C: "Canisius Hall",
    W: "Martinez Sports Complex",
    G: "Gisbert Hall",
    R: "Ricci Hall",
    T: "Thibault Hall",
    GYM: "Gymnasium",
    AUD: "Auditorium",
    LAB: "Laboratory",
    CL: "Computer Laboratory",
    AVR: "Audio-Visual Room",
  };

  const CATALOG_STORAGE_KEY = "addu_full_catalog";
  const CATALOG_META_STORAGE_KEY = "addu_catalog_meta";
  const CATALOG_WORKER_BASE = "https://knightkit-catalog-proxy.deviouslycalamitous.workers.dev";
  const WORKER_MESSAGE = "addu_worker_fetch";
  const WORKER_TIMEOUT_MS = 20000;
  const SIS_HOST = "sis.addu.edu.ph";
  const SIS_SEARCH_ENDPOINT = `https://${SIS_HOST}/search_subjects`;
  const SIS_TIMEOUT_MS = 10000;
  const SIS_TOKEN_TTL_MS = 5 * 60 * 1000;
  const CATALOG_TTL_MS = 30 * 60 * 1000;
  const CATALOG_RETRY_MS = 5 * 60 * 1000;
  const THEME_STORAGE_KEY = "addu_ext_theme";
  const EXT_UI = "#addu-tf-panel, .addu-tf-modal-backdrop";

  const clean = (str) => String(str ?? "").replace(/\s+/g, " ").trim();
  const stripStars = (str) => clean(String(str ?? "").replace(/\*/g, ""));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const pad2 = (n) => String(n).padStart(2, "0");
  const nonEmpty = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => clean(v)));

  const HTML_ESCAPES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

  const escapeAttr = (value) =>
    escapeHtml(value)
      .replace(/`/g, "&#96;")
      .replace(/\r?\n|\r/g, "&#10;");

  const escapeRegex = (value) => String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const SUBJECT_CODE_RE =
    /^(?!(?:SEM|SEMESTER|YR|SY|YEAR|TERM)\b)[A-Z]{2,8}(?:\s+[A-Z]{1,4})?\s*-?\s*\d{1,4}(?:\.\d+)?(?:\s?[A-Z]{1,2})?\s?[*+]?$/i;

  const NUMERIC_SUBJECT_RE = /^\d{4}$/;

  function isSubjectCode(value, { allowNumericOnly = false } = {}) {
    const text = clean(value);
    if (SUBJECT_CODE_RE.test(text)) return true;
    return allowNumericOnly && NUMERIC_SUBJECT_RE.test(text);
  }

  const subjectKey = (value) =>
    clean(value)
      .toUpperCase()
      .replace(/[\s-]+/g, "")
      .replace(/[*+]+$/, "");

  function toNumber(value, fallback = 0) {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    const n = parseFloat(String(value ?? "").replace(/[^0-9.+-]/g, ""));
    return Number.isFinite(n) ? n : fallback;
  }

  function stableHash(str) {
    let h = 5381;
    const s = String(str ?? "");
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  function formatManilaDateTime(value) {
    if (value === null || value === undefined || value === "") return "";
    const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(String(value));
    if (!Number.isFinite(ms)) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(ms));
    } catch {
      return "";
    }
  }

  function manilaClock(ms = Date.now()) {
    const d = new Date(ms + 8 * 3600 * 1000);
    const dayIdx = d.getUTCDay();
    const secondsOfDay = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    return {
      dayIdx,
      dayCode: ["Su", "M", "T", "W", "Th", "F", "Sa"][dayIdx],
      secondsOfDay,
      minutes: Math.floor(secondsOfDay / 60),
      dateKey: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    };
  }

  function csvCell(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
    let s = String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  const csvRow = (cells) => (cells || []).map(csvCell).join(",");

  function downloadBlob(content, filename, mimeType = "text/plain;charset=utf-8") {
    let blob;
    if (content instanceof Blob) {
      blob = content;
    } else if (content instanceof ArrayBuffer || ArrayBuffer.isView(content)) {
      blob = new Blob([content], { type: mimeType });
    } else {
      let text = typeof content === "string" ? content : String(content ?? "");
      if (/csv/i.test(mimeType) && !text.startsWith("\uFEFF")) text = `\uFEFF${text}`;
      blob = new Blob([text], { type: mimeType });
    }

    const safeName = String(filename || "download").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    a.rel = "noopener";
    a.style.display = "none";
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 10000);
    return true;
  }

  const warned = new Set();
  function warnOnce(tag, err) {
    if (warned.has(tag)) return;
    warned.add(tag);
    console.warn(`[AdDU Storage] ${tag}:`, err);
  }

  const isInvalidationError = (err) =>
    /context invalidated/i.test(String(err?.message ?? err ?? ""));

  function isAlive() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function storageArea() {
    try {
      return isAlive() ? chrome.storage?.local || null : null;
    } catch {
      return null;
    }
  }

  const STORAGE_CALL_TIMEOUT_MS = 15000;

  function runStorage(method, arg, onOk, fallback) {
    return new Promise((resolve) => {
      const area = storageArea();
      if (!area) {
        resolve(fallback);
        return;
      }

      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => done(fallback), STORAGE_CALL_TIMEOUT_MS);

      try {
        area[method](arg, (res) => {
          let err = null;
          try {
            err = chrome.runtime.lastError;
          } catch {
            err = { message: "Extension context invalidated." };
          }
          if (err) {
            if (!isInvalidationError(err)) warnOnce(`${method} failed`, err.message || err);
            done(fallback);
            return;
          }
          done(onOk(res));
        });
      } catch (err) {
        if (!isInvalidationError(err)) warnOnce(`${method} threw`, err);
        done(fallback);
      }
    });
  }

  const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  const Storage = {
    get(key, fallback = null) {
      return runStorage(
        "get",
        [key],
        (res) => (res && res[key] !== undefined ? res[key] : fallback),
        fallback
      );
    },

    set(key, value) {
      return runStorage("set", { [key]: value }, () => true, false);
    },

    onChanged(callback, options = {}) {
      const noop = () => {};
      if (typeof callback !== "function" || !isAlive()) return noop;

      const wanted = options.keys ? new Set([].concat(options.keys)) : null;
      const areaName = options.area || "local";

      const listener = (changes, changedArea) => {
        if (changedArea !== areaName || !changes) return;
        let subset = changes;
        if (wanted) {
          subset = {};
          let any = false;
          for (const k of Object.keys(changes)) {
            if (wanted.has(k)) {
              subset[k] = changes[k];
              any = true;
            }
          }
          if (!any) return;
        }
        try {
          callback(subset, changedArea);
        } catch (err) {
          console.warn("[AdDU Storage] onChanged callback failed:", err);
        }
      };

      try {
        chrome.storage.onChanged.addListener(listener);
      } catch (err) {
        if (!isInvalidationError(err)) warnOnce("onChanged.addListener", err);
        return noop;
      }

      return () => {
        try {
          chrome.storage.onChanged.removeListener(listener);
        } catch {}
      };
    },
  };

  function parseTimeToken(token) {
    const m = String(token || "").trim().match(/^(\d{1,2}):(\d{2})\s*([AP])M?$/i);
    if (!m) return null;
    let hours = parseInt(m[1], 10);
    const mins = parseInt(m[2], 10);
    if (hours < 1 || hours > 12 || mins > 59) return null;
    const period = m[3].toUpperCase();
    if (period === "P" && hours !== 12) hours += 12;
    if (period === "A" && hours === 12) hours = 0;
    return hours * 60 + mins;
  }

  function formatMins(totalMins) {
    const h24 = Math.floor(totalMins / 60);
    const m = String(totalMins % 60).padStart(2, "0");
    const suffix = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${m} ${suffix}`;
  }

  const DAY_TOKEN_LOOKUP = {
    m: "M",
    mon: "M",
    t: "T",
    tue: "T",
    tues: "T",
    w: "W",
    wed: "W",
    th: "Th",
    thu: "Th",
    thur: "Th",
    thurs: "Th",
    f: "F",
    fri: "F",
    sa: "Sa",
    s: "Sa",
    sat: "Sa",
    su: "Su",
    sun: "Su",
  };

  function normalizeDayToken(d) {
    const low = String(d || "").trim().toLowerCase();
    return Object.hasOwn(DAY_TOKEN_LOOKUP, low) ? DAY_TOKEN_LOOKUP[low] : "";
  }

  const DAY_TOKEN_RE = /^(?:M|Th|T|W|F|Sa|Su|S)+$/i;

  function isDayToken(rawTok) {
    if (/\d/.test(String(rawTok || ""))) return false;
    const tok = String(rawTok || "").replace(/[^A-Za-z]/g, "");
    if (!tok) return false;
    if (tok.length >= 3 && normalizeDayToken(tok)) return true;
    return DAY_TOKEN_RE.test(tok);
  }

  function parseDays(dayStr) {
    const days = [];

    for (const rawTok of clean(dayStr).split(/\s+/)) {
      if (/\d/.test(rawTok)) continue;
      const tok = rawTok.replace(/[^A-Za-z]/g, "");
      if (!tok) continue;

      if (tok.length >= 3) {
        const named = normalizeDayToken(tok);
        if (named) {
          days.push(named);
          continue;
        }
      }

      if (!DAY_TOKEN_RE.test(tok)) continue;

      let i = 0;
      while (i < tok.length) {
        const two = tok.slice(i, i + 2).toLowerCase();
        if (two === "th" || two === "sa" || two === "su") {
          days.push(two[0].toUpperCase() + two[1]);
          i += 2;
          continue;
        }
        const one = tok[i].toUpperCase();
        if (one === "S") days.push("Sa");
        else if ("MTWF".includes(one)) days.push(one);
        i += 1;
      }
    }

    return DAY_ORDER_ALL.filter((d) => days.includes(d));
  }

  function resolveBuilding(room) {
    const norm = String(room ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!norm || norm === "TBA") return { code: "", name: norm };
    const prefix = (norm.match(/^[A-Z]+/) || [""])[0];
    if (!prefix) return { code: "", name: String(room ?? "") };
    return { code: prefix, name: BUILDINGS[prefix] || prefix };
  }

  function extractRoom(segmentWithoutTime) {
    const cleanedSeg = clean(segmentWithoutTime).toUpperCase();
    if (!cleanedSeg) return "";

    const namedRoom = cleanedSeg.match(/\b((?:CL|LAB|AVR|GYM|AUD|RM)\s*-?\s*\d{1,3}[A-Z]?)\b/);
    if (namedRoom) return namedRoom[1].replace(/[\s-]+/g, "");

    const tokens = cleanedSeg.split(/\s+/);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tok = tokens[i].replace(/[^A-Z0-9-]/g, "");
      if (!tok || DAY_TOKEN_RE.test(tok)) continue;
      if (/^[A-Z]{1,6}-?\d{1,4}[A-Z]?$/.test(tok) || tok === "TBA") {
        return tok.replace(/-/g, "");
      }
    }
    return "";
  }

  const TIME_PART = "\\d{1,2}:\\d{2}\\s*[AP]M?";
  const TIME_RE = new RegExp(`(${TIME_PART})\\s*[-\u2013\u2014]\\s*(${TIME_PART})`, "i");
  const TIME_RE_G = new RegExp(TIME_RE.source, "gi");

  function splitMultiTimeSegment(seg) {
    const matches = [...seg.matchAll(TIME_RE_G)];
    if (matches.length < 2) return [seg];

    const out = [];
    let carry = seg.slice(0, matches[0].index);

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const end = m.index + m[0].length;
      const hasNext = i + 1 < matches.length;
      const between = seg.slice(end, hasNext ? matches[i + 1].index : seg.length);
      const tokens = clean(between).split(" ").filter(Boolean);

      const nextDays = [];
      if (hasNext) {
        while (tokens.length && isDayToken(tokens[tokens.length - 1])) {
          nextDays.unshift(tokens.pop());
        }
      }

      out.push(clean(`${carry} ${m[0]} ${tokens.join(" ")}`));
      carry = nextDays.join(" ");
    }
    return out;
  }

  function splitScheduleSegments(raw) {
    const starParts = String(raw)
      .split(/\*/)
      .map((s) => clean(s))
      .filter(Boolean);

    const segments = [];

    for (const part of starParts) {
      const pieces = part.split(/\s*[\/;]\s*/).map(clean).filter(Boolean);
      const merged = [];
      let buffer = "";

      for (const piece of pieces) {
        if (TIME_RE.test(piece)) {
          merged.push(clean(`${buffer} ${piece}`));
          buffer = "";
        } else {
          buffer = clean(`${buffer} ${piece}`);
        }
      }
      if (buffer && merged.length) merged[merged.length - 1] = clean(`${merged[merged.length - 1]} ${buffer}`);

      for (const seg of merged) segments.push(...splitMultiTimeSegment(seg));
    }

    return segments;
  }

  function parseScheduleSlots(rawSchedule) {
    const raw = String(rawSchedule ?? "").trim();
    if (!raw) return [];

    const slots = [];

    for (const seg of splitScheduleSegments(raw)) {
      const timeMatch = seg.match(TIME_RE);
      if (!timeMatch) continue;

      const startMins = parseTimeToken(timeMatch[1]);
      const endMins = parseTimeToken(timeMatch[2]);
      if (startMins === null || endMins === null || endMins <= startMins) continue;

      const remainder = clean(seg.replace(TIME_RE, " "));
      const room = extractRoom(remainder);
      const days = parseDays(remainder);
      const bldg = resolveBuilding(room);

      for (const day of days) {
        slots.push({
          day,
          days: [day],
          startMins,
          endMins,
          startLabel: formatMins(startMins),
          endLabel: formatMins(endMins),
          timeLabel: `${formatMins(startMins)}\u2013${formatMins(endMins)}`,
          room,
          buildingCode: bldg.code,
          buildingName: bldg.name || room,
        });
      }
    }

    return slots;
  }

  function summarizeSlots(slots) {
    const groups = new Map();
    for (const s of slots || []) {
      const key = s.timeLabel || `${formatMins(s.startMins)}\u2013${formatMins(s.endMins)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s.day);
    }
    return [...groups.entries()]
      .map(([label, days]) => `${DAY_ORDER_ALL.filter((d) => days.includes(d)).join("")} ${label}`.trim())
      .join("; ");
  }

  const TITLE_SUBJECT_CODE_RE = /\b([A-Z]{2,8}(?:[\s-]+[A-Z]{1,3})?)[\s-]*(\d{3,4}(?:\.\d+)?[A-Z]?)(?![\w]|\.\d)/g;
  const CLASS_CODE_RE = /\b\d{1,2}-\d{3,4}\b/g;
  const TERM_TAIL_RE =
    /[\s,;:\u2013\u2014-]*\b(?:(?:1st|2nd|3rd|first|second|third)\s+sem(?:ester)?|summer|mid-?year|intersession)\b(?=.*\b20\d{2}\b).*$/i;
  const SCHOOL_YEAR_TAIL_RE = /[\s,;:\u2013\u2014-]*\b(?:s\.?y\.?\s*|a\.?y\.?\s*)?20\d{2}\s*-\s*20\d{2}\b.*$/i;
  const TERM_ORDINALS = { "1st": 1, first: 1, "2nd": 2, second: 2, "3rd": 3, third: 3 };
  const NAME_STOPWORDS = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "the", "to", "with"]);

  function parseTermInfo(text, { loose = false } = {}) {
    const t = clean(text).toLowerCase();
    if (!t) return null;

    let sy = null;
    let sem = null;

    const range = t.match(/\b(20\d{2})\s*-\s*20\d{2}\b/);
    if (range) {
      sy = Number(range[1]);
    } else {
      const compact = t.match(/\b(20\d{2})\s*-\s*([1-3])(?!\d)/);
      if (compact) {
        sy = Number(compact[1]);
        sem = Number(compact[2]);
      }
    }

    if (sem === null) {
      const named = t.match(/\b(1st|first|2nd|second|3rd|third)\s*(?:sem(?:ester)?|term)\b/);
      const numbered = t.match(/\bsem(?:ester)?\.?\s*:?\s*([1-3])(?!\d)/);
      const seasonal = sy !== null && /\b(?:summer|mid-?year|intersession)\b/.test(t);
      const bare = loose ? t.match(/^\s*(1st|first|2nd|second|3rd|third|[1-3])(?![\w])/) : null;

      if (named) sem = TERM_ORDINALS[named[1]];
      else if (numbered) sem = Number(numbered[1]);
      else if (seasonal) sem = 3;
      else if (bare) sem = TERM_ORDINALS[bare[1]] || Number(bare[1]);
    }

    return sy !== null || sem !== null ? { sy, sem } : null;
  }

  const termsConflict = (a, b) =>
    Boolean(a && b) && Boolean((a.sy && b.sy && a.sy !== b.sy) || (a.sem && b.sem && a.sem !== b.sem));

  function courseTermRank(title) {
    const term = parseTermInfo(title);
    return term ? (term.sy || 0) * 10 + (term.sem || 0) : 0;
  }

  function normalizeCourseTitle(raw, { stripCodes = false } = {}) {
    let t = String(raw ?? "")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/^\s*\d{4}-\d\s*-\s*/, " ");
    if (stripCodes) {
      t = t
        .replace(TERM_TAIL_RE, " ")
        .replace(SCHOOL_YEAR_TAIL_RE, " ")
        .replace(TITLE_SUBJECT_CODE_RE, " ")
        .replace(CLASS_CODE_RE, " ");
    }
    return t
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  const nameTokens = (raw, options) =>
    normalizeCourseTitle(raw, options)
      .split(" ")
      .filter((w) => w && !NAME_STOPWORDS.has(w));

  const tokensMatch = (a, b) => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));

  const ROMAN_LEVELS = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9" };

  const levelOf = (word) => (/^\d+$/.test(word) ? String(Number(word)) : ROMAN_LEVELS[word] || "");

  const foldRomanLevels = (name) =>
    name
      .split(" ")
      .map((w, i, all) =>
        i > 0 && Object.hasOwn(ROMAN_LEVELS, w) && (w.length > 1 || i === all.length - 1) ? ROMAN_LEVELS[w] : w
      )
      .join(" ");

  function levelsClash(a, b) {
    const levelsA = new Set(a.map(levelOf).filter(Boolean));
    const levelsB = new Set(b.map(levelOf).filter(Boolean));
    if (!levelsA.size || !levelsB.size) return false;
    return ![...levelsA].some((level) => levelsB.has(level));
  }

  function courseNamesAgree(sisTitle, daiglerTitle) {
    const a = nameTokens(sisTitle);
    const b = nameTokens(daiglerTitle, { stripCodes: true });
    if (!a.length || !b.length) return true;

    const spent = new Set();
    let shared = 0;
    for (const word of a) {
      const hit = b.findIndex((other, i) => !spent.has(i) && tokensMatch(word, other));
      if (hit !== -1) {
        spent.add(hit);
        shared++;
      }
    }
    if (shared / (a.length + b.length - shared) < 0.5) return false;
    return !levelsClash(a, b);
  }

  function matchCourseTitle(daiglerTitle, cls) {
    const none = { match: false, via: "" };
    const title = clean(daiglerTitle);
    if (!title || !cls) return none;

    const daiglerTerm = parseTermInfo(title);
    const sisTerm = parseTermInfo(cls.term, { loose: true });
    if (termsConflict(sisTerm, daiglerTerm)) return none;

    const upper = title.toUpperCase();
    const scan = upper.replace(TERM_TAIL_RE, " ").replace(SCHOOL_YEAR_TAIL_RE, " ");
    const sisTitle = clean(cls.title || cls.description);
    const subject = subjectKey(cls.subject);

    const classCode = clean(cls.classCode || cls.code);
    if (classCode && new RegExp(`\\b${escapeRegex(classCode)}\\b`, "i").test(upper)) {
      if (courseNamesAgree(sisTitle, title)) return { match: true, via: "code" };
    }

    const parts = subject.match(/^([A-Z]+)(\d+(?:\.\d+)?[A-Z]?)$/);
    if (parts) {
      const letters = parts[1].split("").map(escapeRegex).join("\\s*");
      const re = new RegExp(`\\b${letters}[\\s-]*${escapeRegex(parts[2])}(?![A-Za-z0-9_]|\\.\\d)`, "i");
      if (re.test(scan)) return { match: true, via: "subject" };
    } else if (subject.length >= 4 && new RegExp(`\\b${escapeRegex(subject)}\\b`, "i").test(scan)) {
      return { match: true, via: "subject" };
    }

    for (const m of scan.matchAll(TITLE_SUBJECT_CODE_RE)) {
      if (`${m[1]}${m[2]}`.replace(/[\s-]+/g, "") !== subject) return none;
    }

    const sisName = normalizeCourseTitle(sisTitle);
    const daiglerName = normalizeCourseTitle(title, { stripCodes: true });
    if (sisName && daiglerName && foldRomanLevels(sisName) === foldRomanLevels(daiglerName)) {
      return { match: true, via: "title" };
    }

    return none;
  }

  const pickFirst = (...vals) => {
    for (const v of vals) {
      const s = clean(v);
      if (s) return s;
    }
    return "";
  };

  function normalizeSavedClass(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return null;
    const storedSlots = (Array.isArray(c.slots) ? c.slots : []).flatMap((slot) => {
      if (!isPlainObject(slot)) return [];
      const startMins = slot.startMins;
      const endMins = slot.endMins;
      if (
        !Number.isInteger(startMins) ||
        !Number.isInteger(endMins) ||
        startMins < 0 ||
        endMins > 1440 ||
        endMins <= startMins
      ) return [];

      const rawDays = Array.isArray(slot.days) && slot.days.length ? slot.days : [slot.day];
      return [...new Set(rawDays.map(normalizeDayToken).filter(Boolean))].map((day) => ({
        ...slot,
        day,
        days: [day],
        startMins,
        endMins,
      }));
    });
    const slots = storedSlots.length ? storedSlots : parseScheduleSlots(c.schedule || c.time || "");

    const instructor = pickFirst(c.instructor, c.teacher, c.professor);
    const rooms = [...new Set(slots.map((s) => s.room).filter(Boolean))];
    const days = DAY_ORDER_ALL.filter((d) => slots.some((s) => s.day === d));
    const subject = pickFirst(c.subject, c.code);

    return {
      ...c,
      subject,
      code: pickFirst(c.code, c.classCode),
      rowKey: clean(c.rowKey),
      title: pickFirst(c.title, c.description),
      instructor,
      teacher: pickFirst(c.teacher, instructor),
      room: pickFirst(c.room, rooms.join(" / ")),
      time: pickFirst(c.time, summarizeSlots(slots), stripStars(c.schedule)),
      days: Array.isArray(c.days) && c.days.length ? c.days : days,
      slots,
    };
  }

  function normalizeSavedSchedule(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    const meta = isPlainObject(data.meta) ? data.meta : {};
    const studentName = pickFirst(data.studentName, meta.studentName, meta.name);
    const course = pickFirst(data.course, meta.course, meta.program);
    const term = pickFirst(data.term, meta.term, meta.semester, data.semester);
    const section = pickFirst(data.section, meta.section);
    const year = pickFirst(data.year, meta.year);
    const idNo = pickFirst(data.idNo, meta.idNo);

    const outMeta = { ...meta };
    if (!outMeta.name && studentName) outMeta.name = studentName;
    if (!outMeta.course && course) outMeta.course = course;
    if (!outMeta.semester && term) outMeta.semester = term;
    if (!outMeta.section && section) outMeta.section = section;
    if (!outMeta.year && year) outMeta.year = year;
    if (!outMeta.idNo && idNo) outMeta.idNo = idNo;

    return {
      ...data,
      savedAt: Number(data.savedAt) || 0,
      studentName,
      course,
      term,
      semester: pickFirst(meta.semester, data.semester, term),
      section,
      year,
      idNo,
      meta: outMeta,
      classes: (Array.isArray(data.classes) ? data.classes : [])
        .map(normalizeSavedClass)
        .filter(Boolean),
    };
  }

  function toDueMs(v) {
    if (v === null || v === undefined || v === "") return null;
    if (v instanceof Date) {
      const t = v.getTime();
      return Number.isFinite(t) ? t : null;
    }
    if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v).trim())) {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return null;
      return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    }
    const ms = Date.parse(String(v));
    return Number.isFinite(ms) ? ms : null;
  }

  function normalizeDeadline(item) {
    if (!item || typeof item !== "object") return null;

    const title = clean(item.title ?? item.name ?? item.text ?? item.label ?? "");
    const course = clean(item.course ?? item.courseName ?? item.courseCode ?? item.subject ?? "");
    const dueMs = toDueMs(
      item.dueMs ?? item.due ?? item.dueDate ?? item.timestamp ?? item.date ?? item.deadline
    );

    let url = clean(item.url ?? item.href ?? item.link ?? "");
    if (!/^https?:\/\//i.test(url)) url = "";

    if (!title && !dueMs && !url) return null;

    const completed =
      item.completed === true ||
      item.done === true ||
      item.isCompleted === true ||
      /^(?:completed|done)$/i.test(String(item.status || ""));

    const id =
      clean(item.id ?? item.eventId ?? item.eventid ?? "") ||
      `dl_${stableHash([course, title, dueMs ?? ""].join("|"))}`;

    return {
      id,
      course,
      title: title || "Untitled",
      dueMs,
      dueLabel: clean(item.dueLabel ?? "") || (dueMs ? formatManilaDateTime(dueMs) : ""),
      url,
      completed,
    };
  }

  function normalizeDeadlines(list) {
    const seen = new Set();
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const d = normalizeDeadline(raw);
      if (!d || seen.has(d.id)) continue;
      seen.add(d.id);
      out.push(d);
    }
    return out.sort((a, b) => (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity));
  }

  const emptyCatalog = () => ({ source: "none", loadedAt: 0, count: 0, subjects: [], offerings: [] });

  function normalizeOffering(raw) {
    const parsedFromString = parseScheduleSlots(raw.schedule || "");
    let sessions = [];

    if (parsedFromString.length > 0) {
      sessions = parsedFromString;
    } else if (Array.isArray(raw.sessions)) {
      sessions = raw.sessions
        .map((s) => {
          const day = normalizeDayToken(s.day);
          if (
            !day ||
            !Number.isInteger(s.startMins) ||
            !Number.isInteger(s.endMins) ||
            s.startMins < 0 ||
            s.endMins > 1440 ||
            s.endMins <= s.startMins
          ) {
            return null;
          }
          const room = clean(s.room || "").toUpperCase().replace(/[\s-]+/g, "");
          const bldg = resolveBuilding(room);
          return {
            day,
            days: [day],
            startMins: s.startMins,
            endMins: s.endMins,
            startLabel: s.startLabel || formatMins(s.startMins),
            endLabel: s.endLabel || formatMins(s.endMins),
            timeLabel: `${s.startLabel || formatMins(s.startMins)}\u2013${s.endLabel || formatMins(s.endMins)}`,
            room,
            buildingCode: bldg.code,
            buildingName: bldg.name || room,
          };
        })
        .filter(Boolean);
    }

    const sectionList = String(raw.sections || "")
      .split(",")
      .map((s) => clean(s))
      .filter(Boolean);

    const unitsRaw = clean(raw.units);

    return {
      code: clean(raw.code),
      subject: clean(raw.subject),
      description: clean(raw.description),
      schedule: clean(raw.schedule),
      teacher: clean(raw.teacher) || "TBA",
      sections: clean(raw.sections),
      sectionList,
      units: unitsRaw,
      department: /^[A-Za-z]+$/.test(unitsRaw) ? unitsRaw.toUpperCase() : clean(raw.department),
      sessions,
    };
  }

  const catalogVersion = (obj) =>
    clean(obj?.updatedAt || obj?.generatedAt || obj?.harvestedAt || "");

  const hasValidOfferings = (obj) =>
    Boolean(obj && Array.isArray(obj.offerings) && obj.offerings.length > 0);

  function buildCatalog(json, source = "knightkit-catalog-proxy") {
    const offerings = json.offerings.filter(isPlainObject).map(normalizeOffering);
    const version = catalogVersion(json) || null;
    return {
      source,
      loadedAt: Date.now(),
      updatedAt: version,
      generatedAt: version,
      count: offerings.length,
      subjects: [...new Set(offerings.map((o) => clean(o.subject).toUpperCase()).filter(Boolean))].sort(),
      offerings,
    };
  }

  function toBase64Utf8(text) {
    const bytes = new TextEncoder().encode(text);
    const CHUNK = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }

  const onSisHost = () => HAS_DOM && window.location.hostname === SIS_HOST;
  const SIS_LOGIN_PATH_RE = /\/(?:user\/(?:login|logout|password)|login|logout)(?:[\/?#]|$)/i;
  const SIS_CLASS_CODE_RE = /^\d{1,2}-\d{3,4}$/;
  const SIS_COLUMN_FALLBACK = { code: 0, subject: 1, description: -1, schedule: 8, teacher: 9, sections: -1 };

  async function sisRequest(init = {}) {
    const res = await fetch(SIS_SEARCH_ENDPOINT, {
      ...init,
      credentials: "include",
      signal: AbortSignal.timeout(SIS_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`SIS answered HTTP ${res.status}.`);
    if (SIS_LOGIN_PATH_RE.test(new URL(res.url).pathname)) throw new Error("SIS session expired. Sign in again.");
    return new DOMParser().parseFromString(await res.text(), "text/html");
  }

  let sisTokens = null;

  async function readSisTokens(reuse) {
    if (reuse && sisTokens && Date.now() - sisTokens.at < SIS_TOKEN_TTL_MS) return { ...sisTokens, reused: true };
    const doc = await sisRequest();
    const buildId = doc.querySelector('input[name="form_build_id"]')?.value;
    const token = doc.querySelector('input[name="form_token"]')?.value;
    if (!buildId || !token) {
      sisTokens = null;
      throw new Error("SIS search form unavailable. Sign in to SIS.");
    }
    sisTokens = { buildId, token, at: Date.now() };
    return { ...sisTokens, reused: false };
  }

  function parseSisResults(doc) {
    const rows = [];
    let cols = null;
    let found = false;

    for (const tr of doc.querySelectorAll("table tr")) {
      if (tr.querySelector("table")) continue;
      const cells = [...tr.children]
        .filter((el) => el.tagName === "TD" || el.tagName === "TH")
        .map((el) => clean(el.textContent));
      if (cells.length < 4) continue;

      const heads = cells.map((c) => c.toUpperCase());
      if (heads.some((h) => /SCHED/.test(h)) && heads.some((h) => /INSTRUCTOR|TEACHER|PROFESSOR/.test(h))) {
        const col = (re, fallback) => {
          const idx = heads.findIndex((h) => re.test(h));
          return idx === -1 ? fallback : idx;
        };
        cols = {
          code: col(/CLASS\s*(?:CODE|NO)/, SIS_COLUMN_FALLBACK.code),
          subject: col(/^SUBJ/, SIS_COLUMN_FALLBACK.subject),
          description: col(/DESC|TITLE/, SIS_COLUMN_FALLBACK.description),
          schedule: col(/SCHED/, SIS_COLUMN_FALLBACK.schedule),
          teacher: col(/INSTRUCTOR|TEACHER|PROFESSOR/, SIS_COLUMN_FALLBACK.teacher),
          sections: col(/^SECTION/, SIS_COLUMN_FALLBACK.sections),
        };
        found = true;
        continue;
      }

      const c = cols || SIS_COLUMN_FALLBACK;
      if (cells.length <= Math.max(c.code, c.subject, c.schedule, c.teacher)) continue;
      if (!SIS_CLASS_CODE_RE.test(cells[c.code])) continue;

      found = true;
      rows.push({
        code: cells[c.code],
        subject: cells[c.subject],
        description: c.description >= 0 ? cells[c.description] || "" : "",
        schedule: cells[c.schedule] || "",
        teacher: cells[c.teacher] || "",
        sections: c.sections >= 0 ? cells[c.sections] || "" : "",
      });
    }

    return { rows, found };
  }

  const postSisSearch = async (query, tokens) =>
    parseSisResults(
      await sisRequest({
        method: "POST",
        body: new URLSearchParams({
          classcode: query,
          op: "Search",
          form_build_id: tokens.buildId,
          form_token: tokens.token,
          form_id: "inquiry_form",
        }),
      })
    );

  async function searchSisSubjects(term) {
    const query = clean(term);
    if (!query || !onSisHost()) return [];

    let tokens = await readSisTokens(true);
    let result = await postSisSearch(query, tokens);
    if (!result.found && tokens.reused) {
      tokens = await readSisTokens(false);
      result = await postSisSearch(query, tokens);
    }
    return result.rows;
  }

  async function solveSisChallenge(classCode) {
    const target = clean(classCode).toUpperCase();
    const row = (await searchSisSubjects(classCode)).find((r) => r.code.toUpperCase() === target);
    return row
      ? { code: row.code, subject: row.subject, schedule: row.schedule, teacher: row.teacher || "TBA" }
      : null;
  }

  let catalogPromise = null;

  const CATALOG_META_DEFAULT = { etag: null, lastChecked: 0, failedAt: 0, lastError: "" };
  const readCatalogMeta = async () => ({ ...CATALOG_META_DEFAULT, ...(await Storage.get(CATALOG_META_STORAGE_KEY, null)) });
  const writeCatalogMeta = (meta, patch) => Storage.set(CATALOG_META_STORAGE_KEY, { ...meta, ...patch });

  // Content scripts run under the page's CORS rules, so the extension's background worker makes
  // the request. Only when that worker is unreachable does the caller try the network itself.
  async function workerRequest(path, headers = {}) {
    const url = `${CATALOG_WORKER_BASE}${path}`;
    let reply = null;
    try {
      reply = await chrome.runtime.sendMessage({ type: WORKER_MESSAGE, url, headers });
    } catch {}
    if (Number.isInteger(reply?.status)) return reply;
    if (reply?.error) throw new Error(reply.error);

    const res = await fetch(url, { headers, signal: AbortSignal.timeout(WORKER_TIMEOUT_MS) });
    return { status: res.status, etag: res.headers.get("ETag") || "", text: res.status === 304 ? "" : await res.text() };
  }

  async function requestCatalog(etag) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const challenge = await workerRequest("/challenge");
      if (challenge.status !== 200) throw new Error(`HTTP ${challenge.status} fetching SIS challenge`);

      const { code, token } = JSON.parse(challenge.text);
      if (!code || !token) throw new Error("Malformed SIS challenge payload.");

      const proof = await solveSisChallenge(code);
      if (!proof) continue;

      const headers = {
        "X-Challenge-Token": token,
        "X-Challenge-Proof": toBase64Utf8(JSON.stringify(proof)),
      };
      if (etag) headers["If-None-Match"] = etag;

      const res = await workerRequest("/catalog", headers);
      if (res.status === 401 && attempt === 0) continue;
      return res;
    }
    throw new Error("Active SIS login required to verify catalog access.");
  }

  async function fetchRemoteCatalog() {
    const cached = await Storage.get(CATALOG_STORAGE_KEY, null);
    const meta = await readCatalogMeta();
    const hasCached = hasValidOfferings(cached);
    const fromCache = () => (hasCached ? buildCatalog(cached, "cache") : emptyCatalog());

    if (!onSisHost() || !isAlive()) return fromCache();

    const now = Date.now();
    if (hasCached && (now - meta.lastChecked < CATALOG_TTL_MS || now - meta.failedAt < CATALOG_RETRY_MS)) {
      return fromCache();
    }

    try {
      const res = await requestCatalog(hasCached ? meta.etag : null);

      if (res.status === 304 && hasCached) {
        await writeCatalogMeta(meta, { lastChecked: Date.now(), failedAt: 0, lastError: "" });
        return buildCatalog(cached, "cache");
      }
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status} fetching remote catalog`);

      const fresh = JSON.parse(res.text);
      if (!hasValidOfferings(fresh)) throw new Error("Remote catalog payload has no offerings.");

      // Keep the ETag only when the catalog it describes was actually cached.
      const stored = await Storage.set(CATALOG_STORAGE_KEY, fresh);
      await writeCatalogMeta(meta, {
        etag: stored ? res.etag || null : null,
        lastChecked: Date.now(),
        failedAt: 0,
        lastError: stored ? "" : "Could not cache the catalog locally.",
      });
      return buildCatalog(fresh, "remote");
    } catch (err) {
      await writeCatalogMeta(meta, { failedAt: Date.now(), lastError: String(err?.message ?? err) });
      console.debug("[AdDU Storage] remote catalog fetch failed:", err);
      return fromCache();
    }
  }

  function loadCatalog() {
    if (!catalogPromise) {
      const pending = fetchRemoteCatalog()
        .catch((err) => {
          console.debug("[AdDU Storage] catalog load failed:", err);
          return emptyCatalog();
        })
        .then((catalog) => {
          if (!catalog.offerings.length && catalogPromise === pending) catalogPromise = null;
          return catalog;
        });
      catalogPromise = pending;
    }
    return catalogPromise;
  }

  const SEMANTIC_LIGHT = {
    "--ext-ok-bg": "#e8f9eb",
    "--ext-ok-border": "#80bc8f",
    "--ext-ok-text": "#085b2d",
    "--ext-warn-bg": "#fbf3e1",
    "--ext-warn-border": "#c6ab6a",
    "--ext-warn-text": "#624b00",
    "--ext-bad-bg": "#fff0ee",
    "--ext-bad-border": "#e59b95",
    "--ext-bad-text": "#813634",
    "--ext-ok-solid": "#196537",
    "--ext-ok-on": "#f8fbf9",
    "--ext-warn-solid": "#ecbd3a",
    "--ext-warn-on": "#251807",
    "--ext-bad-solid": "#b51e26",
    "--ext-bad-on": "#fdf9f9",
    "--ext-overlay": "rgba(10, 22, 40, 0.56)",
  };

  const SEMANTIC_DARK = {
    "--ext-ok-bg": "#132b1a",
    "--ext-ok-border": "#2b834b",
    "--ext-ok-text": "#9edcae",
    "--ext-warn-bg": "#2f2303",
    "--ext-warn-border": "#8e6e00",
    "--ext-warn-text": "#e3c885",
    "--ext-bad-bg": "#381c1a",
    "--ext-bad-border": "#b15652",
    "--ext-bad-text": "#f9ada8",
    "--ext-ok-solid": "#196537",
    "--ext-ok-on": "#f8fbf9",
    "--ext-warn-solid": "#ecbd3a",
    "--ext-warn-on": "#251807",
    "--ext-bad-solid": "#b51e26",
    "--ext-bad-on": "#fdf9f9",
    "--ext-overlay": "rgba(3, 6, 14, 0.74)",
  };

  const THEMES = [
    {
      id: "light",
      name: "1. Classic Ateneo Light",
      swatch: "#002855",
      isDark: false,
      tokens: {
        "--ext-header": "#002855",
        "--ext-on-header": "#f8fafd",
        "--ext-crest": "#61c3f9",
        "--ext-bg": "#fcfeff",
        "--ext-surface": "#f2f6fa",
        "--ext-surface-hover": "#e6ecf2",
        "--ext-border": "#c8d2dd",
        "--ext-text": "#0f1a29",
        "--ext-muted": "#414f61",
        "--ext-accent": "#002855",
        "--ext-accent-hover": "#194781",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#00527b",
        "--ext-tip-bg": "#172232",
        "--ext-tip-text": "#f5f7fa",
        "--ext-tip-border": "#404e63",
        "--ext-color-scheme": "light",
        ...SEMANTIC_LIGHT,
      },
    },
    {
      id: "midnight",
      name: "2. Midnight Slate",
      swatch: "#37b1ec",
      isDark: true,
      tokens: {
        "--ext-header": "#050b15",
        "--ext-on-header": "#f3f5f9",
        "--ext-crest": "#5bc4fc",
        "--ext-bg": "#0e1725",
        "--ext-surface": "#182231",
        "--ext-surface-hover": "#232e3e",
        "--ext-border": "#303b4c",
        "--ext-text": "#e5eaf2",
        "--ext-muted": "#afbbcc",
        "--ext-accent": "#2261dd",
        "--ext-accent-hover": "#2c6be7",
        "--ext-accent-text": "#f9fafd",
        "--ext-highlight": "#5bc4fc",
        "--ext-tip-bg": "#2e394a",
        "--ext-tip-text": "#e5eaf2",
        "--ext-tip-border": "#5c6879",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "oled",
      name: "3. Pure OLED Black",
      swatch: "#6da5f8",
      isDark: true,
      tokens: {
        "--ext-header": "#000000",
        "--ext-on-header": "#f3f5f9",
        "--ext-crest": "#7ab0f4",
        "--ext-bg": "#090d14",
        "--ext-surface": "#13171f",
        "--ext-surface-hover": "#1e232b",
        "--ext-border": "#2a2f38",
        "--ext-text": "#e5eaf2",
        "--ext-muted": "#a4aec0",
        "--ext-accent": "#355ede",
        "--ext-accent-hover": "#3d68e8",
        "--ext-accent-text": "#f9fafd",
        "--ext-highlight": "#7ab0f4",
        "--ext-tip-bg": "#292e36",
        "--ext-tip-text": "#e5eaf2",
        "--ext-tip-border": "#555b68",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "matcha",
      name: "4. Davao Matcha",
      swatch: "#40be8a",
      isDark: true,
      tokens: {
        "--ext-header": "#020f08",
        "--ext-on-header": "#f2f6f4",
        "--ext-crest": "#5bcfa2",
        "--ext-bg": "#071c13",
        "--ext-surface": "#11271e",
        "--ext-surface-hover": "#1c3329",
        "--ext-border": "#294136",
        "--ext-text": "#e3ece7",
        "--ext-muted": "#aac0b5",
        "--ext-accent": "#4fcc92",
        "--ext-accent-hover": "#63dea3",
        "--ext-accent-text": "#061b10",
        "--ext-highlight": "#5bcfa2",
        "--ext-tip-bg": "#273f34",
        "--ext-tip-text": "#e3ece7",
        "--ext-tip-border": "#566d62",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "sunrise",
      name: "5. Finster Amber",
      swatch: "#d2992e",
      isDark: true,
      tokens: {
        "--ext-header": "#140802",
        "--ext-on-header": "#f8f4f1",
        "--ext-crest": "#e9b151",
        "--ext-bg": "#231307",
        "--ext-surface": "#2f1e10",
        "--ext-surface-hover": "#3d2a1b",
        "--ext-border": "#4b3728",
        "--ext-text": "#f0e8e2",
        "--ext-muted": "#c9b7a9",
        "--ext-accent": "#f7ad30",
        "--ext-accent-hover": "#ffc36d",
        "--ext-accent-text": "#1f1303",
        "--ext-highlight": "#e9b151",
        "--ext-tip-bg": "#493526",
        "--ext-tip-text": "#f0e8e2",
        "--ext-tip-border": "#776455",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "cyberpunk",
      name: "6. Cyberpunk Neon",
      swatch: "#ec7e8e",
      isDark: true,
      tokens: {
        "--ext-header": "#0d061a",
        "--ext-on-header": "#f5f4f9",
        "--ext-crest": "#44cbd9",
        "--ext-bg": "#190f2b",
        "--ext-surface": "#251b39",
        "--ext-surface-hover": "#332849",
        "--ext-border": "#44385c",
        "--ext-text": "#ece7f0",
        "--ext-muted": "#c1b7c9",
        "--ext-accent": "#ca2251",
        "--ext-accent-hover": "#d42f59",
        "--ext-accent-text": "#fdf9f9",
        "--ext-highlight": "#44cbd9",
        "--ext-tip-bg": "#3e3356",
        "--ext-tip-text": "#ece7f0",
        "--ext-tip-border": "#706482",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "lavender",
      name: "7. Lavender Dusk",
      swatch: "#b290ec",
      isDark: true,
      tokens: {
        "--ext-header": "#0d0719",
        "--ext-on-header": "#f5f4f9",
        "--ext-crest": "#ccadf1",
        "--ext-bg": "#1a132b",
        "--ext-surface": "#251d38",
        "--ext-surface-hover": "#312947",
        "--ext-border": "#413957",
        "--ext-text": "#eae8f1",
        "--ext-muted": "#bcb7cb",
        "--ext-accent": "#764ed7",
        "--ext-accent-hover": "#7f57e1",
        "--ext-accent-text": "#fafafd",
        "--ext-highlight": "#ccadf1",
        "--ext-tip-bg": "#3c3453",
        "--ext-tip-text": "#eae8f1",
        "--ext-tip-border": "#6c6580",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "espresso",
      name: "8. Espresso Mocha",
      swatch: "#daa47b",
      isDark: true,
      tokens: {
        "--ext-header": "#120904",
        "--ext-on-header": "#f9f4f1",
        "--ext-crest": "#e8ae7b",
        "--ext-bg": "#21140c",
        "--ext-surface": "#2c1e15",
        "--ext-surface-hover": "#3a2a21",
        "--ext-border": "#47372d",
        "--ext-text": "#f0e7e2",
        "--ext-muted": "#cab6ab",
        "--ext-accent": "#daa47b",
        "--ext-accent-hover": "#edb58c",
        "--ext-accent-text": "#221205",
        "--ext-highlight": "#e8ae7b",
        "--ext-tip-bg": "#46352c",
        "--ext-tip-text": "#f0e7e2",
        "--ext-tip-border": "#756359",
        "--ext-color-scheme": "dark",
        ...SEMANTIC_DARK,
      },
    },
  ];

  const DEFAULT_THEME = "light";
  const THEME_MAP = Object.fromEntries(THEMES.map((t) => [t.id, t]));

  const THEME_ALIASES = {
    classic: "light",
    ateneo: "light",
    default: "light",
    "classic-ateneo-light": "light",
    slate: "midnight",
    dark: "midnight",
    "midnight-slate": "midnight",
    black: "oled",
    amoled: "oled",
    "pure-oled": "oled",
    "pure-oled-black": "oled",
    green: "matcha",
    "davao-matcha": "matcha",
    amber: "sunrise",
    orange: "sunrise",
    "finster-amber": "sunrise",
    neon: "cyberpunk",
    cyber: "cyberpunk",
    "cyberpunk-neon": "cyberpunk",
    purple: "lavender",
    "lavender-dusk": "lavender",
    mocha: "espresso",
    brown: "espresso",
    coffee: "espresso",
    "espresso-mocha": "espresso",
  };

  function normalizeThemeId(themeId) {
    const key = String(themeId ?? "").trim().toLowerCase();
    if (THEME_MAP[key]) return key;
    return THEME_ALIASES[key] || DEFAULT_THEME;
  }

  let activeExtTheme = DEFAULT_THEME;
  let themeAppliedOnce = false;
  const themeListeners = new Set();

  function syncBodyTheme(id) {
    const body = document.body;
    if (!body) return false;
    if (body.dataset.adduExtTheme !== id) body.dataset.adduExtTheme = id;
    body.classList.toggle("addu-ext-dark", Boolean(THEME_MAP[id]?.isDark));
    return true;
  }

  function applyExtensionTheme(themeId) {
    const id = normalizeThemeId(themeId);
    const theme = THEME_MAP[id];
    if (!HAS_DOM) {
      activeExtTheme = id;
      return;
    }
    const changed = !themeAppliedOnce || id !== activeExtTheme;
    activeExtTheme = id;
    themeAppliedOnce = true;

    const root = document.documentElement;
    if (root.dataset.adduExtTheme !== id) root.dataset.adduExtTheme = id;
    for (const [name, value] of Object.entries(theme.tokens)) {
      if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
    }

    if (!syncBodyTheme(id)) {
      document.addEventListener("DOMContentLoaded", () => syncBodyTheme(activeExtTheme), {
        once: true,
      });
    }

    document.querySelectorAll("[data-ext-theme-opt]").forEach((el) => {
      el.classList.toggle("is-selected", normalizeThemeId(el.dataset.extThemeOpt) === id);
    });

    if (changed) {
      const detail = { theme: id, isDark: theme.isDark, tokens: theme.tokens };
      themeListeners.forEach((cb) => {
        try {
          cb(detail);
        } catch (err) {
          console.warn("[AdDU Theme] listener failed:", err);
        }
      });
      try {
        root.dispatchEvent(new CustomEvent("addu-ext-theme-change", { detail }));
      } catch {}
    }
  }

  let themeSyncBound = false;
  function bindThemeSync() {
    if (themeSyncBound || !HAS_DOM) return;
    themeSyncBound = true;
    Storage.onChanged(
      (changes) => {
        const change = changes[THEME_STORAGE_KEY];
        if (!change) return;
        applyExtensionTheme(change.newValue ?? DEFAULT_THEME);
      },
      { keys: [THEME_STORAGE_KEY] }
    );
  }

  async function initExtensionTheme() {
    bindThemeSync();

    let saved = await Storage.get(THEME_STORAGE_KEY, null);
    if (!saved) {
      const legacyDark = Boolean(await Storage.get("addu_ext_dark_mode", false));
      saved = legacyDark ? "midnight" : DEFAULT_THEME;
    }

    const canonical = normalizeThemeId(saved);
    applyExtensionTheme(canonical);

    if (saved !== canonical) await Storage.set(THEME_STORAGE_KEY, canonical);

    return activeExtTheme;
  }

  async function setExtensionTheme(themeId) {
    const id = normalizeThemeId(themeId);
    applyExtensionTheme(id);
    await Storage.set(THEME_STORAGE_KEY, id);
    return activeExtTheme;
  }

  const modalStack = [];
  let scrollLockCount = 0;
  let prevBodyOverflow = "";
  const FOCUSABLE_SELECTOR =
    'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  function lockBodyScroll() {
    if (!HAS_DOM || !document.body) return;
    if (scrollLockCount++ === 0) {
      prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
  }

  function unlockBodyScroll() {
    if (!HAS_DOM || !document.body || scrollLockCount === 0) return;
    if (--scrollLockCount === 0) document.body.style.overflow = prevBodyOverflow;
  }

  function modalA11y(overlay, options = {}) {
    if (!HAS_DOM || !overlay) return () => {};
    const { dialog, onClose, initialFocus } = options;
    const box = dialog || overlay;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry = { overlay };
    let released = false;

    modalStack.push(entry);
    lockBodyScroll();
    if (!box.hasAttribute("tabindex")) box.setAttribute("tabindex", "-1");

    const focusables = () =>
      [...box.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
        (el) => !el.hidden && el.getClientRects().length > 0
      );

    const onKeyDown = (ev) => {
      if (modalStack[modalStack.length - 1] !== entry) return;

      if (ev.key === "Escape" && typeof onClose === "function") {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
        return;
      }
      if (ev.key !== "Tab") return;

      const items = focusables();
      if (!items.length) {
        ev.preventDefault();
        box.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (!box.contains(active)) {
        ev.preventDefault();
        first.focus();
      } else if (ev.shiftKey && (active === first || active === box)) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && active === last) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    const target = typeof initialFocus === "string" ? box.querySelector(initialFocus) : initialFocus;
    try {
      (target || focusables()[0] || box).focus({ preventScroll: true });
    } catch {}

    return () => {
      if (released) return;
      released = true;
      document.removeEventListener("keydown", onKeyDown, true);
      const idx = modalStack.indexOf(entry);
      if (idx !== -1) modalStack.splice(idx, 1);
      unlockBodyScroll();
      if (opener && opener.isConnected) {
        try {
          opener.focus({ preventScroll: true });
        } catch {}
      }
    };
  }

  root.AdduCompanion.Storage = Storage;

  root.AdduCompanion.Utils = {
    DAY_ORDER,
    DAY_ORDER_ALL,
    DAY_NAMES,
    BUILDINGS,
    clean,
    stripStars,
    sleep,
    pad2,
    nonEmpty,
    isPlainObject,
    escapeHtml,
    escapeAttr,
    toNumber,
    stableHash,
    csvRow,
    downloadBlob,
    toBase64Utf8,
    EXT_UI,
    modalA11y,
    manilaClock,
    formatManilaDateTime,
    formatMins,
    normalizeDayToken,
    resolveBuilding,
    parseScheduleSlots,
    normalizeSavedSchedule,
    normalizeDeadline,
    normalizeDeadlines,
    matchCourseTitle,
    courseTermRank,
    SUBJECT_CODE_RE,
    isSubjectCode,
    subjectKey,
  };

  root.AdduCompanion.CatalogLoader = {
    WORKER_BASE: CATALOG_WORKER_BASE,
    WORKER_MESSAGE,
    WORKER_TIMEOUT_MS,
    load: loadCatalog,
    getVersion: catalogVersion,
  };

  root.AdduCompanion.SisSearch = { search: searchSisSubjects };

  root.AdduCompanion.ExtensionTheme = {
    THEMES,
    init: initExtensionTheme,
    setTheme: setExtensionTheme,
    getTheme: () => activeExtTheme,
    normalize: normalizeThemeId,
    getTokens: (id) => ({ ...THEME_MAP[normalizeThemeId(id ?? activeExtTheme)].tokens }),
    isDark: (id) => Boolean(THEME_MAP[normalizeThemeId(id ?? activeExtTheme)].isDark),
    onChange(callback) {
      if (typeof callback !== "function") return () => {};
      themeListeners.add(callback);
      return () => themeListeners.delete(callback);
    },
  };

  if (HAS_DOM) initExtensionTheme().catch(() => {});
})();

(() => {
  const AC = globalThis.AdduCompanion;
  const KEY = "kk_dock_pos";
  const SIZE = 44;
  const GAP = 10;

  async function attach(panel) {
    document.getElementById("kk-dock")?.remove();
    const dock = document.createElement("button");
    dock.type = "button";
    dock.id = "kk-dock";
    dock.textContent = "♞";
    dock.title = "KnightKit";
    dock.setAttribute("aria-label", "KnightKit");
    dock.setAttribute("aria-controls", panel.id);
    dock.setAttribute("aria-expanded", "false");
    panel.classList.add("kk-docked");
    document.body.appendChild(dock);

    let pos = { side: "right", y: 0.75 };
    const freeHeight = () => Math.max(0, innerHeight - SIZE - GAP * 2);
    const clamp = (v, max) => Math.min(Math.max(v, GAP), Math.max(GAP, max));
    const leftFor = (side) => (side === "left" ? GAP : document.documentElement.clientWidth - SIZE - GAP);

    function place() {
      const top = GAP + pos.y * freeHeight();
      dock.style.left = `${leftFor(pos.side)}px`;
      dock.style.top = `${top}px`;
      const down = top < innerHeight / 2;
      const s = panel.style;
      s.left = pos.side === "left" ? `${SIZE + GAP * 2}px` : "auto";
      s.right = pos.side === "right" ? `${SIZE + GAP * 2}px` : "auto";
      s.top = down ? `${top}px` : "auto";
      s.bottom = down ? "auto" : `${innerHeight - top - SIZE}px`;
      s.maxHeight = `${(down ? innerHeight - top : top + SIZE) - GAP}px`;
      panel.dataset.kkGrow = down ? "down" : "up";
    }

    function setOpen(open) {
      if (open) place();
      panel.classList.toggle("kk-open", open);
      dock.setAttribute("aria-expanded", String(open));
    }
    const close = () => {
      setOpen(false);
      dock.focus();
    };

    const min = panel.querySelector("#addu-tf-min");
    if (min) {
      min.textContent = "\u2715";
      min.title = "Close";
      min.setAttribute("aria-label", "Close");
      min.removeAttribute("aria-expanded");
    }
    panel.addEventListener("click", (e) => {
      if (!e.target.closest("#addu-tf-min")) return;
      e.stopPropagation();
      close();
    }, true);

    panel.addEventListener("keydown", (e) => {
      const bar = panel.querySelector("#addu-hub-bar");
      if (e.key === "Escape" && (!bar || bar.hidden)) close();
    }, true);

    let drag = null;
    let moved = false;
    let dragFrame = 0;
    dock.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      moved = false;
      drag = { x: e.clientX, y: e.clientY, left: dock.offsetLeft, top: dock.offsetTop, dx: 0, dy: 0 };
      dock.setPointerCapture(e.pointerId);
    });
    dock.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.dx = e.clientX - drag.x;
      drag.dy = e.clientY - drag.y;
      if (!moved && Math.hypot(drag.dx, drag.dy) < 5) return;
      if (!moved) {
        moved = true;
        setOpen(false);
        dock.classList.add("is-dragging");
      }
      if (dragFrame) return;
      dragFrame = requestAnimationFrame(() => {
        dragFrame = 0;
        if (!drag) return;
        const left = clamp(drag.left + drag.dx, leftFor("right"));
        const top = clamp(drag.top + drag.dy, innerHeight - SIZE - GAP);
        dock.style.transform = `translate3d(${left - drag.left}px, ${top - drag.top}px, 0)`;
      });
    });
    const save = () => AC.Storage.set(KEY, pos);
    const release = (e) => {
      if (!drag) return;
      if (moved && e) {
        drag.dx = e.clientX - drag.x;
        drag.dy = e.clientY - drag.y;
      }
      if (dragFrame) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      const finalLeft = clamp(drag.left + drag.dx, leftFor("right"));
      const finalTop = clamp(drag.top + drag.dy, innerHeight - SIZE - GAP);
      const shouldPlace = moved;
      drag = null;
      if (!shouldPlace) return;
      pos = {
        side: finalLeft + SIZE / 2 < innerWidth / 2 ? "left" : "right",
        y: freeHeight() ? Math.min(Math.max((finalTop - GAP) / freeHeight(), 0), 1) : 0,
      };
      dock.style.transform = "";
      place();
      dock.classList.remove("is-dragging");
      save();
    };
    dock.addEventListener("pointerup", release);
    dock.addEventListener("pointercancel", release);
    dock.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && panel.classList.contains("kk-open")) setOpen(false);
    });
    dock.addEventListener("click", (e) => {
      if (moved && e.detail) return;
      setOpen(!panel.classList.contains("kk-open"));
    });
    addEventListener("resize", place);

    dock.style.visibility = "hidden";
    try {
      const saved = await AC.Storage.get(KEY, null);
      if (saved && Number.isFinite(saved.y)) {
        pos = { side: saved.side === "left" ? "left" : "right", y: Math.min(Math.max(saved.y, 0), 1) };
      }
    } finally {
      place();
      dock.style.visibility = "";
    }
  }

  AC.Dock = { attach };
})();