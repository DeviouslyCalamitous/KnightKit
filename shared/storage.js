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
  const BUNDLED_CATALOG_PATH = "data/addu_full_catalog.json";
  const CATALOG_SCHEMA_VERSION = 2;
  const THEME_STORAGE_KEY = "addu_ext_theme";

  const clean = (str) => String(str ?? "").replace(/\s+/g, " ").trim();
  const stripStars = (str) => clean(String(str ?? "").replace(/\*/g, ""));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

  function subjectQueryVariants(subject) {
    const spaced = clean(subject);
    if (!spaced) return [];

    const forms = (text) => {
      const gapped = text.match(/^([A-Za-z]{2,8})\s+([A-Za-z]{1,4})\s*(\d.*)$/);
      if (gapped) {
        const [, a, b, rest] = gapped;
        return [text, `${a}${b} ${rest}`, `${a}${b}${rest.replace(/\s+/g, "")}`];
      }

      const suffixed = text.match(/^([A-Za-z]{2,8})\s*(\d{1,4}(?:\.\d+)?)\s+([A-Za-z]{1,2})([*+]*)$/);
      if (suffixed) {
        const [, a, b, c, marker] = suffixed;
        return [text, `${a} ${b}${c}${marker}`, `${a}${b}${c}${marker}`];
      }

      return [text];
    };

    const marked = spaced.match(/^(.*?)\s*[*+]+$/);
    const base = marked ? clean(marked[1]) : "";
    return [...new Set([...forms(spaced), ...(base ? forms(base) : [])])].filter(Boolean);
  }

  function toNumber(value, fallback = 0) {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    const n = parseFloat(String(value ?? "").replace(/[^0-9.+-]/g, ""));
    return Number.isFinite(n) ? n : fallback;
  }

  function safeJsonParse(text, fallback = null) {
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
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
    const pad = (n) => String(n).padStart(2, "0");
    return {
      dayIdx,
      dayCode: ["Su", "M", "T", "W", "Th", "F", "Sa"][dayIdx],
      secondsOfDay,
      minutes: Math.floor(secondsOfDay / 60),
      dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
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
    isAlive,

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

    async merge(key, patch) {
      const current = await Storage.get(key, {});
      const next = { ...(isPlainObject(current) ? current : {}), ...(patch || {}) };
      await Storage.set(key, next);
      return next;
    },

    remove(key) {
      return runStorage("remove", [key], () => true, false);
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
      if (startMins === null || endMins === null) continue;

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

  function normalizeCourseTitle(raw, { stripCodes = false } = {}) {
    let t = String(raw ?? "")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/^\s*\d{4}-\d\s*-\s*/, " ");
    if (stripCodes) {
      t = t.replace(TITLE_SUBJECT_CODE_RE, " ").replace(/\b\d{1,2}-\d{3,4}\b/g, " ");
    }
    return t
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function matchCourseTitle(daiglerTitle, cls) {
    const none = { match: false, via: "" };
    const title = clean(daiglerTitle);
    if (!title || !cls) return none;
    const upper = title.toUpperCase();

    const classCode = clean(cls.classCode || cls.code);
    if (classCode && new RegExp(`\\b${escapeRegex(classCode)}\\b`, "i").test(upper)) {
      return { match: true, via: "code" };
    }

    const subject = subjectKey(cls.subject);
    const parts = subject.match(/^([A-Z]+)(\d+(?:\.\d+)?[A-Z]?)$/);
    if (parts) {
      const letters = parts[1].split("").map(escapeRegex).join("\\s*");
      const re = new RegExp(`\\b${letters}[\\s-]*${escapeRegex(parts[2])}(?![A-Za-z0-9_]|\\.\\d)`, "i");
      if (re.test(upper)) return { match: true, via: "subject" };
    } else if (subject.length >= 4 && new RegExp(`\\b${escapeRegex(subject)}\\b`, "i").test(upper)) {
      return { match: true, via: "subject" };
    }

    for (const m of upper.matchAll(TITLE_SUBJECT_CODE_RE)) {
      if (`${m[1]}${m[2]}`.replace(/[\s-]+/g, "") !== subject) return none;
    }

    const sisTitle = normalizeCourseTitle(cls.title || cls.description);
    const dgTitle = normalizeCourseTitle(title, { stripCodes: true });
    if (sisTitle && dgTitle && sisTitle === dgTitle) return { match: true, via: "title" };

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
    if (!c || typeof c !== "object") return null;
    const slots =
      Array.isArray(c.slots) && c.slots.length
        ? c.slots
        : parseScheduleSlots(c.schedule || c.time || "");

    const instructor = pickFirst(c.instructor, c.teacher, c.professor);
    const rooms = [...new Set(slots.map((s) => s.room).filter(Boolean))];
    const days = DAY_ORDER_ALL.filter((d) => slots.some((s) => s.day === d));
    const subject = pickFirst(c.subject, c.code);

    return {
      ...c,
      subject,
      code: pickFirst(c.code, c.classCode),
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
    if (!data || typeof data !== "object") return null;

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
          if (!day || typeof s.startMins !== "number" || typeof s.endMins !== "number") {
            return null;
          }
          const room = clean(s.room || "").toUpperCase();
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

  function versionToMs(v) {
    if (!v) return 0;
    if (typeof v === "number") return v;
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : 0;
  }

  function isBundledNewer(bundledVersion, storedVersion) {
    const b = versionToMs(bundledVersion);
    const s = versionToMs(storedVersion);
    if (b && s) return b > s;
    return Boolean(b) && !s;
  }

  function buildSubjects(offerings, provided) {
    return Array.isArray(provided) && provided.length
      ? provided
      : [...new Set(offerings.map((o) => clean(o.subject).toUpperCase()).filter(Boolean))].sort();
  }

  function buildCatalog(json, source, fallbackVersion = null) {
    const offerings = json.offerings.map(normalizeOffering);
    const version = catalogVersion(json) || fallbackVersion || null;
    return {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      source,
      loadedAt: Date.now(),
      updatedAt: version,
      generatedAt: version,
      count: offerings.length,
      subjects: buildSubjects(offerings, json.subjects),
      offerings,
    };
  }

  let memoryCatalogCache = null;
  let catalogInflight = null;

  async function fetchBundledJson() {
    const res = await fetch(chrome.runtime.getURL(BUNDLED_CATALOG_PATH));
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${BUNDLED_CATALOG_PATH}`);
    const json = await res.json();
    if (!Array.isArray(json?.offerings) || !json.offerings.length) {
      throw new Error("Bundled catalog JSON has no offerings.");
    }
    return json;
  }

  async function loadBundledCatalog() {
    const normalized = buildCatalog(await fetchBundledJson(), BUNDLED_CATALOG_PATH);
    memoryCatalogCache = normalized;
    await Storage.set(CATALOG_STORAGE_KEY, normalized);
    return normalized;
  }

  function upgradeStoredCatalog(stored) {
    if (!stored?.offerings?.length) return { catalog: null, migrated: false };
    if (stored.schemaVersion === CATALOG_SCHEMA_VERSION) return { catalog: stored, migrated: false };

    const offerings = stored.offerings.map(normalizeOffering);
    const version = catalogVersion(stored) || null;
    return {
      migrated: true,
      catalog: {
        ...stored,
        schemaVersion: CATALOG_SCHEMA_VERSION,
        updatedAt: version,
        generatedAt: version,
        count: offerings.length,
        subjects: buildSubjects(offerings, stored.subjects),
        offerings,
      },
    };
  }

  async function resolveCatalog() {
    const { catalog: storedCatalog, migrated } = upgradeStoredCatalog(
      await Storage.get(CATALOG_STORAGE_KEY, null)
    );

    let bundledJson = null;
    try {
      bundledJson = await fetchBundledJson();
    } catch (err) {
      if (!storedCatalog) console.warn("[AdDU CatalogLoader] Failed loading bundled catalog:", err);
    }

    if (bundledJson) {
      const bundledVersion = catalogVersion(bundledJson);
      const storedVersion = catalogVersion(storedCatalog);
      const useBundled =
        !storedCatalog ||
        isBundledNewer(bundledVersion, storedVersion) ||
        (storedCatalog.source === BUNDLED_CATALOG_PATH &&
          bundledVersion &&
          bundledVersion !== storedVersion);

      if (useBundled) {
        const fresh = buildCatalog(bundledJson, BUNDLED_CATALOG_PATH);
        memoryCatalogCache = fresh;
        await Storage.set(CATALOG_STORAGE_KEY, fresh);
        return fresh;
      }
    }

    if (storedCatalog) {
      memoryCatalogCache = storedCatalog;
      if (migrated) await Storage.set(CATALOG_STORAGE_KEY, storedCatalog);
      return storedCatalog;
    }

    return emptyCatalog();
  }

  async function loadCatalog(forceReload = false) {
    if (forceReload) {
      try {
        return await loadBundledCatalog();
      } catch (err) {
        console.warn("[AdDU CatalogLoader] Failed loading bundled catalog:", err);
        return emptyCatalog();
      }
    }

    if (memoryCatalogCache?.offerings?.length) return memoryCatalogCache;

    if (!catalogInflight) {
      catalogInflight = resolveCatalog()
        .catch((err) => {
          console.warn("[AdDU CatalogLoader] load failed:", err);
          return emptyCatalog();
        })
        .finally(() => {
          catalogInflight = null;
        });
    }
    return catalogInflight;
  }

  async function saveCatalogPayload(json, sourceName = "imported.json") {
    if (!Array.isArray(json?.offerings) || !json.offerings.length) {
      throw new Error("Invalid catalog JSON: missing offerings array.");
    }
    const normalized = buildCatalog(json, sourceName, new Date().toISOString());
    memoryCatalogCache = normalized;
    await Storage.set(CATALOG_STORAGE_KEY, normalized);
    return normalized;
  }

  function invalidateCatalog() {
    memoryCatalogCache = null;
    catalogInflight = null;
  }

  async function reloadCatalog() {
    invalidateCatalog();
    return loadCatalog();
  }

  Storage.onChanged(
    (changes) => {
      const change = changes[CATALOG_STORAGE_KEY];
      if (!change) return;
      const next = change.newValue;
      if (!next?.offerings?.length || next.schemaVersion !== CATALOG_SCHEMA_VERSION) {
        invalidateCatalog();
        return;
      }
      if (memoryCatalogCache?.loadedAt !== next.loadedAt) memoryCatalogCache = next;
    },
    { keys: [CATALOG_STORAGE_KEY] }
  );

  const SEMANTIC_LIGHT = {
    "--ext-ok-bg": "#f0fdf4",
    "--ext-ok-border": "#86efac",
    "--ext-ok-text": "#14532d",
    "--ext-warn-bg": "#fffbeb",
    "--ext-warn-border": "#fcd34d",
    "--ext-warn-text": "#92400e",
    "--ext-bad-bg": "#fef2f2",
    "--ext-bad-border": "#fecaca",
    "--ext-bad-text": "#991b1b",
    "--ext-overlay": "rgba(15, 23, 42, 0.58)",
  };

  const SEMANTIC_DARK = {
    "--ext-ok-bg": "#052e16",
    "--ext-ok-border": "#16a34a",
    "--ext-ok-text": "#bbf7d0",
    "--ext-warn-bg": "#451a03",
    "--ext-warn-border": "#b45309",
    "--ext-warn-text": "#fde68a",
    "--ext-bad-bg": "#450a0a",
    "--ext-bad-border": "#dc2626",
    "--ext-bad-text": "#fecaca",
    "--ext-overlay": "rgba(2, 6, 23, 0.72)",
  };

  const THEMES = [
    {
      id: "light",
      name: "1. Classic Ateneo Light",
      swatch: "#002855",
      isDark: false,
      tokens: {
        "--ext-header": "#002855",
        "--ext-bg": "#ffffff",
        "--ext-surface": "#f8fafc",
        "--ext-surface-hover": "#f1f5f9",
        "--ext-border": "#cbd5e1",
        "--ext-text": "#0f172a",
        "--ext-muted": "#5b6b80",
        "--ext-accent": "#002855",
        "--ext-accent-hover": "#0a3d7a",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#0369a1",
        ...SEMANTIC_LIGHT,
      },
    },
    {
      id: "midnight",
      name: "2. Midnight Slate",
      swatch: "#38bdf8",
      isDark: true,
      tokens: {
        "--ext-header": "#020617",
        "--ext-bg": "#0f172a",
        "--ext-surface": "#1e293b",
        "--ext-surface-hover": "#334155",
        "--ext-border": "#334155",
        "--ext-text": "#f1f5f9",
        "--ext-muted": "#a9b6c9",
        "--ext-accent": "#1d4ed8",
        "--ext-accent-hover": "#2563eb",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#38bdf8",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "oled",
      name: "3. Pure OLED Black",
      swatch: "#60a5fa",
      isDark: true,
      tokens: {
        "--ext-header": "#000000",
        "--ext-bg": "#05070c",
        "--ext-surface": "#111622",
        "--ext-surface-hover": "#1e2638",
        "--ext-border": "#263042",
        "--ext-text": "#f8fafc",
        "--ext-muted": "#94a3b8",
        "--ext-accent": "#2563eb",
        "--ext-accent-hover": "#1d4ed8",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#60a5fa",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "matcha",
      name: "4. Davao Matcha",
      swatch: "#34d399",
      isDark: true,
      tokens: {
        "--ext-header": "#09120e",
        "--ext-bg": "#102018",
        "--ext-surface": "#183024",
        "--ext-surface-hover": "#224232",
        "--ext-border": "#2a523e",
        "--ext-text": "#ecfdf5",
        "--ext-muted": "#a7f3d0",
        "--ext-accent": "#10b981",
        "--ext-accent-hover": "#34d399",
        "--ext-accent-text": "#022c22",
        "--ext-highlight": "#34d399",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "sunrise",
      name: "5. Finster Amber",
      swatch: "#fbbf24",
      isDark: true,
      tokens: {
        "--ext-header": "#120a04",
        "--ext-bg": "#221309",
        "--ext-surface": "#331d0e",
        "--ext-surface-hover": "#472814",
        "--ext-border": "#593319",
        "--ext-text": "#fffbeb",
        "--ext-muted": "#fde68a",
        "--ext-accent": "#f59e0b",
        "--ext-accent-hover": "#fbbf24",
        "--ext-accent-text": "#451a03",
        "--ext-highlight": "#fbbf24",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "cyberpunk",
      name: "6. Cyberpunk Neon",
      swatch: "#f43f5e",
      isDark: true,
      tokens: {
        "--ext-header": "#080114",
        "--ext-bg": "#12042b",
        "--ext-surface": "#1e0945",
        "--ext-surface-hover": "#2c0e63",
        "--ext-border": "#581c87",
        "--ext-text": "#f8fafc",
        "--ext-muted": "#e879f9",
        "--ext-accent": "#e11d48",
        "--ext-accent-hover": "#be123c",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#22d3ee",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "lavender",
      name: "7. Lavender Dusk",
      swatch: "#c084fc",
      isDark: true,
      tokens: {
        "--ext-header": "#0f081c",
        "--ext-bg": "#1b1033",
        "--ext-surface": "#28194a",
        "--ext-surface-hover": "#372363",
        "--ext-border": "#4c3287",
        "--ext-text": "#f5f3ff",
        "--ext-muted": "#c4b5fd",
        "--ext-accent": "#7c3aed",
        "--ext-accent-hover": "#6d28d9",
        "--ext-accent-text": "#ffffff",
        "--ext-highlight": "#d8b4fe",
        ...SEMANTIC_DARK,
      },
    },
    {
      id: "espresso",
      name: "8. Espresso Mocha",
      swatch: "#d7a882",
      isDark: true,
      tokens: {
        "--ext-header": "#100a07",
        "--ext-bg": "#1f140e",
        "--ext-surface": "#2e1e15",
        "--ext-surface-hover": "#3f2a1e",
        "--ext-border": "#543828",
        "--ext-text": "#fdf8f5",
        "--ext-muted": "#d7ccc8",
        "--ext-accent": "#d7a882",
        "--ext-accent-hover": "#e7cbb5",
        "--ext-accent-text": "#271811",
        "--ext-highlight": "#e7cbb5",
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
    const { dialog, onClose, closeOnEscape = true, initialFocus, suspendWhen } = options;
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
      if (suspendWhen && document.querySelector(suspendWhen)) return;

      if (ev.key === "Escape" && closeOnEscape && typeof onClose === "function") {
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
    BLDG_NAMES: BUILDINGS,
    clean,
    stripStars,
    sleep,
    escapeHtml,
    escapeAttr,
    escapeRegex,
    toNumber,
    safeJsonParse,
    stableHash,
    csvCell,
    csvRow,
    downloadBlob,
    modalA11y,
    manilaClock,
    formatManilaDateTime,
    parseTimeToken,
    formatMins,
    normalizeDayToken,
    parseDays,
    extractRoom,
    resolveBuilding,
    parseScheduleSlots,
    summarizeSlots,
    normalizeSavedSchedule,
    normalizeDeadline,
    normalizeDeadlines,
    normalizeCourseTitle,
    matchCourseTitle,
    SUBJECT_CODE_RE,
    isSubjectCode,
    subjectKey,
    subjectQueryVariants,
  };

  root.AdduCompanion.CatalogLoader = {
    STORAGE_KEY: CATALOG_STORAGE_KEY,
    BUNDLED_PATH: BUNDLED_CATALOG_PATH,
    SCHEMA_VERSION: CATALOG_SCHEMA_VERSION,
    load: loadCatalog,
    reload: reloadCatalog,
    invalidate: invalidateCatalog,
    resetToBundled: loadBundledCatalog,
    saveCatalog: saveCatalogPayload,
    normalizeOffering,
    getVersion: catalogVersion,
    getCached: () => memoryCatalogCache,
  };

  root.AdduCompanion.ExtensionTheme = {
    THEMES,
    ALIASES: THEME_ALIASES,
    DEFAULT_THEME,
    STORAGE_KEY: THEME_STORAGE_KEY,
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
