(() => {
  "use strict";

  const { Utils, Storage, TeacherFinder } = window.AdduCompanion;
  const { clean } = Utils;

  const TITLES_AND_SUFFIXES = new Set([
    "FR", "SJ", "REV", "DR", "ENGR", "ATTY", "ARCH", "CPA", "PROF", "MR", "MS", "MRS", "JR", "SR", "II", "III", "IV",
  ]);

  const PAY_URL = "https://payment.addu.edu.ph";

  const isNameNoise = (w) => TITLES_AND_SUFFIXES.has(w.replace(/\./g, "").toUpperCase());

  function formatProfRecipientSearch(profRaw) {
    if (!profRaw || /^TBA/i.test(profRaw)) return "";
    const single = profRaw.split("/")[0].trim();
    const parts = single.split(",").map((p) => clean(p)).filter(Boolean);
    if (!parts.length) return single;

    const lastName = parts[0]
      .split(/\s+/)
      .filter((w) => !isNameNoise(w))
      .join(" ");

    const givenTokens = parts
      .slice(1)
      .join(" ")
      .split(/\s+/)
      .filter((w) => !isNameNoise(w));

    return clean(`${givenTokens[0] || ""} ${lastName}`) || single;
  }

  async function readGmailSender() {
    const chosen = await Storage.get("addu_gmail_authuser", null);
    if (chosen !== null) return clean(chosen);

    const prefs = await Storage.get("addu_gmail_prefs", null);
    if (!prefs) return "";
    if (prefs.mode === "index") return clean(prefs.accountIndex);
    if (prefs.mode === "custom") return clean(prefs.customEmail);
    return clean(prefs.eduEmail);
  }

  const buildProfSubject = (subject, meta) =>
    `[${subject}${meta?.section ? ` - ${meta.section}` : ""}] Student Inquiry — ${meta?.name || "AdDU Student"}`;

  async function buildProfGmailUrl(profRaw, subject, meta) {
    if (!formatProfRecipientSearch(profRaw)) return null;

    const sender = await readGmailSender();
    const mailSubject = encodeURIComponent(buildProfSubject(subject, meta));

    if (/^\d$/.test(sender)) {
      return `https://mail.google.com/mail/u/${sender}/?view=cm&fs=1&su=${mailSubject}`;
    }

    const account = sender || (await Storage.get("addu_student_email", "")) || "addu.edu.ph";
    return `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}&view=cm&fs=1&su=${mailSubject}`;
  }

  async function readCourseMap() {
    const primary = await Storage.get("addu_daigler_course_map", null);
    if (primary && Object.keys(primary).length) return primary;
    return (await Storage.get("addu_course_links", {})) || {};
  }

  async function listDaiglerCourseLinks() {
    const byCourse = new Map();
    for (const [key, value] of Object.entries(await readCourseMap())) {
      if (!/^https:\/\/daigler25\.addu\.edu\.ph\//i.test(value?.url || "")) continue;
      const id = value.courseId || value.url;
      if (!byCourse.has(id)) {
        byCourse.set(id, { courseId: value.courseId || "", title: clean(value.title), url: value.url, keys: [] });
      }
      byCourse.get(id).keys.push(key);
    }
    return [...byCourse.values()].sort((a, b) => a.title.localeCompare(b.title));
  }

  function verifyDaiglerCourseMatch(daiglerCourse, cls) {
    if (!daiglerCourse || !/^https?:\/\//i.test(daiglerCourse.url || "")) return false;
    return Utils.matchCourseTitle(daiglerCourse.title, cls).match;
  }

  async function injectDaiglerAndEmailLinks(compiledClasses, meta) {
    const daiglerMap = await readCourseMap();
    const remainingClasses = new Set(Array.isArray(compiledClasses) ? compiledClasses : []);
    document.querySelectorAll(".addu-tf-daigler-link, .addu-tf-mail-btn").forEach((link) => link.remove());

    for (const target of TeacherFinder.findScheduleTargets()) {
      try {
        const cls = TeacherFinder.matchClass(target, [...remainingClasses]);
        if (!cls) continue;
        remainingClasses.delete(cls);

        const classCode = clean(cls.classCode || cls.code || target.classCode);
        const normSubj = target.subject.toUpperCase().replace(/\s+/g, "");
        const verifyCls = {
          subject: target.subject,
          classCode,
          title: cls.title || cls.description || target.title,
        };
        const candidateCourse =
          [classCode ? daiglerMap[classCode] : null, daiglerMap[normSubj]].find(
            (c) => c && verifyDaiglerCourseMatch(c, verifyCls)
          ) || null;

        if (candidateCourse) {
          const link = document.createElement("a");
          link.href = candidateCourse.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.className = "addu-tf-daigler-link";
          link.textContent = "Daigler ↗";
          link.title = `Open ${candidateCourse.title || target.subject} in Daigler25`;
          target.subjectCell.appendChild(link);
        }

        const slot = target.targetCell.querySelector(".addu-tf-slot");
        const teacher = cls.teacher || cls.instructor || "";
        if (!slot || !teacher || /^TBA/i.test(teacher)) continue;

        slot.querySelector(".addu-tf-mail-btn")?.remove();
        const mailUrl = await buildProfGmailUrl(teacher, cls.subject, meta);
        if (!mailUrl) continue;

        const searchName = formatProfRecipientSearch(teacher);
        const mailBtn = document.createElement("a");
        mailBtn.href = mailUrl;
        mailBtn.target = "_blank";
        mailBtn.rel = "noopener noreferrer";
        mailBtn.className = "addu-tf-mail-btn";
        mailBtn.textContent = "✉";
        mailBtn.title = `Email ${searchName}`;

        const storePending = async () => {
          await Storage.set("addu_pending_gmail_recipient", {
            query: searchName,
            name: searchName,
            subject: buildProfSubject(cls.subject, meta),
            createdAt: Date.now(),
            ttlMs: 5 * 60 * 1000,
          });
          try {
            await navigator.clipboard.writeText(searchName);
          } catch {}
        };
        mailBtn.addEventListener("click", storePending);
        mailBtn.addEventListener("auxclick", storePending);

        slot.appendChild(mailBtn);
      } catch (err) {
        console.warn("[AdDU SisEnhancers] Link injection failed for", target.subject, err);
      }
    }
  }

  const MONTHS = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const MONTH_RE =
    "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const PURGE_KEY_RE =
    /purg|payment\s+deadline|deadline\s+(?:of|for)\s+payment|pay(?:ment)?\s+(?:on\s+or\s+)?before|last\s+day\s+(?:of|to)\s+pay/i;
  const DATE_RE = new RegExp(
    `(${MONTH_RE}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4})(?:[,\\s]+(?:at\\s+)?(\\d{1,2}(?::\\d{2})?\\s*[AP]\\.?M\\.?))?`,
    "i"
  );

  const manilaToMs = (y, m, d, h = 0, min = 0) => Date.UTC(y, m, d, h, min) - 8 * 3600 * 1000;

  function parsePurgeDeadline() {
    const lines = String(document.body?.innerText || "")
      .split(/\n+/)
      .map(clean)
      .filter(Boolean);

    for (const line of lines) {
      if (line.length > 400 || !PURGE_KEY_RE.test(line)) continue;
      const m = line.match(DATE_RE);
      if (!m) continue;

      const raw = m[1];
      let y;
      let mo;
      let d;
      const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const slash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (iso) {
        [y, mo, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
      } else if (slash) {
        [y, mo, d] = [Number(slash[3]), Number(slash[1]) - 1, Number(slash[2])];
      } else {
        const named = raw.match(/^([A-Za-z]+)\.?\s+(\d{1,2})/);
        const year = raw.match(/(\d{4})\s*$/);
        mo = named ? MONTHS[named[1].slice(0, 3).toLowerCase()] : undefined;
        d = named ? Number(named[2]) : undefined;
        y = year ? Number(year[1]) : undefined;
      }
      if (![y, mo, d].every(Number.isFinite)) continue;

      let hours = null;
      let minutes = 0;
      if (m[2]) {
        const t = m[2].replace(/\./g, "").match(/^(\d{1,2})(?::(\d{2}))?\s*([AP])M?$/i);
        if (t) {
          hours = Number(t[1]) % 12;
          if (/p/i.test(t[3])) hours += 12;
          minutes = Number(t[2] || 0);
        }
      }

      const hasTime = hours !== null;
      return {
        ms: manilaToMs(y, mo, d, hasTime ? hours : 0, hasTime ? minutes : 0),
        hasTime,
      };
    }
    return null;
  }

  function fmtManilaDate(ms) {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toDateString();
    }
  }

  function fmtRemaining(ms) {
    const mins = Math.max(0, Math.floor(ms / 60000));
    const days = Math.floor(mins / 1440);
    const hrs = Math.floor((mins % 1440) / 60);
    if (days) return `${days}d ${hrs}h`;
    return `${hrs}h ${mins % 60}m`;
  }

  const UNREGISTERED_RE = /\b(?:UNREGISTERED|NON[-\s]?REGISTERED|NOT\s+(?:YET\s+)?REGISTERED)\b/;

  function getPurgeAndPaymentStatus(meta) {
    const status = clean(meta?.status).toUpperCase();
    if (!status) return null;

    const unregistered = UNREGISTERED_RE.test(status);
    const registeredOnly = !unregistered && /\bREGISTERED\b/.test(status) && !/\bENROLLED\b/.test(status);

    if (registeredOnly) {
      const purge = parsePurgeDeadline();
      let label = "Unpaid \u2014 not yet enrolled";
      if (purge) {
        const remaining = purge.ms - Date.now();
        if (purge.hasTime) {
          label += remaining > 0 ? ` \u2014 purge in ~${fmtRemaining(remaining)}` : " \u2014 purge deadline passed";
        } else {
          label += ` \u2014 purge ${fmtManilaDate(purge.ms)}`;
        }
      }
      return {
        isUnpaid: true,
        label,
        payUrl: PAY_URL,
        purgeAtMs: purge?.ms ?? null,
      };
    }

    return {
      isUnpaid: false,
      label: `Status: ${status}`,
      payUrl: null,
      purgeAtMs: null,
    };
  }

  const LEDGER_REFRESH_MS = 30 * 60 * 1000;
  const LEDGER_FETCH_TIMEOUT_MS = 8000;
  const LEDGER_PATH_RE = /\/(?:ledger|assessment|statement[-_]?of[-_]?account|soa)(?:[\/_.?#-]|$)/i;
  const LEDGER_TEXT_RE = /\b(?:ledger|assessment|statement\s+of\s+account)\b/i;
  const UNSAFE_HREF_RE =
    /log-?out|sign-?out|log-?off|delete|remove|cancel|unregister|\bdrop\b|reset|password|\/user\/(?:\d+\/)?(?:edit|cancel)|[?&](?:op|action)=/i;

  let ledgerRefreshInFlight = null;

  function readLedgerFromPage() {
    const bodyText = document.body?.innerText || "";
    const m = bodyText.match(/(?:Balance|Amount Due|Installment Due)[:\s]+₱?\s*([\d,]+\.\d{2})/i);
    return m ? { balance: `₱${m[1]}`, updatedAt: Date.now() } : null;
  }

  function findLedgerLink() {
    for (const a of document.querySelectorAll("a[href]")) {
      if (a.closest("#addu-tf-panel")) continue;
      let url;
      try {
        url = new URL(a.getAttribute("href"), location.href);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin) continue;
      if (url.pathname === location.pathname && !url.search) continue;
      if (UNSAFE_HREF_RE.test(url.pathname + url.search)) continue;

      const text = clean(a.textContent);
      const looksLikeLedger =
        LEDGER_PATH_RE.test(url.pathname) || (text.length <= 60 && LEDGER_TEXT_RE.test(text));
      if (!looksLikeLedger) continue;
      if (UNSAFE_HREF_RE.test(text)) continue;

      return url.href;
    }
    return null;
  }

  async function fetchLedgerFromLink(href) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LEDGER_FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(href, { credentials: "include", signal: ctrl.signal });
      if (!res.ok) return null;
      const html = await res.text();
      const text = new DOMParser().parseFromString(html, "text/html").body?.textContent || "";
      const m = text.match(/(?:Balance|Total Due|Amount Due)[^0-9]{0,40}([\d,]+\.\d{2})/i);
      return m ? { balance: `₱${m[1]}`, updatedAt: Date.now() } : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function scanLedgerSummary({ onUpdate } = {}) {
    const pageInfo = readLedgerFromPage();
    if (pageInfo) {
      await Storage.set("addu_ledger_summary", pageInfo);
      return pageInfo;
    }

    const cached = await Storage.get("addu_ledger_summary", null);
    const link = findLedgerLink();
    const stale = !cached?.updatedAt || Date.now() - cached.updatedAt > LEDGER_REFRESH_MS;

    if (link && stale && !ledgerRefreshInFlight) {
      ledgerRefreshInFlight = fetchLedgerFromLink(link)
        .then(async (info) => {
          if (!info) return;
          await Storage.set("addu_ledger_summary", info);
          try {
            onUpdate?.(info);
          } catch (err) {
            console.warn("[AdDU SisEnhancers] ledger onUpdate failed:", err);
          }
        })
        .catch(() => {})
        .finally(() => {
          ledgerRefreshInFlight = null;
        });
    }

    return typeof cached?.balance === "string" ? cached : null;
  }

  const CSV_COLUMNS = [
    "Subject Code",
    "Class Code",
    "Descriptive Title",
    "Days",
    "Start Time",
    "End Time",
    "Room",
    "Building",
    "Weekly Contact Hrs",
    "Raw SIS Schedule",
    "Instructor",
    "Instructor Confidence",
    "Units",
    "Class Type",
    "Sections",
  ];

  const CONFIDENCE_LABEL = { confirmed: "Confirmed", estimated: "Estimated", tba: "TBA" };

  const padRow = (cells) => {
    const out = (cells || []).slice(0, CSV_COLUMNS.length);
    while (out.length < CSV_COLUMNS.length) out.push("");
    return out;
  };

  function scheduleBlocks(c) {
    const slots = Array.isArray(c.slots) && c.slots.length ? c.slots : Utils.parseScheduleSlots(c.schedule);
    const groups = new Map();
    for (const s of slots) {
      const key = `${s.startMins}-${s.endMins}-${s.room || ""}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }

    return [...groups.values()].map((group) => {
      const first = group[0];
      const room = first.room || "TBA";
      return {
        days: Utils.DAY_ORDER_ALL.filter((d) => group.some((s) => s.day === d)),
        start: Utils.formatMins(first.startMins),
        end: Utils.formatMins(first.endMins),
        startMins: first.startMins,
        endMins: first.endMins,
        room,
        building: room !== "TBA" ? first.buildingName || first.buildingCode || "" : "",
        weeklyHours: Math.round(((group.length * (first.endMins - first.startMins)) / 60) * 100) / 100,
      };
    });
  }

  function classTypeOf(c, studentSection) {
    const block = TeacherFinder.classifyBlockType(c.sections, studentSection).blockType;
    return block === "mixed" ? "Mixed Block" : block === "block" ? "Block" : "Standard";
  }

  function classToCsvRows(c, studentSection) {
    const subject = c.subject || "";
    const classCode = c.classCode || c.code || "";
    const title = c.title || c.description || "";
    const raw = clean(c.schedule);
    const teacher = clean(c.teacher || c.instructor) || "TBA";
    const confidence = CONFIDENCE_LABEL[c.status] || "TBA";
    const units = c.units ?? "";
    const classType = classTypeOf(c, studentSection);
    const sections = c.sections || "";

    const build = (days, start, end, room, building, hours) =>
      padRow([subject, classCode, title, days, start, end, room, building, hours, raw, teacher, confidence, units, classType, sections]);

    const blocks = scheduleBlocks(c);
    if (!blocks.length) return [build("TBA", "", "", "TBA", "", "")];

    return blocks.map((b) => build(b.days.join(" / "), b.start, b.end, b.room, b.building, b.weeklyHours));
  }

  async function readQpiState() {
    const current = await Storage.get("addu_qpi_sim_state", null);
    if (current !== null && current !== undefined) return current;
    return (await Storage.get("addu_qpi_sim_state_v2", [])) ?? [];
  }

  const MASK = "••••";

  function buildStudentSummary(meta, totalUnits, ledger) {
    const Privacy = window.AdduCompanion.Privacy;
    const active = Boolean(Privacy?.isEnabled?.());
    const filters = active ? Privacy.getFilters() : {};
    const maskedFields = [];
    const field = (name, value, category) => {
      const v = value ?? "";
      if (v === "" || !filters[category]) return v;
      maskedFields.push(name);
      return MASK;
    };

    const summary = {
      idNo: field("idNo", meta.idNo, "identity"),
      name: field("name", meta.name, "identity"),
      course: field("course", meta.course, "academic"),
      year: field("year", meta.year, "academic"),
      section: field("section", meta.section, "academic"),
      curriculumYear: field("curriculumYear", meta.curriculumYear, "curriculumYear"),
      semester: field("semester", meta.semester, "semester"),
      annualQpi: field("annualQpi", meta.annualQpi, "grades"),
      cumulativeQpi: field("cumulativeQpi", meta.cumQpi, "grades"),
      totalEnrolledUnits: field("totalEnrolledUnits", totalUnits, "creditUnits"),
      ledgerBalance: field("ledgerBalance", ledger?.balance, "finance"),
    };
    return { masked: maskedFields.length > 0, maskedFields, ...summary };
  }

  function toSubjectRecord(c, studentSection) {
    return {
      subjectCode: c.subject || "",
      classCode: c.classCode || c.code || "",
      title: c.title || c.description || "",
      instructor: {
        name: clean(c.teacher || c.instructor) || "TBA",
        confidence: CONFIDENCE_LABEL[c.status] || "TBA",
      },
      slots: scheduleBlocks(c),
      rawSchedule: clean(c.schedule),
      units: Utils.toNumber(c.units, 0),
      classType: classTypeOf(c, studentSection),
      sections: String(c.sections || "").split(/[,;]/).map(clean).filter(Boolean),
    };
  }

  async function exportAcademicArchive(format = "json") {
    const schedule = Utils.normalizeSavedSchedule(await Storage.get("addu_active_schedule", null)) || {
      classes: [],
      meta: {},
    };
    const classes = schedule.classes || [];
    const meta = schedule.meta || {};
    const qpiState = await readQpiState();
    const deadlines = Utils.normalizeDeadlines(await Storage.get("addu_deadlines", []));
    const receipts = (await Storage.get("addu_submission_receipts", [])) || [];
    const ledger = await Storage.get("addu_ledger_summary", null);

    const hasSimulation = Array.isArray(qpiState) ? qpiState.length > 0 : Boolean(qpiState?.semesters?.length);
    if (!classes.length && !deadlines.length && !receipts.length && !hasSimulation) {
      throw new Error("Nothing to export yet — scan your enrollment schedule first.");
    }

    const stamp = Date.now();
    const totalUnits = classes.reduce((sum, c) => sum + Utils.toNumber(c.units, 0), 0);

    if (format !== "csv") {
      const payload = {
        exportedAt: new Date(stamp).toISOString(),
        studentSummary: buildStudentSummary(meta, totalUnits, ledger),
        enrolledSubjects: classes.map((c) => toSubjectRecord(c, meta.section)),
        qpiSimulationState: qpiState,
        daiglerCourseLinks: await listDaiglerCourseLinks(),
        upcomingDeadlines: deadlines.filter((d) => d.dueMs === null || d.dueMs >= stamp),
        submissionReceipts: receipts,
      };
      Utils.downloadBlob(
        JSON.stringify(payload, null, 2),
        `AdDU_Academic_Archive_${stamp}.json`,
        "application/json;charset=utf-8"
      );
      return;
    }

    const rows = [CSV_COLUMNS];
    classes.forEach((c) => rows.push(...classToCsvRows(c, meta.section)));

    const annualQpi = Utils.toNumber(meta.annualQpi, NaN);

    rows.push(padRow([]));
    rows.push(padRow(["STUDENT SUMMARY", "Value"]));
    rows.push(padRow(["Student Name", meta.name || "N/A"]));
    rows.push(padRow(["ID No.", meta.idNo || "N/A"]));
    rows.push(padRow(["Course & Section", `${meta.course || ""} ${meta.section || ""}`.trim() || "N/A"]));
    rows.push(padRow(["Semester", meta.semester || "Current"]));
    rows.push(padRow(["Total Enrolled Units", totalUnits]));
    rows.push(padRow(["Ledger Balance", ledger?.balance || "N/A"]));
    rows.push(padRow(["Annual QPI", Number.isFinite(annualQpi) ? annualQpi.toFixed(3) : "N/A"]));

    if (deadlines.length) {
      rows.push(padRow([]));
      rows.push(padRow(["DAIGLER DEADLINES", "Course", "Title", "Due", "Status", "URL"]));
      for (const d of deadlines) {
        rows.push(padRow(["", d.course, d.title, d.dueLabel, d.completed ? "Completed" : "Pending", d.url]));
      }
    }

    if (receipts.length) {
      rows.push(padRow([]));
      rows.push(padRow(["SUBMISSION RECEIPTS", "Course", "Assignment", "Submitted", "Status", "Files"]));
      for (const r of receipts) {
        rows.push(padRow(["", r.course, r.assignment, r.submittedAt || "", "Submitted", (r.files || []).join("; ")]));
      }
    }

    Utils.downloadBlob(
      rows.map((r) => Utils.csvRow(r)).join("\r\n"),
      `AdDU_Academic_Archive_${stamp}.csv`,
      "text/csv;charset=utf-8"
    );
  }

  window.AdduCompanion.SisEnhancers = {
    injectDaiglerAndEmailLinks,
    getPurgeAndPaymentStatus,
    scanLedgerSummary,
    exportAcademicArchive,
    readGmailSender,
    listDaiglerCourseLinks,
  };
})();
