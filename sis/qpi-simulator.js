(() => {
  "use strict";

  const AC = window.AdduCompanion || {};
  const { Storage, Utils } = AC;

  if (!Storage || !Utils) {
    console.error("[AdDU QPI] Shared modules missing — QPI Simulator not available.");
    return;
  }

  const { clean, escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const STATE_KEY = "addu_qpi_sim_state";
  const STATE_VERSION = 3;
  const FETCH_TIMEOUT_MS = 10000;
  const PROBE_BATCH = 3;
  const MAX_PROBE_URLS = 8;
  const DL_QPI = 3.4;
  const PL_QPI = 3.7;
  const MIN_HONOR_UNITS = 15;
  const EPS = 1e-6;

  const GRADE_OPTIONS_HTML = ["", "A", "B+", "B", "C+", "C", "D", "F", "FD", "WP"]
    .map((value) => `<option value="${escAttr(value)}">${esc(value || "—")}</option>`)
    .join("");

  const SOLVER_TIERS = [
    { letter: "D", pts: 1.0 },
    { letter: "C", pts: 2.0 },
    { letter: "C+", pts: 2.5 },
    { letter: "B", pts: 3.0 },
    { letter: "B+", pts: 3.5 },
    { letter: "A", pts: 4.0 },
  ];

  const GRADE_POINTS = {
    A: 4.0,
    "B+": 3.5,
    B: 3.0,
    "C+": 2.5,
    C: 2.0,
    D: 1.0,
    F: 0.0,
    FD: 0.0,
  };

  const LATIN_HONORS = [
    { id: "cum", name: "Cum Laude", label: "Cum Laude (3.40)", target: 3.4 },
    { id: "magna", name: "Magna Cum Laude", label: "Magna Cum Laude (3.60)", target: 3.6 },
    { id: "summa", name: "Summa Cum Laude", label: "Summa Cum Laude (3.80)", target: 3.8 },
  ];

  const TARGET_CARDS = LATIN_HONORS.map((h) => ({ title: h.label, qpi: h.target }));

  const VALID_GRADES = new Set([...Object.keys(GRADE_POINTS), "WP"]);
  const isFailGrade = (g) => g === "F" || g === "FD";

  const ORDINAL_TOKENS = [
    /^(1st|first|1|i)$/,
    /^(2nd|second|2|ii)$/,
    /^(3rd|third|3|iii)$/,
    /^(4th|fourth|4|iv)$/,
    /^(5th|fifth|5|v)$/,
  ];

  const YEAR_HEADING_RE =
    /\b(?:(1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth)\s*(?:yr\.?|year)|(?:yr\.?|year)\s*:?\s*([1-5]|i{1,3}|iv|v))\b/i;
  const SEM_HEADING_RE =
    /\b(?:(1st|first|2nd|second|3rd|third)\s*(?:sem\.?|semester)|(?:sem\.?|semester)\s*:?\s*([1-3]|i{1,3})|(summer|intersession|midyear)(?:\s*(?:term|sem\.?|semester))?)\b/i;
  const SY_RE = /\b(20\d{2})\s*-\s*20\d{2}\b/;
  const SY_RE_G = /\b20\d{2}\s*-\s*20\d{2}\b/g;
  const SECTION_YEAR_RE = /\b[A-Za-z]{2,10}\s*([1-5])\s*-\s*[A-Za-z0-9]{1,3}\b/;
  const SUBJECT_CODE_RE = Utils.SUBJECT_CODE_RE;
  const CODE_LIKE_HEADING_RE =
    /^(?!(?:sem|semester|yr|year|sy|term|summer|midyear|intersession)\b)[A-Z]{2,8}\s*-?\s*\d{1,4}[A-Z]?\b/i;
  const CURRICULUM_PATH = "/curriculum";
  const CURRICULUM_PAGE_RE = /curricul|prospectus|evaluation|checklist/i;

  const META_FIELDS = ["idNo", "cardNo", "name", "year", "semester", "schoolYear", "section"];
  const LABEL_FIELDS = new Map([
    ["id no:", "idNo"],
    ["id no.:", "idNo"],
    ["student id:", "idNo"],
    ["card no:", "cardNo"],
    ["card no.:", "cardNo"],
    ["name:", "name"],
    ["student name:", "name"],
    ["year:", "year"],
    ["year level:", "year"],
    ["yr level:", "year"],
    ["yr.:", "year"],
    ["semester:", "semester"],
    ["sem:", "semester"],
    ["sem.:", "semester"],
    ["term:", "semester"],
    ["school year:", "schoolYear"],
    ["sy:", "schoolYear"],
    ["s.y.:", "schoolYear"],
    ["academic year:", "schoolYear"],
    ["section:", "section"],
  ]);

  let activeCurrentTerm = null;

  function isDefaultNonQpi(code) {
    return /^(?:NSTP|ASF)/.test(clean(code).toUpperCase().replace(/[^A-Z0-9]/g, ""));
  }

  function normalizeLetterGrade(raw) {
    const g = clean(raw)
      .replace(/\*+/g, "")
      .replace(/\uFF0B/g, "+")
      .toUpperCase()
      .replace(/^(?:FINAL\s+)?GRADE\s*:?\s*/, "")
      .replace(/\s*[(\[].*$/, "")
      .replace(/\s+\+/g, "+")
      .replace(/[.,;:]+$/, "")
      .trim();
    return VALID_GRADES.has(g) ? g : "";
  }

  function latinStanding(stats) {
    if (stats.gradedUnits <= 0) return "—";
    if (stats.hasFail) return "Disqualified (F/FD)";
    for (const h of [...LATIN_HONORS].reverse()) {
      if (stats.cumQpi + EPS >= h.target) return h.name;
    }
    return "No Latin Honors";
  }

  function describeSemStanding(st) {
    if (st.semGradedUnits <= 0) return { text: "No grades", cls: "" };
    if (st.semHasFail) return { text: "Disqualified (F/FD)", cls: "is-low" };
    if (st.semQpi + EPS < DL_QPI) {
      const short = Math.ceil((DL_QPI - st.semQpi) * 100 - 1e-9) / 100;
      return { text: `${short.toFixed(2)} short of DL`, cls: st.semQpi < 2.0 ? "is-low" : "" };
    }
    if (st.semGradedUnits < MIN_HONOR_UNITS) return { text: "Under 15 graded units", cls: "" };
    if (st.semQpi + EPS >= PL_QPI) return { text: "President's List", cls: "is-pl" };
    return { text: "Dean's List", cls: "is-dl" };
  }

  const fmtUnits = (n) => (Number.isInteger(n) ? String(n) : String(Number(Number(n).toFixed(2))));

  const semKey = (title) =>
    clean(title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const isLegacyFallbackTitle = (title) =>
    /^(?:current curriculum \/ grades|current enrolled semester)$/i.test(clean(title));

  function ordinal(token) {
    const idx = ORDINAL_TOKENS.findIndex((re) => re.test(token));
    return idx === -1 ? null : idx + 1;
  }

  function parseYearNumber(raw) {
    const t = clean(raw).toLowerCase();
    if (!t) return null;
    const m = t.match(/\b(1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth|[1-5]|i{1,3}|iv|v)\b/);
    return m ? ordinal(m[1]) : null;
  }

  function parseTermNumber(raw) {
    const t = clean(clean(raw).replace(SY_RE_G, " ")).toLowerCase();
    if (!t) return null;
    if (/\b(?:summer|intersession|midyear)\b/.test(t)) return 3;
    const m = t.match(/\b(1st|first|2nd|second|3rd|third|[1-3]|i{1,3})\b/);
    return m ? ordinal(m[1]) : null;
  }

  function parseSyStart(raw) {
    const m = clean(raw).match(SY_RE);
    return m ? parseInt(m[1], 10) : null;
  }

  function buildStudentIdentity(info) {
    const idNorm = clean(info?.idNo).toUpperCase();
    const cardNorm = clean(info?.cardNo).toUpperCase();
    const nameNorm = clean(info?.name).toUpperCase();
    return idNorm ? `id:${idNorm}` : cardNorm ? `card:${cardNorm}` : nameNorm ? `name:${nameNorm}` : "";
  }

  function buildCurrentTerm(info) {
    const yearNum = parseYearNumber(info?.year);
    const termNum = parseTermNumber(info?.semester);
    const syStart = parseSyStart(info?.schoolYear) || parseSyStart(info?.semester);
    return yearNum != null || termNum != null || syStart != null ? { yearNum, termNum, syStart } : null;
  }

  function finalizeMeta(info) {
    if (!info.year && info.section) {
      const secYear = info.section.match(SECTION_YEAR_RE);
      if (secYear) info.year = secYear[1];
    }
    return { ...info, studentId: buildStudentIdentity(info), currentTerm: buildCurrentTerm(info) };
  }

  function extractStudentMeta(doc, useLiveHelper = false) {
    const info = Object.fromEntries(META_FIELDS.map((key) => [key, ""]));

    if (useLiveHelper && typeof AC.TeacherFinder?.getStudentMeta === "function") {
      try {
        const live = AC.TeacherFinder.getStudentMeta() || {};
        for (const key of ["idNo", "cardNo", "name", "year", "semester", "section"]) {
          if (live[key]) info[key] = clean(live[key]);
        }
      } catch {}
    }

    if (doc) {
      for (const cell of doc.querySelectorAll("td, th")) {
        if (cell.querySelector("table")) continue;
        const text = clean(cell.textContent);
        if (!text || text.length > 120) continue;

        let label = text.toLowerCase().replace(/\s*:/g, ":");
        let val = "";

        let sib = cell.nextElementSibling;
        while (sib && !clean(sib.textContent)) sib = sib.nextElementSibling;
        if (sib && !sib.querySelector("table")) val = clean(sib.textContent);

        const inline = text.match(
          /^(id\s*no\.?|card\s*no\.?|student\s*id|name|student\s*name|year\s*level|year|yr\.?|semester|sem\.?|term|school\s*year|sy|s\.y\.|section)\s*:\s*(\S.*)$/i
        );
        if (inline) {
          label = `${inline[1].toLowerCase().replace(/\s+/g, " ")}:`;
          val = clean(inline[2]);
        }

        if (!val || /:$/.test(val)) continue;

        const field = LABEL_FIELDS.get(label);
        if (field && !info[field]) info[field] = val;
      }
    }

    return finalizeMeta(info);
  }

  function mergeStudentMeta(base, next) {
    if (!base) return next || { studentId: "", currentTerm: null };
    if (!next) return base;
    return finalizeMeta(Object.fromEntries(META_FIELDS.map((key) => [key, base[key] || next[key] || ""])));
  }

  function parseSemesterHeadingChronology(title) {
    const raw = clean(title);
    if (!raw) return { yearNum: null, termNum: null, syStart: null };
    const withoutSy = raw.replace(SY_RE_G, " ");
    const yearMatch = withoutSy.match(YEAR_HEADING_RE);
    const semMatch = withoutSy.match(SEM_HEADING_RE);

    return {
      yearNum: yearMatch ? parseYearNumber(yearMatch[1] || yearMatch[2]) : null,
      termNum: semMatch ? parseTermNumber(semMatch[1] || semMatch[2] || semMatch[3]) : null,
      syStart: parseSyStart(raw),
    };
  }

  function isSemesterBeforeCurrent(sem, current = activeCurrentTerm) {
    if (!sem || !current) return false;
    const card = parseSemesterHeadingChronology(sem.title);

    const before = (cardValue, currentValue) =>
      cardValue !== currentValue
        ? cardValue < currentValue
        : card.termNum != null && current.termNum != null && card.termNum < current.termNum;

    if (card.yearNum != null && current.yearNum != null) return before(card.yearNum, current.yearNum);
    if (card.syStart != null && current.syStart != null) return before(card.syStart, current.syStart);

    return (
      card.yearNum == null &&
      card.syStart == null &&
      card.termNum != null &&
      current.yearNum === 1 &&
      current.termNum != null &&
      card.termNum < current.termNum
    );
  }

  function isSemesterOfficial(sem) {
    if (!sem || !Array.isArray(sem.subjects) || !sem.subjects.length) return false;
    if (isSemesterBeforeCurrent(sem)) return true;
    const counted = sem.subjects.filter((s) => !isDefaultNonQpi(s.code));
    return (counted.length ? counted : sem.subjects).every((s) => Boolean(s.originalGrade));
  }

  const isSemesterUnlocked = (sem) => sem?.unlocked === true && isSemesterOfficial(sem);

  const isSemesterLocked = (sem) => isSemesterOfficial(sem) && sem.unlocked !== true;

  const isSubjectLocked = (sem, subj) =>
    !isSemesterUnlocked(sem) && (isSemesterOfficial(sem) || Boolean(subj.originalGrade));

  const hasSimulatedEdits = (sem) => sem.subjects.some((s) => s.grade !== (s.originalGrade || ""));

  function restoreOfficialGrades(sem) {
    sem.enabled = true;
    for (const subj of sem.subjects) subj.grade = subj.originalGrade || "";
  }

  function enforceSisLockState(semesters) {
    if (!Array.isArray(semesters)) return;
    for (const sem of semesters) {
      const official = isSemesterOfficial(sem);
      if (!official) sem.unlocked = false;
      if (official && sem.unlocked === true) continue;
      if (official) sem.enabled = true;
      for (const subj of sem.subjects || []) {
        if (official || subj.originalGrade) subj.grade = subj.originalGrade || "";
      }
    }
  }

  const stateKeyFor = (studentId) => (studentId ? `${STATE_KEY}::${studentId}` : STATE_KEY);

  function sanitizeCurrentTerm(raw) {
    if (!raw || typeof raw !== "object") return null;
    const yearNum = Number.isInteger(raw.yearNum) && raw.yearNum >= 1 && raw.yearNum <= 5 ? raw.yearNum : null;
    const termNum = Number.isInteger(raw.termNum) && raw.termNum >= 1 && raw.termNum <= 3 ? raw.termNum : null;
    const syStart = Number.isInteger(raw.syStart) && raw.syStart >= 2000 && raw.syStart <= 2100 ? raw.syStart : null;
    return yearNum != null || termNum != null || syStart != null ? { yearNum, termNum, syStart } : null;
  }

  function isSameStudentLegacyMatch(legacyRaw, incomingRaw) {
    const legacy = sanitizeSemesters(legacyRaw);
    const incoming = sanitizeSemesters(incomingRaw);
    if (!legacy.length || !incoming.length) return false;

    const legacyCodes = new Set(legacy.flatMap((s) => s.subjects.map((x) => x.code)));
    const incomingCodes = new Set(incoming.flatMap((s) => s.subjects.map((x) => x.code)));
    let overlap = 0;
    for (const c of incomingCodes) {
      if (legacyCodes.has(c)) overlap++;
    }
    if (overlap / Math.max(legacyCodes.size, incomingCodes.size) < 0.7) return false;

    const legacyGrades = new Map();
    for (const sem of legacy) {
      for (const s of sem.subjects) {
        if (s.originalGrade) legacyGrades.set(`${semKey(sem.title)}::${s.code}`, s.originalGrade);
      }
    }
    for (const sem of incoming) {
      for (const s of sem.subjects) {
        if (!s.originalGrade) continue;
        const prev = legacyGrades.get(`${semKey(sem.title)}::${s.code}`);
        if (prev && prev !== s.originalGrade) return false;
      }
    }
    return true;
  }

  function sanitizeSubject(raw) {
    if (!raw || typeof raw !== "object") return null;
    const code = clean(raw.code).toUpperCase();
    if (!code) return null;
    const units = Utils.toNumber(raw.units, 0);
    if (!(units > 0) || units > 12) return null;

    const title = clean(raw.title) || code;
    const originalGrade = normalizeLetterGrade(raw.originalGrade);

    return {
      code,
      title,
      units,
      isQpi: raw.qpiOverride === true && typeof raw.isQpi === "boolean" ? raw.isQpi : !isDefaultNonQpi(code),
      qpiOverride: raw.qpiOverride === true,
      grade: raw.grade === undefined ? originalGrade : normalizeLetterGrade(raw.grade),
      originalGrade,
    };
  }

  function sanitizeSemesters(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const sem of raw) {
      if (!sem || !Array.isArray(sem.subjects)) continue;
      const subjects = sem.subjects.map(sanitizeSubject).filter(Boolean);
      if (!subjects.length) continue;
      out.push({
        title: clean(sem.title) || "Semester",
        enabled: sem.enabled !== false,
        unlocked: sem.unlocked === true,
        subjects,
      });
    }
    return out;
  }

  function mergeSemesterPair(prev, inc, keepTitle) {
    const prevByCode = new Map((prev?.subjects || []).map((s) => [s.code, s]));
    const keepEdits = prev?.unlocked === true;
    const seen = new Set();

    const subjects = inc.subjects.map((s) => {
      seen.add(s.code);
      const old = prevByCode.get(s.code);
      if (!old) return { ...s };

      const originalGrade = s.originalGrade || old.originalGrade || "";
      const keepOverride = old.qpiOverride === true;
      const edited = keepEdits && old.grade !== (old.originalGrade || "");
      return {
        code: s.code,
        title: s.title && s.title !== s.code ? s.title : old.title,
        units: s.units,
        isQpi: keepOverride ? old.isQpi : s.isQpi,
        qpiOverride: keepOverride,
        originalGrade,
        grade: edited ? old.grade : originalGrade || old.grade || s.grade || "",
      };
    });

    for (const old of prev?.subjects || []) {
      if (!seen.has(old.code)) subjects.push({ ...old });
    }

    return {
      title: keepTitle && prev ? prev.title : inc.title,
      enabled: prev ? prev.enabled : true,
      unlocked: prev ? prev.unlocked === true : false,
      subjects,
    };
  }

  function mergeSemesters(existingRaw, incomingRaw, { incomingIsFallback = false } = {}) {
    const existing = sanitizeSemesters(existingRaw);
    let incoming = sanitizeSemesters(incomingRaw);
    if (!incoming.length) return existing;
    if (!existing.length) return incoming;

    if (incomingIsFallback) {
      const known = new Set(existing.flatMap((s) => s.subjects.map((x) => x.code)));
      incoming = incoming.filter((sem) => !sem.subjects.every((x) => known.has(x.code)));
      if (!incoming.length) return existing;
    }

    const used = new Set();
    const matchIdx = incoming.map((inc) => {
      const key = semKey(inc.title);
      let idx = existing.findIndex((e, i) => !used.has(i) && semKey(e.title) === key);

      if (idx === -1) {
        const codes = new Set(inc.subjects.map((s) => s.code));
        let best = -1;
        let bestScore = 0;
        existing.forEach((e, i) => {
          if (used.has(i) || isLegacyFallbackTitle(e.title)) return;
          const overlap = e.subjects.filter((s) => codes.has(s.code)).length;
          const score = overlap / Math.max(codes.size, e.subjects.length);
          if (overlap > 0 && score >= 0.5 && score > bestScore) {
            best = i;
            bestScore = score;
          }
        });
        idx = best;
      }

      if (idx !== -1) used.add(idx);
      return idx;
    });

    const merged = incoming.map((inc, k) =>
      mergeSemesterPair(matchIdx[k] === -1 ? null : existing[matchIdx[k]], inc, incomingIsFallback)
    );

    const byCode = new Map();
    merged.forEach((sem) => sem.subjects.forEach((s) => byCode.has(s.code) || byCode.set(s.code, s)));

    const leftovers = [];
    const leftoverByIdx = new Map();
    existing.forEach((e, i) => {
      if (used.has(i)) return;
      const stray = [];
      for (const s of e.subjects) {
        const target = byCode.get(s.code);
        if (!target) {
          stray.push(s);
          continue;
        }
        if (!target.originalGrade && !target.grade && s.grade) target.grade = s.grade;
        if (s.qpiOverride && !target.qpiOverride) {
          target.isQpi = s.isQpi;
          target.qpiOverride = true;
        }
      }
      if (stray.length) {
        const rest = { ...e, subjects: stray };
        leftovers.push(rest);
        leftoverByIdx.set(i, rest);
      }
    });

    if (incoming.length >= existing.length) return [...merged, ...leftovers];

    const bySaved = new Map();
    matchIdx.forEach((i, k) => i !== -1 && bySaved.set(i, merged[k]));
    return [
      ...existing.map((_, i) => bySaved.get(i) || leftoverByIdx.get(i)).filter(Boolean),
      ...merged.filter((_, k) => matchIdx[k] === -1),
    ];
  }

  function parseYearToken(raw) {
    const n = ordinal(clean(raw).toLowerCase());
    return n ? `${["1st", "2nd", "3rd", "4th", "5th"][n - 1]} Yr.` : "";
  }

  function parseSemToken(raw) {
    const t = clean(raw).toLowerCase();
    if (/^(summer|intersession|midyear)$/.test(t)) return "Summer";
    const n = ordinal(t);
    return n && n <= 3 ? `${["1st", "2nd", "3rd"][n - 1]} Semester` : "";
  }

  function normalizeSemesterHeading(rawText, fallbackYearLabel = "") {
    const text = clean(rawText)
      .replace(/[(\[]\s*\d+(?:\.\d+)?\s*units?\s*[)\]]/gi, "")
      .replace(/[:\-–—]+$/, "")
      .trim();

    if (!text || text.length > 85) return null;
    if (/\b(total units|cumulative qpi|sem qpi|social formation)\b/i.test(text)) return null;
    if (CODE_LIKE_HEADING_RE.test(text)) return null;

    const yearMatch = text.match(YEAR_HEADING_RE);
    const semMatch = text.match(SEM_HEADING_RE);
    const syMatch = text.match(/\b(20\d{2}\s*-\s*20\d{2})\b/);

    if (!yearMatch && !semMatch) return null;

    const yearLabel = yearMatch ? parseYearToken(yearMatch[1] || yearMatch[2]) : "";
    const semLabel = semMatch ? parseSemToken(semMatch[1] || semMatch[2] || semMatch[3]) : "";

    if (yearLabel && semLabel) return { heading: `${yearLabel} — ${semLabel}`, yearLabel, hasSem: true };
    if (syMatch && semLabel) {
      return { heading: `${syMatch[1].replace(/\s+/g, "")} — ${semLabel}`, yearLabel: "", hasSem: true };
    }
    if (semLabel) {
      const prefix = fallbackYearLabel ? `${fallbackYearLabel} — ` : "";
      return { heading: `${prefix}${semLabel}`, yearLabel: fallbackYearLabel, hasSem: true };
    }
    if (yearLabel) return { heading: yearLabel, yearLabel, hasSem: false };

    return null;
  }

  function solveMinimumGrades(fixedPoints, fixedUnits, variableCourses, targetQpi) {
    const totalVarUnits = variableCourses.reduce((sum, c) => sum + c.units, 0);
    const totalAllUnits = fixedUnits + totalVarUnits;

    if (totalVarUnits <= 0) {
      const currentQpi = fixedUnits > 0 ? fixedPoints / fixedUnits : 0;
      return {
        status: currentQpi + EPS >= targetQpi ? "achieved" : "no_units",
        maxPossibleQpi: currentQpi,
        assignments: [],
      };
    }

    const neededVarPoints = targetQpi * totalAllUnits - fixedPoints;
    const maxVarPoints = totalVarUnits * 4.0;
    const maxPossibleQpi = (fixedPoints + maxVarPoints) / totalAllUnits;

    if (neededVarPoints <= totalVarUnits * 1.0 + EPS) {
      return {
        status: "trivial",
        maxPossibleQpi,
        assignments: variableCourses.map((c) => ({ ...c, assigned: "D" })),
      };
    }

    if (neededVarPoints > maxVarPoints + EPS) {
      return { status: "impossible", maxPossibleQpi, assignments: [] };
    }

    let baseIdx = 0;
    for (let t = 0; t < SOLVER_TIERS.length - 1; t++) {
      if (totalVarUnits * SOLVER_TIERS[t].pts < neededVarPoints - EPS) baseIdx = t;
    }

    const tierIndices = variableCourses.map(() => baseIdx);
    let currentVarPoints = totalVarUnits * SOLVER_TIERS[baseIdx].pts;

    while (currentVarPoints < neededVarPoints - EPS) {
      const minTier = Math.min(...tierIndices);
      if (minTier >= SOLVER_TIERS.length - 1) break;

      const candidates = [];
      for (let i = 0; i < variableCourses.length; i++) {
        if (tierIndices[i] !== minTier) continue;
        const { units } = variableCourses[i];
        candidates.push({ idx: i, units, stepGain: units * (SOLVER_TIERS[minTier + 1].pts - SOLVER_TIERS[minTier].pts) });
      }
      if (!candidates.length) break;

      const deficit = neededVarPoints - currentVarPoints;
      const exactFit = candidates
        .filter((c) => c.stepGain >= deficit - EPS)
        .sort((a, b) => a.stepGain - b.stepGain)[0];

      const chosen = exactFit || candidates.sort((a, b) => b.units - a.units)[0];
      tierIndices[chosen.idx] += 1;
      currentVarPoints += chosen.stepGain;
    }

    return {
      status: "feasible",
      maxPossibleQpi,
      assignments: variableCourses.map((c, i) => ({ ...c, assigned: SOLVER_TIERS[tierIndices[i]].letter })),
    };
  }

  function cellText(cell) {
    const text = clean(cell.textContent);
    if (text) return text;
    const field = cell.querySelector(
      "input:not([type='hidden']):not([type='checkbox']):not([type='radio']), textarea"
    );
    return field ? clean(field.value) : "";
  }

  function toUnitValue(text) {
    if (!/^\d+(?:\.\d+)?$/.test(text)) return 0;
    const num = parseFloat(text);
    return num > 0 && num <= 12 ? num : 0;
  }

  function detectHeaderColumns(cells) {
    const cols = { width: cells.length, title: -1, units: -1, unitsTotal: -1, grade: -1 };
    let gradeScore = -1;
    let hits = 0;

    cells.forEach((text, i) => {
      const t = text
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!t || t.length > 40) return;

      if (/\b(?:descriptive title|description|title|course name|subject name)\b/.test(t)) {
        if (cols.title < 0) {
          cols.title = i;
          hits++;
        }
      } else if (/\b(?:grade|rating)\b/.test(t)) {
        const score = /\bfinal\b/.test(t) ? 2 : /\b(?:mid|midterm|prelim|tentative|equivalent|equiv)\b/.test(t) ? 0 : 1;
        if (score > gradeScore) {
          if (cols.grade < 0) hits++;
          cols.grade = i;
          gradeScore = score;
        }
      } else if (/\b(?:units?|credits?)\b/.test(t)) {
        if (/\btotal\b/.test(t)) {
          if (cols.unitsTotal < 0) {
            cols.unitsTotal = i;
            hits++;
          }
        } else if (!/\b(?:lec|lab|lecture|laboratory)\b/.test(t) && cols.units < 0) {
          cols.units = i;
          hits++;
        }
      }
    });

    return hits >= 2 && (cols.grade >= 0 || cols.units >= 0 || cols.unitsTotal >= 0) ? cols : null;
  }

  function guessRowFields(node, cells, codeIdx) {
    let title = "";
    const unitCandidates = [];
    let grade = "";

    for (let i = codeIdx + 1; i < cells.length; i++) {
      const val = cells[i];
      if (!val) continue;

      const maybeGrade = normalizeLetterGrade(val);
      if (maybeGrade) {
        grade = maybeGrade;
        continue;
      }

      if (/^\d+(?:\.\d+)?$/.test(val)) {
        const num = parseFloat(val);
        if (num > 0 && num <= 12) unitCandidates.push(num);
        continue;
      }

      if (
        !title &&
        val.length >= 3 &&
        !/^(passed|failed|taken|enrolled|credited|yes|no|n\/a|none|inc|wp|w)$/i.test(val)
      ) {
        title = val;
      }
    }

    if (!grade) {
      for (const badge of node.querySelectorAll("span, strong, b, td")) {
        const bText = clean(badge.textContent);
        if (bText.length > 4) continue;
        const g = normalizeLetterGrade(bText);
        if (g) {
          grade = g;
          break;
        }
      }
    }

    let units = 0;
    if (unitCandidates.length === 1) {
      units = unitCandidates[0];
    } else if (unitCandidates.length >= 2) {
      units =
        unitCandidates.length >= 3 && Math.abs(unitCandidates[0] + unitCandidates[1] - unitCandidates[2]) < 0.01
          ? unitCandidates[2]
          : unitCandidates[unitCandidates.length - 1];
    }

    return { title, units, grade };
  }

  function applyMappedColumns(cols, cells, codeIdx, guess) {
    const pick = (idx) => (idx >= 0 && idx !== codeIdx && idx < cells.length ? cells[idx] : "");
    const unitCol = cols.unitsTotal >= 0 ? cols.unitsTotal : cols.units;
    const mappedTitle = pick(cols.title);
    return {
      title: mappedTitle.length >= 3 ? mappedTitle : guess.title,
      units: toUnitValue(pick(unitCol)) || guess.units,
      grade: cols.grade >= 0 ? normalizeLetterGrade(pick(cols.grade)) : guess.grade,
    };
  }

  function parseCurriculumDocument(doc) {
    const semMap = new Map();
    const seenSubjectKeys = new Set();
    const tableCols = new WeakMap();
    let currentSemTitle = null;
    let lastYearLabel = "";

    const applyHeadingCandidate = (rawText) => {
      const parsed = normalizeSemesterHeading(rawText, lastYearLabel);
      if (!parsed) return false;
      if (parsed.yearLabel) lastYearLabel = parsed.yearLabel;
      if (parsed.hasSem || !currentSemTitle) currentSemTitle = parsed.heading;
      return true;
    };

    const getOrCreateSem = (title) => {
      const key = title || "1st Yr. — 1st Semester";
      if (!semMap.has(key)) semMap.set(key, { title: key, enabled: true, subjects: [] });
      return semMap.get(key);
    };

    const nodes = doc.querySelectorAll(
      "h1, h2, h3, h4, h5, h6, caption, legend, p, div, span, strong, b, label, tr"
    );

    for (const node of nodes) {
      if (node.tagName !== "TR") {
        if (node.closest("tr") || node.querySelector("table, tr")) continue;
        applyHeadingCandidate(node.textContent);
        continue;
      }

      const cells = Array.from(node.querySelectorAll("th, td")).map(cellText);
      const nonEmptyCells = cells.filter(Boolean);
      if (!nonEmptyCells.length) continue;

      let codeIdx = -1;
      let code = "";
      for (let i = 0; i < Math.min(3, cells.length); i++) {
        const candidate = cells[i].replace(/\*+/g, "").trim();
        if (SUBJECT_CODE_RE.test(candidate)) {
          codeIdx = i;
          code = candidate.toUpperCase();
          break;
        }
      }

      if (codeIdx === -1) {
        const header = detectHeaderColumns(cells);
        if (header) {
          const table = node.closest("table");
          if (table) tableCols.set(table, header);
          continue;
        }

        const candidates = [nonEmptyCells.slice(0, 2).join(" "), nonEmptyCells[0], nonEmptyCells.join(" ")];
        for (const cand of candidates) {
          if (cand && applyHeadingCandidate(cand)) break;
        }
        continue;
      }

      if (codeIdx > 0) {
        const prefixText = cells.slice(0, codeIdx).filter(Boolean).join(" ");
        if (prefixText) applyHeadingCandidate(prefixText);
      }

      const cols = tableCols.get(node.closest("table"));
      const mapped = cols && cols.width === cells.length ? cols : null;
      const guess = guessRowFields(node, cells, codeIdx);
      const { title, units, grade } = mapped ? applyMappedColumns(mapped, cells, codeIdx, guess) : guess;

      if (units <= 0) continue;

      const sem = getOrCreateSem(currentSemTitle);
      const dedupeKey = `${sem.title}::${code}`;
      if (seenSubjectKeys.has(dedupeKey)) continue;
      seenSubjectKeys.add(dedupeKey);

      sem.subjects.push({
        code,
        title: title || code,
        units,
        isQpi: !isDefaultNonQpi(code),
        grade,
        originalGrade: grade,
      });
    }

    return Array.from(semMap.values()).filter((s) => s.subjects.length > 0);
  }

  const AUTH_PATH_RE =
    /(?:^|[\/_.-])(?:login|log-in|signin|sign-in|logout|log-out|signout|sign-out|logoff)(?:$|[\/_.?-])/i;
  const MUTATE_PATH_RE =
    /(?:^|[\/_.-])(?:password|forgot|reset|delete|remove|destroy|cancel|withdraw|unenroll|deactivate|purge)(?:$|[\/_.?-])/i;
  const ACCOUNT_PATH_RE = /^\/(?:user|admin)(?:\/|$)/i;
  const UNSAFE_QUERY_RE = /(?:^|[?&])(?:op|action|confirm|token|destination|delete|remove|logout)=/i;
  const UNSAFE_LABEL_RE =
    /\b(?:log\s*out|sign\s*out|log\s*off|reset|delete|remove|cancel|withdraw|unenroll|clear)\b/i;
  const WANTED_LINK_RE = /(curriculum|grade|prospectus|evaluation|checklist|enrollment)/i;
  const OWN_UI_SELECTOR = "#addu-qpi-modal, #addu-tf-panel, .addu-tf-modal-backdrop";

  function normalizeUrlKey(u) {
    const x = new URL(u.href);
    x.hash = "";
    return x.href.replace(/\/+$/, "");
  }

  function toSafeProbeUrl(href, label = "") {
    let u;
    try {
      u = new URL(href);
    } catch {
      return null;
    }
    if (!/^https?:$/.test(u.protocol) || u.origin !== location.origin) return null;
    if (AUTH_PATH_RE.test(u.pathname) || MUTATE_PATH_RE.test(u.pathname) || ACCOUNT_PATH_RE.test(u.pathname)) {
      return null;
    }
    if (UNSAFE_QUERY_RE.test(u.search)) return null;
    if (UNSAFE_LABEL_RE.test(clean(label))) return null;
    return u;
  }

  function buildCandidateUrls() {
    const seen = new Set([normalizeUrlKey(new URL(location.href))]);
    const urls = [];

    const direct = new URL(CURRICULUM_PATH, location.origin);
    const directKey = normalizeUrlKey(direct);
    if (!seen.has(directKey)) {
      seen.add(directKey);
      urls.push(direct.href);
    }

    const linked = [];
    for (const a of document.querySelectorAll("a[href]")) {
      if (a.closest(OWN_UI_SELECTOR)) continue;
      if (/^(?:javascript|mailto|tel|data):/i.test(a.getAttribute("href") || "")) continue;
      const label = clean(a.textContent);
      const u = toSafeProbeUrl(a.href, label);
      if (!u || !WANTED_LINK_RE.test(`${u.href} ${label}`)) continue;

      const key = normalizeUrlKey(u);
      if (seen.has(key)) continue;
      seen.add(key);

      const hint = `${u.pathname} ${label}`;
      linked.push({
        href: u.href.split("#")[0],
        rank: CURRICULUM_PAGE_RE.test(hint) ? 0 : /grade/i.test(hint) ? 1 : 2,
        order: linked.length,
      });
    }

    linked.sort((a, b) => a.rank - b.rank || a.order - b.order);
    return [...urls, ...linked.map((l) => l.href)].slice(0, MAX_PROBE_URLS);
  }

  async function fetchHtml(url, { signal } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    const onOuterAbort = () => ctrl.abort();
    if (signal?.aborted) ctrl.abort();
    signal?.addEventListener("abort", onOuterAbort, { once: true });

    try {
      const res = await fetch(url, {
        method: "GET",
        credentials: "include",
        redirect: "follow",
        signal: ctrl.signal,
      });
      if (!res.ok) return null;

      try {
        const landed = new URL(res.url || url);
        if (
          landed.origin !== location.origin ||
          AUTH_PATH_RE.test(landed.pathname) ||
          ACCOUNT_PATH_RE.test(landed.pathname)
        ) {
          return null;
        }
      } catch {
        return null;
      }

      const type = res.headers.get("content-type") || "";
      if (type && !/html|xml/i.test(type)) return null;
      return await res.text();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  function snapshotLiveDocument() {
    const clone = document.documentElement.cloneNode(true);
    clone
      .querySelectorAll(`${OWN_UI_SELECTOR}, .addu-ls-lightbox, script, style, noscript`)
      .forEach((n) => n.remove());
    return clone;
  }

  const countSubjects = (semesters) => semesters.reduce((sum, s) => sum + s.subjects.length, 0);

  const countOfficialGrades = (semesters) =>
    semesters.reduce((sum, s) => sum + s.subjects.filter((x) => x.originalGrade).length, 0);

  async function collectFromSis({ signal } = {}) {
    let bestCurriculum = [];
    let bestRank = 0;
    let sawCurriculum = false;
    let studentMeta = { studentId: "", currentTerm: null };
    const gradeLookupByCode = new Map();

    const pathOf = (hint) => {
      try {
        return new URL(hint, location.href).pathname;
      } catch {
        return String(hint || "");
      }
    };

    const rankSource = (hint, parsed) => {
      const path = pathOf(hint);
      if (/^\/curriculum\/?$/i.test(path)) return 4;
      if (CURRICULUM_PAGE_RE.test(path)) return 3;
      return parsed.length > 1 ? 2 : 1;
    };

    const absorbDoc = (doc, sourceHint = "", isLive = false) => {
      studentMeta = mergeStudentMeta(studentMeta, extractStudentMeta(doc, isLive));
      const parsed = parseCurriculumDocument(doc);
      if (!parsed.length) return;

      for (const sem of parsed) {
        for (const subj of sem.subjects) {
          if (!subj.grade) continue;
          if (!gradeLookupByCode.has(subj.code)) gradeLookupByCode.set(subj.code, new Set());
          gradeLookupByCode.get(subj.code).add(subj.grade);
        }
      }

      const rank = rankSource(sourceHint, parsed);
      if (rank >= 3) sawCurriculum = true;

      const better =
        !bestCurriculum.length ||
        rank > bestRank ||
        (rank === bestRank &&
          rank >= 2 &&
          (parsed.length > bestCurriculum.length || countSubjects(parsed) > countSubjects(bestCurriculum)));
      if (better) {
        bestCurriculum = parsed;
        bestRank = rank;
      }
    };

    absorbDoc(snapshotLiveDocument(), location.href, true);

    const urls = buildCandidateUrls();
    for (let i = 0; i < urls.length; i += PROBE_BATCH) {
      if (signal?.aborted) break;
      const batch = urls.slice(i, i + PROBE_BATCH);
      const pages = await Promise.all(batch.map(async (url) => ({ url, html: await fetchHtml(url, { signal }) })));
      for (const { url, html } of pages) {
        if (!html || /type=["']password["']/i.test(html)) continue;
        absorbDoc(new DOMParser().parseFromString(html, "text/html"), url, false);
      }
    }

    if (bestCurriculum.length && gradeLookupByCode.size > 0) {
      for (const sem of bestCurriculum) {
        if (studentMeta.currentTerm && !isSemesterBeforeCurrent(sem, studentMeta.currentTerm)) continue;
        for (const subj of sem.subjects) {
          const known = gradeLookupByCode.get(subj.code);
          if (subj.grade || !known || known.size !== 1) continue;
          const [g] = known;
          subj.grade = g;
          subj.originalGrade = g;
        }
      }
    }

    let usedFallback = false;
    if (!signal?.aborted) {
      const rawActive = await Storage.get("addu_active_schedule", null);
      const active = Utils.normalizeSavedSchedule(rawActive);
      const activeMeta = rawActive?.meta || active?.meta || {};
      const activeStudentId = buildStudentIdentity(activeMeta);
      const belongsToOtherStudent =
        Boolean(studentMeta.studentId && activeStudentId) && studentMeta.studentId !== activeStudentId;

      if (!belongsToOtherStudent) {
        studentMeta = mergeStudentMeta(studentMeta, {
          idNo: clean(activeMeta.idNo),
          cardNo: clean(activeMeta.cardNo),
          name: clean(activeMeta.name),
          year: clean(activeMeta.year),
          semester: clean(activeMeta.semester || active?.term),
          section: clean(activeMeta.section),
        });
      }

      if (!bestCurriculum.length && !belongsToOtherStudent && active?.classes?.length) {
        usedFallback = true;
        bestCurriculum = [
          {
            title: clean(active.term) || "Current Enrolled Semester",
            enabled: true,
            subjects: active.classes
              .map((c) => {
                const code = clean(c.subject || c.code);
                const title = clean(c.title || c.description) || code;
                return {
                  code,
                  title,
                  units: Utils.toNumber(c.units, 0) || 3,
                  isQpi: !isDefaultNonQpi(code),
                  grade: "",
                  originalGrade: "",
                };
              })
              .filter((s) => s.code),
          },
        ];
      }
    }

    return { semesters: bestCurriculum, usedFallback, studentMeta, sawCurriculum };
  }

  function computeStats(semesters) {
    let gradedPoints = 0;
    let gradedUnits = 0;
    let remainingUnits = 0;
    let activeTotalUnits = 0;
    let hasFail = false;

    const semStats = semesters.map((sem) => {
      let semPoints = 0;
      let semGradedUnits = 0;
      let semTotalQpiUnits = 0;
      let semHasFail = false;

      for (const subj of sem.subjects) {
        if (!subj.isQpi || subj.grade === "WP") continue;

        semTotalQpiUnits += subj.units;
        const pts = GRADE_POINTS[subj.grade];
        if (pts !== undefined) {
          semPoints += pts * subj.units;
          semGradedUnits += subj.units;
          if (isFailGrade(subj.grade)) {
            semHasFail = true;
            if (sem.enabled) hasFail = true;
          }
          if (sem.enabled) {
            gradedPoints += pts * subj.units;
            gradedUnits += subj.units;
            activeTotalUnits += subj.units;
          }
        } else if (sem.enabled && !isSubjectLocked(sem, subj)) {
          remainingUnits += subj.units;
          activeTotalUnits += subj.units;
        }
      }

      return {
        semGradedUnits,
        semTotalQpiUnits,
        semHasFail,
        semQpi: semGradedUnits > 0 ? semPoints / semGradedUnits : 0,
      };
    });

    return {
      gradedPoints,
      gradedUnits,
      remainingUnits,
      activeTotalUnits,
      hasFail,
      cumQpi: gradedUnits > 0 ? gradedPoints / gradedUnits : 0,
      semStats,
    };
  }

  function collectSemesterSolveInputs(sem, sIdx) {
    const ungraded = [];
    const allEditable = [];
    let finalizedPts = 0;
    let finalizedUnits = 0;
    let simPts = 0;
    let simUnits = 0;
    let editableUnits = 0;
    let lockedFail = false;
    let simFail = false;

    sem.subjects.forEach((subj, jIdx) => {
      if (!subj.isQpi || subj.grade === "WP") return;
      const pts = GRADE_POINTS[subj.grade];

      if (isSubjectLocked(sem, subj)) {
        if (pts !== undefined) {
          finalizedPts += pts * subj.units;
          finalizedUnits += subj.units;
          if (isFailGrade(subj.grade)) lockedFail = true;
        }
        return;
      }

      const course = { semIdx: sIdx, subjIdx: jIdx, code: subj.code, units: subj.units };
      allEditable.push(course);
      editableUnits += subj.units;
      if (pts === undefined) {
        ungraded.push(course);
      } else {
        simPts += pts * subj.units;
        simUnits += subj.units;
        if (isFailGrade(subj.grade)) simFail = true;
      }
    });

    const partial = ungraded.length > 0 && ungraded.length < allEditable.length;
    return {
      targets: partial ? ungraded : allEditable,
      fixedPts: finalizedPts + (partial ? simPts : 0),
      fixedUnits: finalizedUnits + (partial ? simUnits : 0),
      fixedFail: lockedFail || (partial && simFail),
      potentialUnits: finalizedUnits + editableUnits,
    };
  }

  const isSolvable = (sol) => (sol?.status === "feasible" || sol?.status === "trivial") && sol.assignments.length > 0;

  function describeSemChip(label, target, st, locked, sol, inputs) {
    const eligible = st.semGradedUnits >= MIN_HONOR_UNITS && !st.semHasFail;
    const achieved = eligible && st.semQpi + EPS >= target;
    let alert = "";
    let alertTitle = "";

    if (!locked && !achieved && st.semTotalQpiUnits > 0) {
      if (inputs?.fixedFail) {
        alert = `⚠ ${label} disqualified (F/FD)`;
        alertTitle = `An F or FD disqualifies this semester from ${label}.`;
      } else if ((inputs?.potentialUnits ?? 0) < MIN_HONOR_UNITS) {
        alert = `⚠ ${label} needs ${MIN_HONOR_UNITS} graded units`;
        alertTitle = `Only ${fmtUnits(inputs?.potentialUnits ?? 0)} graded QPI units are possible; ${MIN_HONOR_UNITS} are required.`;
      } else if (sol?.status === "impossible" || sol?.status === "no_units") {
        alert = `⚠ ${label} unreachable`;
        alertTitle = `${target.toFixed(2)} can't be reached with the remaining units.`;
      }
    }

    return {
      hidden: locked || st.semTotalQpiUnits === 0,
      alert,
      alertTitle,
      canFill: !locked && !achieved && !alert && isSolvable(sol),
      idleTitle: achieved ? `Already at ${label}` : `Fill minimum grades for ${label}`,
    };
  }

  function computeHonorPlan(semesters, stats, ui) {
    const unlocked = semesters.flatMap((s, idx) => (isSemesterLocked(s) ? [] : [idx]));

    if (unlocked.length > 0 && (ui.honorFromSemIdx === -1 || !unlocked.includes(ui.honorFromSemIdx))) {
      ui.honorFromSemIdx = unlocked[0];
    }

    const chosenHonor = LATIN_HONORS.find((h) => h.id === ui.honorId) || LATIN_HONORS[0];
    const effectiveScope =
      ui.honorScope === "ungraded" && stats.remainingUnits === 0 && unlocked.length > 0
        ? "from_sem"
        : ui.honorScope;

    let fixedPts = 0;
    let fixedUnits = 0;
    const variableCourses = [];
    let fixedFail = false;

    semesters.forEach((sem, sIdx) => {
      if (!sem.enabled) return;
      sem.subjects.forEach((subj, jIdx) => {
        if (!subj.isQpi || subj.grade === "WP") return;
        const pts = GRADE_POINTS[subj.grade];
        const isVariable =
          !isSubjectLocked(sem, subj) &&
          (effectiveScope === "ungraded" ? pts === undefined : sIdx >= ui.honorFromSemIdx);

        if (isVariable) {
          variableCourses.push({ semIdx: sIdx, subjIdx: jIdx, code: subj.code, units: subj.units });
        } else if (pts !== undefined) {
          fixedPts += pts * subj.units;
          fixedUnits += subj.units;
          if (isFailGrade(subj.grade)) fixedFail = true;
        }
      });
    });

    const latinSolution = fixedFail
      ? { status: "disqualified", maxPossibleQpi: 0, assignments: [] }
      : solveMinimumGrades(fixedPts, fixedUnits, variableCourses, chosenHonor.target);
    return {
      unlocked,
      chosenHonor,
      effectiveScope,
      varUnitsSum: variableCourses.reduce((s, c) => s + c.units, 0),
      latinSolution,
      canApply: isSolvable(latinSolution),
    };
  }

  function buildSubjectRow(subj, sIdx, jIdx) {
    const key = `${sIdx}:${jIdx}`;
    return `
      <div class="addu-qpi-subj-row">
        <div class="addu-qpi-subj-info">
          <div class="addu-qpi-subj-top">
            <strong>${esc(subj.code)}</strong>
            <button type="button" class="addu-qpi-credit-pill" data-toggle-qpi="${key}" aria-pressed="false"></button>
          </div>
          <span>${esc(subj.title)}</span>
        </div>
        <select class="addu-tf-select addu-tf-select--xs" data-grade-sel="${key}" aria-label="${escAttr(
      `Grade for ${subj.code}`
    )}">${GRADE_OPTIONS_HTML}</select>
      </div>`;
  }

  function buildChip(kind, label, sIdx) {
    return `
      <div class="addu-qpi-sem-calc-chip" data-chip="${kind}">
        <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-sem-fill-${kind}="${sIdx}">Fill ${esc(label)}</button>
        <span class="addu-qpi-honor-pill is-hard" data-chip-alert hidden></span>
      </div>`;
  }

  function buildSemesterCard(sem, sIdx) {
    return `
      <div class="addu-qpi-sem-card">
        <div class="addu-qpi-sem-head">
          <label class="addu-qpi-sem-toggle">
            <input type="checkbox" data-sem-toggle="${sIdx}" aria-label="${escAttr(
      `Include ${sem.title} in the cumulative QPI`
    )}" />
            <strong>${esc(sem.title)}</strong>
            <span class="addu-qpi-lock-badge" data-sem-lock hidden title="Locked to official SIS grades">SIS locked</span>
          </label>
          <div class="addu-qpi-sem-qpi-box">
            <span class="addu-qpi-sem-metric">Sem QPI: <strong data-sem-qpi>0.00</strong></span>
            <span class="addu-qpi-sem-metric">Units: <strong data-sem-units>0/0</strong></span>
            <span class="addu-qpi-sem-standing" data-sem-standing>No grades</span>
          </div>
          <button type="button" class="addu-tf-btn addu-tf-btn--xs addu-qpi-lock-btn" data-sem-lock-toggle="${sIdx}" aria-label="${escAttr(
      `Unlock ${sem.title} to simulate grades`
    )}" hidden>🔓 Unlock</button>
          <button type="button" class="addu-tf-btn addu-qpi-collapse" data-sem-collapse="${sIdx}" aria-label="${escAttr(`Show or hide courses in ${sem.title}`)}">▾</button>
        </div>

        <div class="addu-qpi-sem-honors-strip">
          ${buildChip("dl", "DL", sIdx)}
          ${buildChip("pl", "PL", sIdx)}
          <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-sem-reset="${sIdx}" hidden>Reset Sem</button>
        </div>

        <div class="addu-qpi-subj-grid">
          ${sem.subjects.map((subj, jIdx) => buildSubjectRow(subj, sIdx, jIdx)).join("")}
        </div>
      </div>`;
  }

  let activeClose = null;

  const structureKey = (list) =>
    JSON.stringify(list.map((s) => [s.title, s.subjects.map((x) => [x.code, x.title])]));

  async function openModal() {
    activeClose?.();

    let semesters = [];
    let liveMeta = extractStudentMeta(snapshotLiveDocument(), true);
    const meta = {
      lastSyncAt: 0,
      studentId: liveMeta.studentId || "",
      currentTerm: liveMeta.currentTerm || null,
    };
    activeCurrentTerm = meta.currentTerm;
    const ui = { honorId: "cum", honorScope: "ungraded", honorFromSemIdx: -1, open: {} };

    let closed = false;
    let loadingInitial = true;
    let syncing = false;
    let syncAbort = null;
    let dirty = false;
    let saveTimer = null;
    let fromSemSig = "";
    let lastHonorPlan = null;
    let cardEls = [];

    const overlay = document.createElement("div");
    overlay.id = "addu-qpi-modal";
    overlay.className = "addu-tf-modal-backdrop";
    overlay.innerHTML = `
      <div class="addu-tf-modal addu-tf-modal--wide addu-qpi-shell" role="dialog" aria-modal="true" aria-labelledby="addu-qpi-title" aria-describedby="addu-qpi-desc">
        <div class="addu-tf-modal-header">
          <div class="addu-qpi-header-copy">
            <h3 id="addu-qpi-title">QPI &amp; Honors</h3>
            <p id="addu-qpi-desc">Try grades and see where you land. DL 3.40 · PL 3.70. Passed terms stay locked to official SIS grades until you unlock them.</p>
          </div>
          <div class="addu-qpi-toolbar-right">
            <button type="button" id="addu-qpi-sync" class="addu-tf-btn" title="Re-read your recorded grades from SIS">Sync SIS</button>
            <button type="button" id="addu-qpi-close" class="addu-tf-close-btn" aria-label="Close">✕</button>
          </div>
        </div>

        <div id="addu-qpi-status" class="addu-qpi-status" role="status" aria-live="polite"></div>

        <div id="addu-qpi-loading" class="addu-qpi-loading" role="status" aria-live="polite">
          <span class="addu-qpi-spinner" aria-hidden="true"></span>
          <span id="addu-qpi-loading-label">Loading grades…</span>
          <div class="addu-qpi-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>
        </div>

        <p id="addu-qpi-empty" class="addu-tf-muted addu-qpi-empty" hidden>No grades found. Open your <strong>Grades</strong> or <strong>Curriculum</strong> page in SIS, then reopen.</p>

        <div id="addu-qpi-content" hidden>
          <div id="addu-qpi-summary" class="addu-qpi-summary-bar">
            <div class="addu-qpi-stat-tile is-main"><span>Cumulative QPI</span><strong data-stat="cum">0.00</strong></div>
            <div class="addu-qpi-stat-tile is-standing"><span>Honors standing</span><strong data-stat="honor">—</strong></div>
            <div class="addu-qpi-stat-tile"><span>Graded units</span><strong data-stat="graded">0</strong></div>
            <div class="addu-qpi-stat-tile"><span>Remaining units</span><strong data-stat="remaining">0</strong></div>
            <div class="addu-qpi-stat-tile"><span>Total units</span><strong data-stat="active">0</strong></div>
          </div>

          <div id="addu-qpi-targets" class="addu-qpi-targets-grid">
            ${TARGET_CARDS.map(
              (t) => `
              <button type="button" class="addu-qpi-target-card" aria-pressed="false">
                <span class="addu-qpi-target-title">${esc(t.title)}</span>
                <span class="addu-qpi-target-val">—</span>
              </button>`
            ).join("")}
          </div>

          <div id="addu-qpi-honor-calc" class="addu-qpi-honor-calc-box">
            <div class="addu-qpi-honor-calc-head">
              <div class="addu-qpi-honor-controls">
                <strong>Minimum grades needed</strong>
                <select id="addu-latin-scope-sel" class="addu-tf-select addu-tf-select--xs" aria-label="Which grades to solve for">
                  <option value="ungraded">Ungraded only (0u)</option>
                  <option value="from_sem">From a semester onward</option>
                </select>
                <select id="addu-latin-from-sem" class="addu-tf-select addu-tf-select--xs" aria-label="First semester to solve from"></select>
              </div>
              <div class="addu-qpi-honor-result">
                <button type="button" id="addu-latin-apply-btn" class="addu-tf-btn addu-tf-btn--primary" disabled>Auto-fill</button>
              </div>
            </div>
            <div class="addu-qpi-honor-msg" id="addu-latin-pill" role="status"></div>
          </div>

          <div class="addu-qpi-bulk">
            <strong>Semesters</strong>
            <button type="button" id="addu-qpi-enable-all" class="addu-tf-btn">Enable all</button>
            <button type="button" id="addu-qpi-disable-all" class="addu-tf-btn" title="Turn off unlocked semesters">Disable unlocked</button>
            <button type="button" id="addu-qpi-reset-all" class="addu-tf-btn" title="Clear simulated grades">Reset unlocked</button>
            <button type="button" id="addu-qpi-lock-all" class="addu-tf-btn" title="Lock every passed term and restore its official SIS grades" hidden>Lock passed terms</button>
          </div>
          <div id="addu-qpi-semesters"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    document.dispatchEvent(new Event("addu-qpi-modal-open"));

    const $ = (sel) => overlay.querySelector(sel);
    const dialog = $(".addu-tf-modal");
    const statusEl = $("#addu-qpi-status");
    const loadingEl = $("#addu-qpi-loading");
    const loadingLabel = $("#addu-qpi-loading-label");
    const emptyEl = $("#addu-qpi-empty");
    const contentEl = $("#addu-qpi-content");
    const semsEl = $("#addu-qpi-semesters");
    const bulkBtns = ["#addu-qpi-enable-all", "#addu-qpi-disable-all", "#addu-qpi-reset-all"].map($);
    const syncBtn = $("#addu-qpi-sync");
    const lockAllBtn = $("#addu-qpi-lock-all");
    const statEls = {
      cum: $('[data-stat="cum"]'),
      graded: $('[data-stat="graded"]'),
      remaining: $('[data-stat="remaining"]'),
      active: $('[data-stat="active"]'),
      honor: $('[data-stat="honor"]'),
    };
    const targetEls = [...overlay.querySelectorAll("#addu-qpi-targets .addu-qpi-target-card")];
    const honorScopeSel = $("#addu-latin-scope-sel");
    const honorFromSel = $("#addu-latin-from-sem");
    const honorPill = $("#addu-latin-pill");
    const honorApplyBtn = $("#addu-latin-apply-btn");

    const setText = (el, text) => {
      if (el && el.textContent !== text) el.textContent = text;
    };
    const setHidden = (el, hidden) => {
      if (el && el.hidden !== hidden) el.hidden = hidden;
    };
    const setClass = (el, name, on) => {
      if (el && el.classList.contains(name) !== on) el.classList.toggle(name, on);
    };

    function setStatus(msg, kind = "") {
      statusEl.textContent = msg || "";
      statusEl.className = `addu-qpi-status${msg && kind ? ` is-${kind}` : ""}`;
    }

    const serialize = () => ({
      version: STATE_VERSION,
      studentId: meta.studentId,
      currentTerm: meta.currentTerm,
      lastSyncAt: meta.lastSyncAt,
      semesters,
    });

    function scheduleSave() {
      dirty = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        flushSave().catch(() => {});
      }, 250);
    }

    async function flushSave() {
      clearTimeout(saveTimer);
      saveTimer = null;
      if (!dirty) return;
      dirty = false;
      if (!semesters.length) return;
      await Storage.set(stateKeyFor(meta.studentId), serialize());
    }

    function close() {
      if (closed) return;
      closed = true;
      syncAbort?.abort();
      clearTimeout(saveTimer);
      if (dirty && semesters.length) {
        dirty = false;
        Storage.set(stateKeyFor(meta.studentId), serialize());
      }
      release();
      document.dispatchEvent(new Event("addu-qpi-modal-close"));
      overlay.remove();
      if (activeClose === close) activeClose = null;
    }
    activeClose = close;

    const release = Utils.modalA11y(overlay, { dialog, onClose: close, initialFocus: "#addu-qpi-close" });

    overlay.addEventListener("mousedown", (ev) => {
      if (ev.target === overlay) close();
    });
    $("#addu-qpi-close").onclick = close;

    function preserveUi(fn) {
      const top = dialog.scrollTop;
      const active = document.activeElement;
      let selector = null;

      if (active && overlay.contains(active)) {
        const attr = [...active.attributes].find((a) =>
          /^data-(?:sem-toggle|sem-collapse|sem-lock-toggle|grade-sel|toggle-qpi|sem-fill-dl|sem-fill-pl|sem-reset)$/.test(a.name)
        );
        if (attr) selector = `[${attr.name}="${attr.value}"]`;
        else if (active.id) selector = `#${CSS.escape(active.id)}`;
      }

      fn();

      dialog.scrollTop = top;
      if (selector) {
        const next = overlay.querySelector(selector);
        if (next && next !== document.activeElement) next.focus({ preventScroll: true });
      }
    }

    function syncVisibility() {
      const has = semesters.length > 0;
      const busy = loadingInitial || syncing;
      setHidden(loadingEl, !(busy && !has));
      setHidden(emptyEl, has || busy);
      setHidden(contentEl, !has);
      contentEl.setAttribute("aria-busy", syncing ? "true" : "false");
      bulkBtns.forEach((btn) => {
        btn.disabled = !has;
      });
      syncBtn.disabled = busy;
      setText(syncBtn, syncing ? "Syncing…" : "Sync SIS");
    }

    function updateSummary(stats) {
      setText(statEls.cum, stats.cumQpi.toFixed(2));
      setText(statEls.graded, fmtUnits(stats.gradedUnits));
      setText(statEls.remaining, fmtUnits(stats.remainingUnits));
      setText(statEls.active, fmtUnits(stats.activeTotalUnits));
      const standing = latinStanding(stats);
      setText(statEls.honor, standing);
      const tile = statEls.honor.parentElement;
      setClass(tile, "is-hard", stats.gradedUnits > 0 && stats.hasFail);
      setClass(tile, "is-ok", LATIN_HONORS.some((h) => h.name === standing));
    }

    function updateTargets(stats) {
      TARGET_CARDS.forEach((t, i) => {
        const card = targetEls[i];
        if (!card) return;

        const achieved = stats.gradedUnits > 0 && stats.cumQpi + EPS >= t.qpi;
        let text = "Achieved! ✓";
        let tone = "is-feasible";

        if (stats.hasFail) {
          tone = "is-hard";
          text = "Disqualified (F/FD)";
        } else if (!achieved) {
          tone = "is-hard";
          text = `Short (${(stats.cumQpi - t.qpi).toFixed(2)})`;
          if (stats.remainingUnits > 0) {
            const reqAvg = (t.qpi * stats.activeTotalUnits - stats.gradedPoints) / stats.remainingUnits;
            if (reqAvg <= 4.0 + EPS) {
              text = `Need ${Math.max(1.0, reqAvg).toFixed(2)} avg`;
              tone = "";
            }
          }
        }

        setClass(card, "is-feasible", tone === "is-feasible");
        setClass(card, "is-hard", tone === "is-hard");
        setText(card.querySelector(".addu-qpi-target-val"), text);
      });
    }

    function updateHonor(stats) {
      const plan = computeHonorPlan(semesters, stats, ui);
      lastHonorPlan = plan;
      const sol = plan.latinSolution;

      targetEls.forEach((el, i) => el.setAttribute("aria-pressed", String(LATIN_HONORS[i].id === plan.chosenHonor.id)));

      const ungradedOpt = honorScopeSel.querySelector('option[value="ungraded"]');
      const fromOpt = honorScopeSel.querySelector('option[value="from_sem"]');
      setText(ungradedOpt, `Ungraded only (${fmtUnits(stats.remainingUnits)}u)`);
      ungradedOpt.disabled = stats.remainingUnits === 0;
      fromOpt.disabled = plan.unlocked.length === 0;
      if (honorScopeSel.value !== plan.effectiveScope) honorScopeSel.value = plan.effectiveScope;

      const showFrom = plan.effectiveScope === "from_sem" && plan.unlocked.length > 0;
      honorFromSel.style.visibility = showFrom ? "visible" : "hidden";
      const sig = plan.unlocked.map((i) => `${i}:${semesters[i].title}`).join("|");
      if (sig !== fromSemSig) {
        fromSemSig = sig;
        honorFromSel.innerHTML = plan.unlocked
          .map((i) => `<option value="${i}">${esc(semesters[i].title)}</option>`)
          .join("");
      }
      if (showFrom && honorFromSel.value !== String(ui.honorFromSemIdx)) {
        honorFromSel.value = String(ui.honorFromSemIdx);
      }

      const disqualified = sol.status === "disqualified";
      const unreachable = sol.status === "impossible" || sol.status === "no_units";
      setText(
        honorPill,
        disqualified
          ? "⚠ Disqualified (F/FD on record)"
          : unreachable
            ? `⚠ Unreachable with ${fmtUnits(plan.varUnitsSum)}u left (max ${sol.maxPossibleQpi.toFixed(2)})`
            : ""
      );

      honorApplyBtn.disabled = !plan.canApply;
      honorApplyBtn.title = sol.status === "achieved" ? "Already achieved" : "";
    }

    function updateChip(chipEl, info) {
      if (!chipEl) return;
      setHidden(chipEl, info.hidden);
      const alertEl = chipEl.querySelector("[data-chip-alert]");
      setText(alertEl, info.alert);
      alertEl.title = info.alertTitle;
      setHidden(alertEl, !info.alert);
      const btn = chipEl.querySelector("button");
      btn.disabled = !info.canFill;
      btn.title = info.idleTitle;
    }

    function updateSemesters(stats) {
      semesters.forEach((sem, sIdx) => {
        const card = cardEls[sIdx];
        if (!card) return;

        const st = stats.semStats[sIdx];
        const official = isSemesterOfficial(sem);
        const locked = isSemesterLocked(sem);
        const unlockedPast = official && !locked;

        setClass(card, "is-disabled", !sem.enabled);
        setClass(card, "is-locked", locked);
        setClass(card, "is-unlocked", unlockedPast);

        const toggle = card.querySelector("[data-sem-toggle]");
        if (toggle.checked !== sem.enabled) toggle.checked = sem.enabled;
        toggle.disabled = locked;

        const badge = card.querySelector("[data-sem-lock]");
        setHidden(badge, !official);
        setText(badge, locked ? "SIS locked" : "Unlocked · simulating");
        setClass(badge, "is-unlocked", unlockedPast);
        badge.title = locked
          ? "Locked to official SIS grades. Unlock this term to try changes."
          : "Changes here are a simulation. Lock the term to restore its official SIS grades.";

        const lockBtn = card.querySelector("[data-sem-lock-toggle]");
        setHidden(lockBtn, !official);
        setClass(lockBtn, "is-unlocked", unlockedPast);
        if (lockBtn.dataset.armed !== "1") setText(lockBtn, locked ? "🔓 Unlock" : "🔒 Lock");
        lockBtn.setAttribute(
          "aria-label",
          locked ? `Unlock ${sem.title} to simulate grades` : `Lock ${sem.title} and restore official SIS grades`
        );
        lockBtn.title = locked
          ? "Unlock to simulate grades. Official SIS grades are always kept."
          : "Lock and restore official SIS grades";
        // Completed terms start collapsed. This is view state only and is not saved.
        const open = ui.open[sem.title] ?? !locked;
        setClass(card, "is-collapsed", !open);
        card.querySelector("[data-sem-collapse]").setAttribute("aria-expanded", String(open));

        setText(card.querySelector("[data-sem-qpi]"), st.semQpi.toFixed(2));
        setText(card.querySelector("[data-sem-units]"), `${fmtUnits(st.semGradedUnits)}/${fmtUnits(st.semTotalQpiUnits)}`);

        const { text: standing, cls: standingClass } = describeSemStanding(st);
        const standingEl = card.querySelector("[data-sem-standing]");
        setText(standingEl, standing);
        const standingCls = `addu-qpi-sem-standing${standingClass ? ` ${standingClass}` : ""}`;
        if (standingEl.className !== standingCls) standingEl.className = standingCls;

        const inputs = collectSemesterSolveInputs(sem, sIdx);
        const dlSol = locked ? null : solveMinimumGrades(inputs.fixedPts, inputs.fixedUnits, inputs.targets, DL_QPI);
        const plSol = locked ? null : solveMinimumGrades(inputs.fixedPts, inputs.fixedUnits, inputs.targets, PL_QPI);
        updateChip(card.querySelector('[data-chip="dl"]'), describeSemChip("DL", DL_QPI, st, locked, dlSol, inputs));
        updateChip(card.querySelector('[data-chip="pl"]'), describeSemChip("PL", PL_QPI, st, locked, plSol, inputs));
        setHidden(card.querySelector("[data-sem-reset]"), locked);

        const rows = card.querySelectorAll(".addu-qpi-subj-row");
        sem.subjects.forEach((subj, jIdx) => {
          const row = rows[jIdx];
          if (!row) return;
          const subjLocked = isSubjectLocked(sem, subj);

          setClass(row, "is-locked", subjLocked);
          setClass(row, "is-fail", isFailGrade(subj.grade));
          setClass(row, "is-edited", !subjLocked && Boolean(subj.originalGrade) && subj.grade !== subj.originalGrade);

          const pill = row.querySelector("[data-toggle-qpi]");
          setText(pill, `${fmtUnits(subj.units)}u ${subj.isQpi ? "QPI" : "Non-QPI"}`);
          setClass(pill, "is-qpi", subj.isQpi);
          setClass(pill, "is-nonqpi", !subj.isQpi);
          pill.setAttribute("aria-pressed", subj.isQpi ? "true" : "false");
          pill.disabled = locked;
          pill.title = locked
            ? "Locked. Unlock this term to change how this course counts."
            : `Counts as ${subj.isQpi ? "QPI" : "Non-QPI"}. Click to switch to ${subj.isQpi ? "Non-QPI" : "QPI"}.`;

          const sel = row.querySelector("[data-grade-sel]");
          if (sel.value !== subj.grade) sel.value = subj.grade;
          sel.disabled = subjLocked;
          sel.title = subjLocked
            ? "Locked (official SIS grade)"
            : subj.originalGrade
              ? `Simulated grade. Official SIS grade: ${subj.originalGrade}`
              : "Simulated grade";
        });
      });
    }

    function updateLive() {
      if (closed || !semesters.length || cardEls.length !== semesters.length) return;
      activeCurrentTerm = meta.currentTerm;
      enforceSisLockState(semesters);
      const stats = computeStats(semesters);
      updateSummary(stats);
      updateTargets(stats);
      updateHonor(stats);
      updateSemesters(stats);
      setHidden(lockAllBtn, !semesters.some(isSemesterUnlocked));
    }

    function renderStructure() {
      if (closed) return;
      semsEl.innerHTML = semesters.map(buildSemesterCard).join("");
      cardEls = [...semsEl.children];
      syncVisibility();
      updateLive();
    }

    function applyAssignments(assignments) {
      for (const item of assignments) {
        const sem = semesters[item.semIdx];
        const subj = sem?.subjects[item.subjIdx];
        if (subj && !isSubjectLocked(sem, subj)) subj.grade = item.assigned;
      }
    }

    function fillSemTarget(sIdx, targetQpi) {
      const sem = semesters[sIdx];
      if (!sem || isSemesterLocked(sem)) return;
      const inputs = collectSemesterSolveInputs(sem, sIdx);
      const sol = solveMinimumGrades(inputs.fixedPts, inputs.fixedUnits, inputs.targets, targetQpi);
      applyAssignments(sol.assignments);
      scheduleSave();
      updateLive();
    }

    function armConfirm(btn, idleLabel, action) {
      if (btn.dataset.armed === "1") {
        clearTimeout(btn.__armTimer);
        btn.dataset.armed = "0";
        btn.textContent = idleLabel;
        action();
        return;
      }
      btn.dataset.armed = "1";
      btn.textContent = "Confirm?";
      btn.__armTimer = setTimeout(() => {
        btn.dataset.armed = "0";
        btn.textContent = idleLabel;
      }, 4000);
    }

    semsEl.addEventListener("change", (ev) => {
      const el = ev.target;
      if (!(el instanceof HTMLElement)) return;

      if (el.matches("[data-sem-toggle]")) {
        const sem = semesters[parseInt(el.dataset.semToggle, 10)];
        if (!sem) return;
        if (isSemesterLocked(sem)) {
          el.checked = true;
          return;
        }
        sem.enabled = el.checked;
        scheduleSave();
        updateLive();
      } else if (el.matches("[data-grade-sel]")) {
        const [sIdx, jIdx] = el.dataset.gradeSel.split(":").map(Number);
        const sem = semesters[sIdx];
        const subj = sem?.subjects[jIdx];
        if (!subj) return;
        if (isSubjectLocked(sem, subj)) {
          el.value = subj.grade;
          return;
        }
        subj.grade = normalizeLetterGrade(el.value);
        scheduleSave();
        updateLive();
      }
    });

    semsEl.addEventListener("click", (ev) => {
      const btn = ev.target instanceof Element ? ev.target.closest("button") : null;
      if (!btn || btn.disabled || !semsEl.contains(btn)) return;

      if (btn.dataset.semCollapse !== undefined) {
        const sIdx = Number(btn.dataset.semCollapse);
        ui.open[semesters[sIdx].title] = cardEls[sIdx].classList.contains("is-collapsed");
        updateLive();
      } else if (btn.dataset.toggleQpi !== undefined) {
        const [sIdx, jIdx] = btn.dataset.toggleQpi.split(":").map(Number);
        const subj = semesters[sIdx]?.subjects[jIdx];
        if (!subj || isSemesterLocked(semesters[sIdx])) return;
        subj.isQpi = !subj.isQpi;
        subj.qpiOverride = subj.isQpi !== !isDefaultNonQpi(subj.code);
        scheduleSave();
        updateLive();
      } else if (btn.dataset.semFillDl !== undefined) {
        fillSemTarget(parseInt(btn.dataset.semFillDl, 10), DL_QPI);
      } else if (btn.dataset.semFillPl !== undefined) {
        fillSemTarget(parseInt(btn.dataset.semFillPl, 10), PL_QPI);
      } else if (btn.dataset.semReset !== undefined) {
        const sem = semesters[parseInt(btn.dataset.semReset, 10)];
        if (!sem || isSemesterLocked(sem)) return;
        for (const subj of sem.subjects) subj.grade = subj.originalGrade || "";
        scheduleSave();
        updateLive();
      } else if (btn.dataset.semLockToggle !== undefined) {
        const sem = semesters[parseInt(btn.dataset.semLockToggle, 10)];
        if (!sem || !isSemesterOfficial(sem)) return;

        if (sem.unlocked !== true) {
          sem.unlocked = true;
          ui.open[sem.title] = true;
          scheduleSave();
          updateLive();
          return;
        }

        const relock = () => {
          sem.unlocked = false;
          restoreOfficialGrades(sem);
          delete ui.open[sem.title];
          scheduleSave();
          updateLive();
        };
        if (hasSimulatedEdits(sem)) armConfirm(btn, "🔒 Lock", relock);
        else relock();
      }
    });

    targetEls.forEach((el, i) => {
      el.addEventListener("click", () => {
        ui.honorId = LATIN_HONORS[i].id;
        updateLive();
      });
    });
    honorScopeSel.addEventListener("change", () => {
      ui.honorScope = honorScopeSel.value;
      updateLive();
    });
    honorFromSel.addEventListener("change", () => {
      const idx = parseInt(honorFromSel.value, 10);
      ui.honorFromSemIdx = Number.isNaN(idx) ? -1 : idx;
      updateLive();
    });
    honorApplyBtn.addEventListener("click", () => {
      if (!lastHonorPlan?.canApply) return;
      applyAssignments(lastHonorPlan.latinSolution.assignments);
      scheduleSave();
      updateLive();
    });

    $("#addu-qpi-enable-all").onclick = () => {
      semesters.forEach((s) => {
        s.enabled = true;
      });
      scheduleSave();
      updateLive();
    };

    $("#addu-qpi-disable-all").onclick = () => {
      semesters.forEach((s) => {
        if (!isSemesterLocked(s)) s.enabled = false;
      });
      scheduleSave();
      updateLive();
    };

    const resetAllBtn = $("#addu-qpi-reset-all");
    resetAllBtn.onclick = () =>
      armConfirm(resetAllBtn, "Reset unlocked", () => {
        semesters.forEach((s) => {
          if (isSemesterLocked(s)) return;
          s.subjects.forEach((subj) => {
            subj.grade = subj.originalGrade || "";
          });
        });
        scheduleSave();
        updateLive();
      });

    lockAllBtn.onclick = () => {
      const relockAll = () => {
        semesters.forEach((s) => {
          if (!isSemesterUnlocked(s)) return;
          s.unlocked = false;
          restoreOfficialGrades(s);
          delete ui.open[s.title];
        });
        scheduleSave();
        updateLive();
      };
      if (semesters.some((s) => isSemesterUnlocked(s) && hasSimulatedEdits(s))) {
        armConfirm(lockAllBtn, "Lock passed terms", relockAll);
      } else {
        relockAll();
      }
    };

    syncBtn.onclick = () => {
      refreshFromSis();
    };

    async function refreshFromSis() {
      if (syncing || closed) return;
      syncing = true;
      syncAbort = new AbortController();
      setText(loadingLabel, "Syncing from SIS…");
      setStatus("");
      syncVisibility();

      try {
        await flushSave();
        const result = await collectFromSis({ signal: syncAbort.signal });
        if (closed) return;

        meta.lastSyncAt = Date.now();
        liveMeta = mergeStudentMeta(liveMeta, result.studentMeta);
        const resolvedStudentId = liveMeta.studentId || meta.studentId;
        const resolvedTerm = liveMeta.currentTerm || meta.currentTerm;

        if (resolvedStudentId && resolvedStudentId !== meta.studentId) {
          semesters = [];
          meta.studentId = resolvedStudentId;
          const studentSaved = await Storage.get(stateKeyFor(resolvedStudentId), null);
          if (closed) return;
          if (studentSaved) {
            const loaded = sanitizeSemesters(studentSaved.semesters);
            if (loaded.length) semesters = loaded;
            meta.currentTerm = resolvedTerm || sanitizeCurrentTerm(studentSaved.currentTerm);
          } else {
            meta.currentTerm = resolvedTerm;
            const legacy = await Storage.get(STATE_KEY, null);
            if (closed) return;
            if (
              legacy &&
              (legacy.studentId === resolvedStudentId ||
                (!legacy.studentId && isSameStudentLegacyMatch(legacy.semesters, result.semesters)))
            ) {
              const loaded = sanitizeSemesters(legacy.semesters);
              if (loaded.length) semesters = loaded;
            }
          }
        } else {
          meta.currentTerm = resolvedTerm;
        }
        activeCurrentTerm = meta.currentTerm;

        if (!result.semesters.length) {
          if (semesters.length) {
            enforceSisLockState(semesters);
            preserveUi(renderStructure);
            setStatus("Couldn't read SIS. Showing your saved simulation.", "warn");
            scheduleSave();
          } else {
            setStatus("Couldn't read any grades from SIS. Open your Curriculum page, then try Sync SIS again.", "warn");
          }
          return;
        }

        const merged = mergeSemesters(semesters, result.semesters, {
          incomingIsFallback: result.usedFallback,
        });
        enforceSisLockState(merged);
        const sameShape = structureKey(semesters) === structureKey(merged);
        semesters = merged;
        dirty = true;
        if (sameShape) updateLive();
        else preserveUi(renderStructure);
        await flushSave();

        const officialCount = countOfficialGrades(result.semesters);
        if (result.usedFallback) {
          setStatus("Couldn't read your curriculum from SIS. Showing the current enrolled term only.", "warn");
        } else if (!result.sawCurriculum) {
          setStatus("Couldn't load the SIS curriculum page. Showing what could be read from other pages.", "warn");
        } else if (!officialCount) {
          setStatus("Read your SIS curriculum, but no recorded grades were found on it.", "warn");
        } else {
          setStatus(`Synced with SIS · ${officialCount} recorded grade${officialCount === 1 ? "" : "s"} loaded.`);
        }
      } catch (err) {
        console.warn("[AdDU QPI] SIS sync failed:", err);
        if (!closed) setStatus(`Sync failed: ${err?.message || err}. Saved data kept.`, "err");
      } finally {
        syncing = false;
        syncAbort = null;
        if (!closed) syncVisibility();
      }
    }

    (async () => {
      try {
        if (meta.studentId) {
          let saved = await Storage.get(stateKeyFor(meta.studentId), null);
          if (!saved) {
            const legacy = await Storage.get(STATE_KEY, null);
            if (legacy?.studentId === meta.studentId) saved = legacy;
          }
          if (closed) return;
          const loaded = sanitizeSemesters(saved?.semesters);
          meta.lastSyncAt = Number(saved?.lastSyncAt) || 0;
          if (!meta.currentTerm) {
            meta.currentTerm = sanitizeCurrentTerm(saved?.currentTerm);
            activeCurrentTerm = meta.currentTerm;
          }
          if (loaded.length) {
            semesters = loaded;
            enforceSisLockState(semesters);
          }
        }
      } catch (err) {
        console.warn("[AdDU QPI] Could not read saved simulation:", err);
      }

      loadingInitial = false;
      renderStructure();

      await refreshFromSis();
    })().catch((err) => console.error("[AdDU QPI] Boot failed:", err));

    syncVisibility();
  }

  AC.QpiSimulator = { openModal };
})();
