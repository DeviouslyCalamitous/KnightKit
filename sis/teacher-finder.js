(() => {
  "use strict";

  const { Storage, Utils, CatalogLoader } = window.AdduCompanion;
  const { clean, stripStars, sleep } = Utils;

  const SEARCH_URL = "https://sis.addu.edu.ph/search_subjects";
  const CACHE_KEY = "addu_active_schedule";
  const LIVE_TIMEOUT_MS = 12000;
  const MAX_LIVE_ERRORS = 2;
  const ROW_PACE_MS = 100;
  const STATUS_RANK = { tba: 1, estimated: 2, confirmed: 3 };
  const domParser = new DOMParser();

  let scanInFlight = null;

  const prefersReducedMotion = () => {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  };

  const normSubject = (s) => Utils.subjectKey(s);
  const normSection = (s) => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const scheduleKey = (s) => stripStars(s).toLowerCase().replace(/\s+/g, "");

  const TEACHER_NOISE = new Set([
    "FR", "SJ", "REV", "DR", "ENGR", "ATTY", "ARCH", "CPA", "PROF", "MR", "MS", "MRS", "JR", "SR", "II", "III", "IV", "PHD",
  ]);

  const teacherTokens = (t) =>
    clean(t)
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w && !TEACHER_NOISE.has(w))
      .sort();

  function dedupeTeachers(names) {
    const out = [];
    for (const name of names) {
      const tokens = teacherTokens(name);
      if (!tokens.length) continue;
      const idx = out.findIndex((o) => {
        if (o.tokens.join(" ") === tokens.join(" ")) return true;
        const [small, big] = tokens.length <= o.tokens.length ? [tokens, o.tokens] : [o.tokens, tokens];
        return small.length >= 2 && small.every((t) => big.includes(t));
      });
      if (idx === -1) out.push({ name, tokens });
      else if (tokens.length > out[idx].tokens.length) out[idx] = { name, tokens };
    }
    return out.map((o) => o.name);
  }

  const slotSignature = (schedule) =>
    Utils.parseScheduleSlots(schedule)
      .map((s) => `${s.day}${s.startMins}-${s.endMins}`)
      .sort()
      .join("|");

  const fullSlotSignature = (schedule) =>
    Utils.parseScheduleSlots(schedule)
      .map((s) => `${s.day}${s.startMins}-${s.endMins}@${clean(s.room).toUpperCase()}`)
      .sort()
      .join("|");

  const sectionListOf = (raw) => [
    ...new Set(
      String(raw || "")
        .split(/[,;]/)
        .map((s) => clean(s))
        .filter(Boolean)
    ),
  ];

  function offeringHasSection(sectionsRaw, studentSection) {
    const own = normSection(studentSection);
    if (!own) return false;
    return sectionListOf(sectionsRaw).some((s) => normSection(s) === own);
  }

  function matchClass(target, classes, minScore = 1) {
    const list = Array.isArray(classes) ? classes : [];
    const tSubj = normSubject(target.subject);
    const tCode = clean(target.classCode);
    const tSched = scheduleKey(target.schedule);
    const sameSubjectCount = list.filter((c) => normSubject(c.subject) === tSubj).length;

    let best = null;
    let bestScore = 0;
    for (const c of list) {
      if (!c) continue;
      const cCode = clean(c.classCode || c.code);
      const subjOk = normSubject(c.subject) === tSubj;
      const schedOk = Boolean(tSched) && scheduleKey(c.schedule) === tSched;
      const codeOk = Boolean(tCode) && Boolean(cCode) && tCode === cCode;

      let score = 0;
      if (codeOk && schedOk) score = 4;
      else if (codeOk) score = 3;
      else if (subjOk && schedOk) score = 2;
      else if (subjOk && sameSubjectCount === 1) score = 1;

      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    return bestScore >= minScore ? best : null;
  }

  const META_FIELDS = {
    "name:": "name",
    "id no:": "idNo",
    "id no.:": "idNo",
    "card no:": "cardNo",
    "card no.:": "cardNo",
    "course:": "course",
    "program:": "course",
    "year:": "year",
    "year level:": "year",
    "section:": "section",
    "semester:": "semester",
    "division:": "division",
    "curriculum year:": "curriculumYear",
    "max load:": "maxLoad",
    "credit units:": "creditUnits",
    "annual qpi:": "annualQpi",
    "cum. qpi:": "cumQpi",
    "cumulative qpi:": "cumQpi",
    "balance:": "balance",
    "amount due:": "balance",
    "status:": "status",
    "enrollment status:": "status",
  };

  function getStudentMeta() {
    const meta = {
      name: "",
      idNo: "",
      cardNo: "",
      course: "",
      year: "",
      section: "",
      semester: "",
      division: "",
      curriculumYear: "",
      maxLoad: "",
      creditUnits: "",
      annualQpi: "",
      cumQpi: "",
      balance: "",
      status: "",
    };

    for (const td of document.querySelectorAll("td, th")) {
      if (td.querySelector("table")) continue;
      const text = clean(td.textContent);
      if (!text || text.length > 120) continue;

      let label = text.toLowerCase().replace(/\s+:/, ":");
      let val = "";

      let sib = td.nextElementSibling;
      while (sib && !clean(sib.textContent)) sib = sib.nextElementSibling;
      if (sib && !sib.querySelector("table")) val = clean(sib.textContent);

      const inline = text.match(/^(section|year level|year|course|program)\s*:\s*(\S.*)$/i);
      if (inline) {
        label = `${inline[1].toLowerCase()}:`;
        val = clean(inline[2]);
      }

      if (!val || /:$/.test(val) || !Object.hasOwn(META_FIELDS, label)) continue;

      const field = META_FIELDS[label];
      if (field === "section") meta.section ||= val;
      else meta[field] = val;
    }

    if (!meta.section) {
      const m = (document.body?.innerText || "").match(/\bSection\s*:\s*([A-Za-z]{2,8}\s*\d{1,2}\s*-\s*[A-Za-z0-9]{1,3})\b/i);
      if (m) meta.section = clean(m[1]);
    }

    return meta;
  }

  function findScheduleTargets() {
    const targets = [];
    const seen = new Set();
    const alignTables = new Map();
    const subjectColumns = new Map();
    let headerInjected = false;

    const subjectColumn = (table) => {
      if (!table) return -1;
      if (subjectColumns.has(table)) return subjectColumns.get(table);
      const headerRow = [...table.querySelectorAll("tr")].find((r) => {
        if (r.querySelector("table")) return false;
        const hTexts = [...r.children].map((c) => clean(c.textContent).toUpperCase());
        return hTexts.some((t) => t.includes("SUBJ")) && hTexts.some((t) => t.includes("SCHEDULE"));
      });
      const heads = headerRow ? [...headerRow.children].filter((el) => !el.classList.contains("addu-tf-th")) : [];
      const idx = heads.findIndex((c) => /^SUBJ/i.test(clean(c.textContent)));
      subjectColumns.set(table, idx);
      return idx;
    };

    for (const row of document.querySelectorAll("table tr")) {
      if (row.querySelector("table")) continue;

      const cells = [...row.children].filter(
        (el) => (el.tagName === "TD" || el.tagName === "TH") && !el.classList.contains("addu-tf-cell")
      );
      if (cells.length < 3) continue;

      const texts = cells.map((c) => clean(c.textContent));
      let subjIdx = texts.findIndex((t) => Utils.isSubjectCode(t));
      if (subjIdx === -1) {
        const col = subjectColumn(row.closest("table"));
        if (col !== -1 && col < texts.length && Utils.isSubjectCode(texts[col], { allowNumericOnly: true })) {
          subjIdx = col;
        }
      }
      const schedIdx = texts.findIndex((t) => /\d{1,2}:\d{2}\s*[AP]/i.test(t));

      if (subjIdx === -1 || schedIdx === -1) continue;

      const subject = texts[subjIdx];
      const schedule = texts[schedIdx];
      const key = `${subject}|${schedule}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const table = row.closest("table");
      const titleIdx =
        subjIdx + 1 < schedIdx && !/^\d{1,2}-\d{3,4}$/.test(texts[subjIdx + 1]) ? subjIdx + 1 : -1;
      const insertAfterIdx = titleIdx !== -1 ? titleIdx : subjIdx;
      if (table && !alignTables.has(table)) alignTables.set(table, insertAfterIdx);

      if (table && !headerInjected) {
        headerInjected = true;
        const headerRow = [...table.querySelectorAll("tr")].find((r) => {
          if (r === row || r.querySelector("table")) return false;
          const hTexts = [...r.children].map((c) => clean(c.textContent).toUpperCase());
          return hTexts.some((t) => t.includes("SUBJ")) && hTexts.some((t) => t.includes("SCHEDULE"));
        });

        if (headerRow && !headerRow.querySelector(".addu-tf-th")) {
          const refHeaderCell = headerRow.children[insertAfterIdx];
          if (refHeaderCell?.parentNode) {
            const hCell = document.createElement(refHeaderCell.tagName.toLowerCase());
            hCell.className = `${refHeaderCell.className} addu-tf-th`.trim();
            hCell.textContent = "INSTRUCTOR";
            refHeaderCell.after(hCell);
          }
        }
      }

      let targetCell = row.querySelector(".addu-tf-cell");
      if (!targetCell) {
        targetCell = document.createElement("td");
        targetCell.className = "addu-tf-cell";
        cells[insertAfterIdx]?.after(targetCell);
      }

      const unitText =
        texts.find((t, i) => i !== subjIdx && /^\d+(\.\d+)?(\s*\/\s*\d+(\.\d+)?)?$/.test(t)) || "3";

      targets.push({
        row,
        subjectCell: cells[subjIdx],
        targetCell,
        subject,
        title: titleIdx !== -1 ? texts[titleIdx] : "",
        schedule,
        classCode: texts.find((t) => /^\d{1,2}-\d{3,4}$/.test(t)) || "",
        units: parseFloat(unitText) || 3,
      });
    }

    for (const [table, afterIdx] of alignTables) {
      for (const row of table.querySelectorAll("tr")) {
        if (row.querySelector("table, .addu-tf-cell, .addu-tf-th")) continue;
        const cells = [...row.children].filter((el) => el.tagName === "TD" || el.tagName === "TH");
        if (cells.length < 3 || !cells[afterIdx]) continue;
        if (!cells.some((c) => /\d{1,2}:\d{2}\s*[AP]/i.test(clean(c.textContent)))) continue;
        const filler = document.createElement("td");
        filler.className = "addu-tf-cell";
        cells[afterIdx].after(filler);
      }
    }

    return targets;
  }

  async function fetchText(url, options = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT_MS);
    try {
      const res = await fetch(url, { credentials: "include", ...options, signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function queryLiveSis(query) {
    try {
      const formDoc = domParser.parseFromString(await fetchText(SEARCH_URL), "text/html");
      const buildId = formDoc.querySelector('input[name="form_build_id"]')?.value;
      const token = formDoc.querySelector('input[name="form_token"]')?.value;
      if (!buildId || !token) throw new Error("SIS search form tokens not found (session expired?)");

      const payload = new URLSearchParams({
        classcode: query,
        op: "Search",
        form_build_id: buildId,
        form_token: token,
        form_id: "inquiry_form",
      });

      const html = await fetchText(SEARCH_URL, { method: "POST", body: payload });
      const doc = domParser.parseFromString(html, "text/html");
      const rows = [];

      doc.querySelectorAll("table tr").forEach((r) => {
        const cells = r.querySelectorAll("td");
        if (cells.length < 11) return;
        rows.push({
          code: clean(cells[0].textContent),
          subject: clean(cells[1].textContent),
          description: clean(cells[2].textContent),
          units: clean(cells[3]?.textContent || ""),
          schedule: clean(cells[8].textContent),
          teacher: clean(cells[9].textContent) || "TBA",
          sections: clean(cells[10].textContent),
        });
      });

      return rows;
    } catch (err) {
      console.warn("[AdDU TeacherFinder] Live SIS query failed:", query, err);
      return null;
    }
  }

  function classifyBlockType(sectionsRaw, studentSection) {
    const list = sectionListOf(sectionsRaw);
    if (!list.length) return { blockType: "standard", sectionList: [], sharedWith: [] };

    const own = normSection(studentSection);
    const includesOwn = own ? list.some((s) => normSection(s) === own) : false;
    const others = own ? list.filter((s) => normSection(s) !== own) : list.slice();

    if (list.length > 1) {
      return { blockType: "mixed", sectionList: list, sharedWith: others.length ? others : list };
    }
    if (own && !includesOwn) {
      return { blockType: "mixed", sectionList: list, sharedWith: list };
    }
    return { blockType: "block", sectionList: list, sharedWith: [] };
  }

  const realTeacher = (t) => {
    const v = clean(t);
    return v && !/^TBA/i.test(v) ? v : "";
  };

  function resolveInstructor(candidates, { subject, classCode, schedule, section, allowEstimate = true }) {
    const list = Array.isArray(candidates) ? candidates : [];
    const wantSubj = normSubject(subject);
    const wantCode = clean(classCode);

    const sameSubject = list.filter((c) => normSubject(c.subject) === wantSubj);
    const hasSection = (c) => offeringHasSection(c.sections, section);

    let matched = wantCode ? list.filter((c) => clean(c.code) === wantCode) : [];

    if (!matched.length && schedule) {
      const keyWant = scheduleKey(schedule);
      const fullWant = fullSlotSignature(schedule);
      const timeWant = slotSignature(schedule);

      const exact = sameSubject.filter(
        (c) =>
          (keyWant && scheduleKey(c.schedule) === keyWant) ||
          (fullWant && fullSlotSignature(c.schedule) === fullWant)
      );
      const timeOnly = sameSubject.filter((c) => timeWant && slotSignature(c.schedule) === timeWant);
      const tiers = [exact, timeOnly];

      const withSection = section ? tiers.map((tier) => tier.filter(hasSection)) : [];
      matched = withSection.find((tier) => tier.length) || tiers.find((tier) => tier.length) || [];
    }

    if (!matched.length && section) {
      matched = sameSubject.filter(hasSection);
    }

    if (matched.length > 1 && section) {
      const bySection = matched.filter(hasSection);
      if (bySection.length) matched = bySection;
    }

    const bestRow = matched.find(hasSection) || matched[0] || null;
    const base = {
      code: bestRow?.code || classCode || "",
      sections: bestRow?.sections || "",
      description: bestRow?.description || "",
    };

    const matchedTeachers = dedupeTeachers(matched.map((m) => realTeacher(m.teacher)).filter(Boolean));

    if (matchedTeachers.length === 1) {
      return { ...base, status: "confirmed", teacher: matchedTeachers[0], tip: "" };
    }

    if (matchedTeachers.length > 1) {
      return {
        ...base,
        status: "tba",
        teacher: "TBA (Ambiguous)",
        tip: `Several ${subject} offerings share this schedule (${matchedTeachers.join("; ")}). Check the class code on SIS.`,
      };
    }

    const matchedSet = new Set(matched);
    const otherProfs = dedupeTeachers(
      sameSubject
        .filter((c) => !matchedSet.has(c))
        .map((c) => realTeacher(c.teacher))
        .filter(Boolean)
    );

    if (bestRow) {
      if (allowEstimate && otherProfs.length === 1) {
        return {
          ...base,
          status: "estimated",
          teacher: otherProfs[0],
          tip: `Estimate: only ${otherProfs[0]} is encoded across ${sameSubject.length} ${subject} entries while this section is blank. Verify on Daigler25.`,
        };
      }
      if (otherProfs.length) {
        return {
          ...base,
          status: "tba",
          teacher: "TBA (Unassigned)",
          tip: `This section is blank in SIS. Other ${subject} sections list: ${otherProfs.join("; ")}.`,
        };
      }
      return {
        ...base,
        status: "tba",
        teacher: "TBA (Not yet assigned)",
        tip: `No instructor encoded yet for ${subject}.`,
      };
    }

    return {
      ...base,
      status: "tba",
      teacher: otherProfs.length ? "TBA (Unassigned)" : "TBA (Not yet assigned)",
      tip: otherProfs.length
        ? `This exact section was not found in the catalog. Other ${subject} sections list: ${otherProfs.join("; ")}.`
        : `No ${subject} offering matching this schedule was found yet.`,
    };
  }

  function makeBadge(kind, text, tip) {
    const badge = document.createElement("span");
    badge.className = `addu-tf-${kind}-badge`;
    badge.textContent = text;
    badge.setAttribute("data-tip", tip);
    badge.setAttribute("aria-label", `${text}: ${tip}`);
    badge.tabIndex = 0;
    return badge;
  }

  function nativeTextElement(cell) {
    if (!cell) return null;
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!clean(node.nodeValue) || !parent) continue;
      if (parent.closest(".addu-tf-daigler-link, .addu-tf-slot")) continue;
      return parent;
    }
    return cell;
  }

  function applyNativeTypography({ targetCell, row }) {
    if (!targetCell) return;
    const refCell =
      targetCell.previousElementSibling ||
      [...(row?.children || [])].find((c) => c !== targetCell && clean(c.textContent));
    const source = nativeTextElement(refCell);
    if (!source) return;

    try {
      const cs = getComputedStyle(source);
      const s = targetCell.style;
      s.fontFamily = cs.fontFamily;
      s.fontSize = cs.fontSize;
      s.fontWeight = cs.fontWeight;
      s.fontStyle = cs.fontStyle;
      s.lineHeight = cs.lineHeight;
      s.letterSpacing = cs.letterSpacing;
      s.textTransform = cs.textTransform;
      s.color = cs.color;
    } catch {}
  }

  function renderQueued(target) {
    if (!target.targetCell) return;
    applyNativeTypography(target);
    target.targetCell.innerHTML = `<div class="addu-tf-slot addu-tf-slot--queued" aria-hidden="true"><span class="addu-tf-queued">&mdash;</span></div>`;
  }

  function renderScanning(target) {
    if (!target.targetCell) return;
    applyNativeTypography(target);
    target.row?.classList.add("is-scanning");
    target.targetCell.innerHTML = `<div class="addu-tf-slot"><span class="addu-tf-finding" role="status">Finding...</span></div>`;
  }

  function renderInstructorSlot(target, entry, studentSection = "") {
    const { targetCell, row } = target;
    if (!targetCell) return;

    applyNativeTypography(target);
    row?.classList.remove("is-scanning");
    targetCell.innerHTML = "";

    const slot = document.createElement("div");
    slot.className = "addu-tf-slot";

    const name = document.createElement("span");
    name.className = `addu-tf-pill addu-tf-pill--${entry.status || "tba"}`;
    if (entry.tip) {
      name.setAttribute("data-tip", entry.tip);
      name.setAttribute("aria-label", `${entry.teacher}. ${entry.tip}`);
      name.tabIndex = 0;
    }

    const label = document.createElement("span");
    label.className = "addu-tf-pill-label";
    label.textContent = entry.teacher;
    name.appendChild(label);

    if (entry.status === "estimated") {
      const tag = document.createElement("span");
      tag.className = "addu-tf-est-tag";
      tag.textContent = "Est.";
      name.appendChild(tag);
    }
    slot.appendChild(name);

    const block = classifyBlockType(entry.sections, studentSection);
    if (block.blockType === "mixed") {
      slot.appendChild(makeBadge("mixed", "Mixed", `Mixed with: ${block.sharedWith.join(", ")}`));
    } else if (block.blockType === "block") {
      slot.appendChild(makeBadge("block", "Block", `Dedicated block: ${block.sectionList.join(", ")} only`));
    }

    targetCell.appendChild(slot);
  }

  function keepRowVisible(row) {
    try {
      row?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    } catch {}
  }

  async function lookupLive(item, ctx) {
    const key = normSubject(item.subject);
    if (ctx.liveCache.has(key)) return ctx.liveCache.get(key);

    const empty = { rows: [], fromSubjectQuery: true };
    if (ctx.stats.liveErrors >= MAX_LIVE_ERRORS) return empty;

    let result = empty;
    let failed = false;
    const variants = Utils.subjectQueryVariants(item.subject);

    for (let i = 0; i < variants.length; i++) {
      const rows = await queryLiveSis(variants[i]);
      if (rows === null) {
        failed = true;
        break;
      }
      if (rows.some((r) => normSubject(r.subject) === key)) {
        result = { rows, fromSubjectQuery: true };
        break;
      }
      if (i < variants.length - 1) await sleep(250);
    }
    await sleep(300);

    if (failed) {
      ctx.stats.liveErrors++;
    } else if (result === empty && ctx.meta.section) {
      if (!ctx.sectionRows) {
        await sleep(250);
        const bySection = await queryLiveSis(ctx.meta.section);
        if (bySection === null) ctx.stats.liveErrors++;
        ctx.sectionRows = bySection || [];
      }
      result = { rows: ctx.sectionRows, fromSubjectQuery: false };
    }

    ctx.liveCache.set(key, result);
    return result;
  }

  async function resolveForTarget(item, ctx) {
    const subjKey = normSubject(item.subject);
    const wantCode = clean(item.classCode);
    const pool = ctx.catalogOfferings.filter(
      (o) => (wantCode && clean(o.code) === wantCode) || normSubject(o.subject) === subjKey
    );

    const opts = {
      subject: item.subject,
      classCode: item.classCode,
      schedule: item.schedule,
      section: ctx.meta.section,
    };

    let resolved = resolveInstructor(pool, opts);

    if (!pool.length || resolved.status === "tba") {
      const live = await lookupLive(item, ctx);
      if (live.rows.length) {
        const liveResolved = resolveInstructor(live.rows, {
          ...opts,
          allowEstimate: live.fromSubjectQuery,
        });
        if (!pool.length || STATUS_RANK[liveResolved.status] > STATUS_RANK[resolved.status]) {
          resolved = liveResolved;
        }
      }
    }

    return resolved;
  }

  const failedResolution = (item) => ({
    status: "tba",
    teacher: "TBA (Lookup failed)",
    code: item.classCode || "",
    sections: "",
    description: item.title || "",
    tip: `Could not look up ${item.subject}. Click Re-Scan to try again.`,
  });

  function buildEntry(item, resolved, studentSection) {
    const { blockType } = classifyBlockType(resolved.sections, studentSection);
    return {
      code: resolved.code || item.classCode,
      classCode: resolved.code || item.classCode,
      subject: item.subject,
      title: item.title || resolved.description || "",
      description: resolved.description || item.title || "",
      schedule: item.schedule,
      teacher: resolved.teacher,
      instructor: resolved.teacher,
      status: resolved.status,
      tip: resolved.tip || "",
      blockType,
      sections: resolved.sections || "",
      units: item.units,
      slots: Utils.parseScheduleSlots(item.schedule),
    };
  }

  async function runScan({ onEmpty, onStart, onProgress, onDone } = {}) {
    const targets = findScheduleTargets();
    if (!targets.length) {
      onEmpty?.();
      return [];
    }

    targets.forEach(renderQueued);
    onStart?.(targets.length);

    const meta = getStudentMeta();
    if (!meta.section) {
      const saved = Utils.normalizeSavedSchedule(await Storage.get(CACHE_KEY, null));
      meta.section = clean(saved?.meta?.section || saved?.section || "");
    }

    const compiled = [];
    const counts = { confirmed: 0, estimated: 0, tba: 0 };
    const stats = { liveErrors: 0 };

    try {
      let catalogOfferings = [];
      try {
        const catalog = await CatalogLoader.load();
        catalogOfferings = Array.isArray(catalog?.offerings) ? catalog.offerings : [];
      } catch (err) {
        console.warn("[AdDU TeacherFinder] Catalog unavailable, using live SIS only:", err);
      }

      const ctx = { meta, catalogOfferings, stats, liveCache: new Map(), sectionRows: null };
      const paced = !prefersReducedMotion();

      for (let i = 0; i < targets.length; i++) {
        const item = targets[i];
        onProgress?.(i, targets.length, `Checking ${item.subject}...`);
        renderScanning(item);
        keepRowVisible(item.row);
        const startedAt = performance.now();

        let resolved;
        try {
          resolved = await resolveForTarget(item, ctx);
        } catch (err) {
          console.warn("[AdDU TeacherFinder] Could not resolve", item.subject, err);
          resolved = failedResolution(item);
        }

        const remaining = ROW_PACE_MS - (performance.now() - startedAt);
        if (paced && remaining > 0) await sleep(remaining);

        counts[resolved.status] = (counts[resolved.status] || 0) + 1;
        const entry = buildEntry(item, resolved, meta.section);
        compiled.push(entry);
        renderInstructorSlot(item, entry, meta.section);
      }

      onProgress?.(targets.length, targets.length, "Compiled!");

      const persisted = await Storage.set(
        CACHE_KEY,
        Utils.normalizeSavedSchedule({ savedAt: Date.now(), meta, classes: compiled })
      );
      if (!persisted) console.warn("[AdDU TeacherFinder] Could not persist the compiled schedule.");

      await sleep(200);
      await onDone?.(counts, compiled, false, { liveErrors: stats.liveErrors });
      return compiled;
    } finally {
      for (const t of targets) {
        t.row?.classList.remove("is-scanning");
        if (t.targetCell?.querySelector(".addu-tf-finding, .addu-tf-queued")) {
          renderInstructorSlot(t, buildEntry(t, failedResolution(t), meta.section), meta.section);
        }
      }
    }
  }

  function scan(callbacks = {}) {
    if (scanInFlight) return scanInFlight;
    scanInFlight = runScan(callbacks).finally(() => {
      scanInFlight = null;
    });
    return scanInFlight;
  }

  async function restoreSaved(onDone) {
    if (scanInFlight) return;

    const saved = Utils.normalizeSavedSchedule(await Storage.get(CACHE_KEY, null));
    if (!saved?.classes?.length) return;

    const targets = findScheduleTargets();
    const studentSection = getStudentMeta().section || saved.meta?.section || "";
    const counts = { confirmed: 0, estimated: 0, tba: 0 };

    for (const cls of saved.classes) {
      if (cls.status === "confirmed") counts.confirmed++;
      else if (cls.status === "estimated") counts.estimated++;
      else counts.tba++;

      const matchingTarget = targets.find((t) => matchClass(t, [cls], 2));
      if (matchingTarget) renderInstructorSlot(matchingTarget, cls, studentSection);
    }

    await onDone?.(counts, saved.classes, true, { liveErrors: 0 });
  }

  window.AdduCompanion.TeacherFinder = {
    getStudentMeta,
    findScheduleTargets,
    scan,
    restoreSaved,
    matchClass,
    classifyBlockType,
    resolveInstructor,
    scheduleKey,
    isScanning: () => Boolean(scanInFlight),
  };
})();
