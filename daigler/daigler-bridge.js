(() => {
  "use strict";

  const { Utils, Storage } = window.AdduCompanion;
  const { clean } = Utils;

  const KEY_COURSE_MAP = "addu_daigler_course_map";
  const KEY_COURSE_LINKS = "addu_course_links";
  const KEY_HIDDEN = "addu_daigler_hidden";
  const KEY_DEADLINES = "addu_deadlines";
  const KEY_DEADLINES_SYNCED = "addu_daigler_deadlines_synced_at";
  const KEY_RECEIPTS = "addu_submission_receipts";

  const KEEPALIVE_MS = 9 * 60 * 1000;
  const DEADLINE_SYNC_MS = 15 * 60 * 1000;
  const FETCH_TIMEOUT_MS = 10000;
  const OVERDUE_KEEP_MS = 7 * 24 * 3600 * 1000;
  const MAX_DEADLINES = 100;
  const OBSERVER_DEBOUNCE_MS = 350;

  const EXT_UI = "#addu-tf-panel, .addu-tf-modal-backdrop";
  const CARD_SELECTOR =
    ".dashboard-card, .course-card, .course-listitem, .course-summaryitem, li[data-course-id]";
  const COURSE_LINK_SELECTOR = 'a[href*="/course/view.php?id="]';
  const DYNAMIC_SELECTOR = `${COURSE_LINK_SELECTOR}, [data-region="event-list-item"], .timeline-event-list-item`;
  const UNSAFE_URL_RE = /log-?out|unenrol|unenroll|delete|remove|sesskey=|[?&]confirm=/i;

  let keepAliveTimer = null;
  let lastPingAt = Date.now();

  async function pingSession() {
    if (document.hidden) return;
    lastPingAt = Date.now();
    try {
      await fetch(`${location.origin}/my/`, { method: "HEAD", credentials: "include" });
    } catch {}
  }

  function startSessionKeepAlive() {
    if (keepAliveTimer || location.pathname.startsWith("/login")) return;
    keepAliveTimer = setInterval(pingSession, KEEPALIVE_MS);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - lastPingAt >= KEEPALIVE_MS) pingSession();
    });
  }

  async function detectAndSaveStudentEduEmail() {
    const { pathname, search } = location;
    if (pathname !== "/user/profile.php" && pathname !== "/user/edit.php") return;

    const ownId =
      document.querySelector(".popover-region-notifications[data-userid]")?.dataset.userid ||
      document.querySelector('[data-region="popover-region"][data-userid]')?.dataset.userid ||
      document.querySelector("[data-region='message-drawer'][data-userid]")?.dataset.userid ||
      "";
    const pageId = new URLSearchParams(search).get("id");
    if (pageId && (!ownId || pageId !== ownId)) return;

    const region = document.getElementById("region-main");
    if (!region) return;

    let email =
      region.querySelector("input#id_email")?.value ||
      region.querySelector('a[href^="mailto:"]')?.getAttribute("href") ||
      "";
    try {
      email = decodeURIComponent(email.replace(/^mailto:/i, ""));
    } catch {
      return;
    }
    email = email.split("?")[0].trim().toLowerCase();

    if (/^[a-z0-9._-]+@addu\.edu\.ph$/.test(email)) await Storage.set("addu_student_email", email);
  }

  const subjectKeyOf = (subject) => clean(subject).toUpperCase().replace(/\s+/g, "");

  function matchDaiglerCourseToSis(rawTitle, sisClasses) {
    if (!clean(rawTitle)) return null;

    for (const via of ["code", "subject", "title"]) {
      const hits = sisClasses.filter((c) => Utils.matchCourseTitle(rawTitle, c).via === via);
      if (!hits.length) continue;
      if (via === "title" && new Set(hits.map((c) => subjectKeyOf(c.subject))).size > 1) return null;
      return { cls: hits[0], via };
    }
    return null;
  }

  const renamedNodes = new WeakMap();
  let courseStatus = { sisClasses: 0, matched: 0, renamed: 0, hidden: 0, lastRun: 0 };
  let hiddenCourses = new Set();

  function findTitleNode(link) {
    const holder = link.querySelector(".multiline, .coursename-text") || link;
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
    let best = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!clean(node.nodeValue)) continue;
      if (node.parentElement?.closest(".sr-only, .visually-hidden, .accesshide, .addu-tf-hide-course")) continue;
      if (!best || clean(node.nodeValue).length > clean(best.nodeValue).length) best = node;
    }
    return { holder, node: best };
  }

  async function loadHiddenCourses() {
    const stored = await Storage.get(KEY_HIDDEN, []);
    return new Set((Array.isArray(stored) ? stored : []).map(String));
  }

  async function loadReceipts() {
    const stored = await Storage.get(KEY_RECEIPTS, []);
    return Array.isArray(stored) ? stored.filter((r) => r && typeof r === "object") : [];
  }

  async function loadSisClasses() {
    for (const key of ["addu_active_schedule", "addu_saved_schedule"]) {
      const data = Utils.normalizeSavedSchedule(await Storage.get(key, null));
      if (!data?.classes?.length) continue;

      // Carry the SIS term onto each class so a course from another semester is never matched to it.
      const term = clean(data.semester || data.term);
      return term ? data.classes.map((c) => (clean(c.term) ? c : { ...c, term })) : data.classes;
    }
    return [];
  }

  async function mergeCourseMap(found, sisClasses = []) {
    if (!Object.keys(found).length && !sisClasses.length) return;
    const stored = (await Storage.get(KEY_COURSE_MAP, {})) || {};
    const mirror = (await Storage.get(KEY_COURSE_LINKS, {})) || {};
    const next = { ...mirror, ...stored };

    for (const [key, value] of Object.entries(found)) {
      const oldRank = Utils.courseTermRank(next[key]?.title);
      const newRank = Utils.courseTermRank(value.title);
      if (oldRank && newRank && newRank < oldRank) continue;
      next[key] = value;
    }

    const classesByKey = new Map();
    for (const c of sisClasses) {
      for (const key of [subjectKeyOf(c.subject), clean(c.classCode || c.code)]) {
        if (!key) continue;
        if (!classesByKey.has(key)) classesByKey.set(key, []);
        classesByKey.get(key).push(c);
      }
    }
    for (const [key, value] of Object.entries(next)) {
      const owners = classesByKey.get(key);
      const broken = !value || !/^https?:\/\//i.test(value.url || "") || !clean(value.title);
      if (broken || (owners && !owners.some((c) => Utils.matchCourseTitle(value.title, c).match))) {
        delete next[key];
      }
    }

    const json = JSON.stringify(next);
    if (json !== JSON.stringify(stored)) await Storage.set(KEY_COURSE_MAP, next);
    if (json !== JSON.stringify(mirror)) await Storage.set(KEY_COURSE_LINKS, next);
  }

  function addHideButton(card, courseId) {
    if (card.querySelector(".addu-tf-hide-course")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "addu-tf-hide-course";
    btn.textContent = "Hide";
    btn.title = "Hide this course";
    btn.setAttribute("aria-label", "Hide this course");
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        // Re-read so courses hidden in another tab are not overwritten.
        hiddenCourses = (await loadHiddenCourses()).add(courseId);
        await Storage.set(KEY_HIDDEN, [...hiddenCourses]);
        card.classList.add("addu-dg-hidden");
      } catch (err) {
        console.warn("[AdDU Daigler] hide course failed:", err);
      }
    });
    card.classList.add("addu-dg-card");
    card.appendChild(btn);
  }

  async function runCoursePass() {
    const sisClasses = await loadSisClasses();
    hiddenCourses = await loadHiddenCourses();

    const found = {};
    const matchedIds = new Set();
    const renamedIds = new Set();
    const hiddenIds = new Set();

    for (const link of document.querySelectorAll(COURSE_LINK_SELECTOR)) {
      if (link.closest(EXT_UI)) continue;

      let url;
      try {
        url = new URL(link.href, location.origin);
      } catch {
        continue;
      }
      const courseId = url.searchParams.get("id");
      if (!courseId) continue;

      const card = link.closest(CARD_SELECTOR);
      if (card) {
        const hide = hiddenCourses.has(courseId);
        card.classList.toggle("addu-dg-hidden", hide);
        if (hide) hiddenIds.add(courseId);
        addHideButton(card, courseId);
      }

      const { holder, node } = findTitleNode(link);
      if (!node) continue;

      const prior = renamedNodes.get(node);
      const untouched = !prior || clean(node.nodeValue) !== prior.rendered;
      const rawTitle = untouched ? clean(holder.getAttribute("title") || node.nodeValue) : prior.original;
      if (rawTitle.length < 3) continue;

      const hit = matchDaiglerCourseToSis(rawTitle, sisClasses);
      if (!hit) continue;
      const matched = hit.cls;
      matchedIds.add(courseId);

      const entry = { url: url.href, title: rawTitle, courseId };
      const normKey = subjectKeyOf(matched.subject);
      const existing = normKey ? found[normKey] : null;
      const isNewerTerm = () => Utils.courseTermRank(rawTitle) > Utils.courseTermRank(existing.title);
      if (normKey && (!existing || (existing.courseId !== courseId && isNewerTerm()))) {
        found[normKey] = entry;
      }
      const classCode = clean(matched.classCode || matched.code);
      if (classCode) found[classCode] = entry;

      if (!card) continue;
      const teacher = clean(matched.teacher || matched.instructor);
      const prof = teacher && !/^TBA/i.test(teacher) ? teacher.split(",")[0] : "";
      const rendered = clean(
        `${matched.subject}${matched.title ? ` · ${matched.title}` : ""}${prof ? ` (${prof})` : ""}`
      );
      if (clean(node.nodeValue) !== rendered) {
        node.nodeValue = rendered;
        holder.setAttribute("title", rawTitle);
      }
      renamedNodes.set(node, { original: rawTitle, rendered });
      renamedIds.add(courseId);
    }

    await mergeCourseMap(found, sisClasses);

    courseStatus = {
      sisClasses: sisClasses.length,
      matched: matchedIds.size,
      renamed: renamedIds.size,
      hidden: hiddenIds.size,
      lastRun: Date.now(),
    };
  }

  let coursePass = null;
  let courseRerun = false;

  function syncAndRenameCourses() {
    if (coursePass) {
      courseRerun = true;
      return coursePass;
    }
    coursePass = (async () => {
      do {
        courseRerun = false;
        await runCoursePass();
      } while (courseRerun);
    })().finally(() => {
      coursePass = null;
    });
    return coursePass;
  }

  async function unhideAllCourses() {
    hiddenCourses = new Set();
    await Storage.set(KEY_HIDDEN, []);
    document.querySelectorAll(".addu-dg-hidden").forEach((el) => el.classList.remove("addu-dg-hidden"));
    courseStatus = { ...courseStatus, hidden: 0 };
  }

  let observer = null;
  let observerTimer = null;

  function isRelevantNode(node) {
    if (node.nodeType !== Node.ELEMENT_NODE || node.closest(EXT_UI)) return false;
    return node.matches(DYNAMIC_SELECTOR) || Boolean(node.querySelector(DYNAMIC_SELECTOR));
  }

  function startDynamicObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      if (!mutations.some((m) => [...m.addedNodes].some(isRelevantNode))) return;
      clearTimeout(observerTimer);
      observerTimer = setTimeout(async () => {
        try {
          await syncAndRenameCourses();
          await mergeDeadlines(scrapeTimeline());
        } catch (err) {
          console.warn("[AdDU Daigler] dynamic refresh failed:", err);
        }
      }, OBSERVER_DEBOUNCE_MS);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function safeActivity(href) {
    if (!href) return null;
    let url;
    try {
      url = new URL(href, location.origin);
    } catch {
      return null;
    }
    if (url.origin !== location.origin || UNSAFE_URL_RE.test(url.pathname + url.search)) return null;
    const mod = url.pathname.match(/\/mod\/([a-z0-9_]+)\/view\.php$/i);
    const cmid = url.searchParams.get("id");
    if (!mod || !/^\d+$/.test(cmid || "")) return null;
    return {
      id: `dg_${mod[1].toLowerCase()}_${cmid}`,
      url: `${url.origin}${url.pathname}?id=${cmid}`,
    };
  }

  function parseClockMins(text) {
    let m = String(text || "").match(/\b(\d{1,2}):(\d{2})\s*([AP])\.?\s*M\.?/i);
    if (m) {
      let h = Number(m[1]) % 12;
      if (/p/i.test(m[3])) h += 12;
      return h * 60 + Number(m[2]);
    }
    m = String(text || "").match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  function toDueMs(unixSeconds, mins) {
    const ts = Number(unixSeconds) * 1000;
    if (!Number.isFinite(ts) || ts <= 0) return null;
    const offset = 8 * 3600 * 1000;
    const dayStart = Math.floor((ts + offset) / 86400000) * 86400000 - offset;
    if (mins !== null) return dayStart + mins * 60000;
    return ts === dayStart ? dayStart + (23 * 60 + 59) * 60000 : ts;
  }

  const cleanEventTitle = (title) =>
    clean(title).replace(/\s+(?:is due|closes|is overdue|should be completed)\.?$/i, "");
  const isOpeningEvent = (title) => /\sopens\.?$/i.test(clean(title));

  function scrapeTimeline() {
    const out = [];
    let dayTs = null;
    const nodes = document.querySelectorAll(
      '[data-region="event-list-content-date"][data-timestamp], [data-region="event-list-item"], .timeline-event-list-item'
    );

    for (const node of nodes) {
      if (node.dataset.region === "event-list-content-date") {
        dayTs = node.dataset.timestamp;
        continue;
      }
      if (!dayTs) continue;

      const link = node.querySelector('.event-name a[href*="/mod/"]') || node.querySelector('a[href*="/mod/"]');
      const activity = safeActivity(link?.getAttribute("href"));
      if (!activity) continue;

      const rawTitle = clean(link.textContent) || clean(link.getAttribute("title"));
      if (!rawTitle || isOpeningEvent(link.getAttribute("title") || rawTitle)) continue;

      const meta = clean(node.querySelector(".event-name-container small")?.textContent);
      const course = meta.includes("·") ? clean(meta.split("·").pop()) : "";
      const timeText = [...node.querySelectorAll("small")]
        .map((el) => clean(el.textContent))
        .find((t) => /^\d{1,2}:\d{2}(\s*[AP]\.?M\.?)?$/i.test(t));

      out.push({
        ...activity,
        title: cleanEventTitle(rawTitle),
        course,
        dueMs: toDueMs(dayTs, parseClockMins(timeText)),
      });
    }
    return out;
  }

  function scrapeUpcomingPage(doc) {
    const out = [];
    for (const event of doc.querySelectorAll("div.event[data-event-id]")) {
      const link = event.querySelector('.card-footer a[href*="/mod/"]') || event.querySelector('a[href*="/mod/"]');
      const activity = safeActivity(link?.getAttribute("href"));
      if (!activity) continue;

      const rawTitle = clean(event.dataset.eventTitle || event.querySelector("h3.name, .name")?.textContent);
      if (!rawTitle || isOpeningEvent(rawTitle)) continue;

      const dayLink = event.querySelector('a[href*="calendar/view.php"][href*="time="]');
      if (!dayLink) continue;
      let ts = "";
      try {
        ts = new URL(dayLink.getAttribute("href"), location.origin).searchParams.get("time");
      } catch {
        continue;
      }
      const row = dayLink.parentElement?.textContent || "";

      out.push({
        ...activity,
        title: cleanEventTitle(rawTitle),
        course: clean(event.querySelector('a[href*="/course/view.php"]')?.textContent),
        dueMs: toDueMs(ts, parseClockMins(row)),
      });
    }
    return out;
  }

  let deadlineChain = Promise.resolve();
  const exclusive = (fn) => {
    const next = deadlineChain.then(fn);
    deadlineChain = next.catch(() => {});
    return next;
  };

  function mergeDeadlines(fresh) {
    return exclusive(async () => {
      if (!fresh.length) return 0;
      const before = await Storage.get(KEY_DEADLINES, []);
      const map = new Map(Utils.normalizeDeadlines(before).map((d) => [d.id, d]));
      const receipts = await loadReceipts();
      const submitted = new Set(receipts.map((r) => safeActivity(r.url)?.id).filter(Boolean));

      const batch = new Map();
      for (const item of fresh) {
        if (item.dueMs === null) continue;
        const seen = batch.get(item.id);
        if (!seen || item.dueMs < seen.dueMs) batch.set(item.id, item);
      }

      for (const item of batch.values()) {
        const old = map.get(item.id);
        const next = Utils.normalizeDeadline({
          ...item,
          course: item.course || old?.course || "",
          completed: old ? old.completed : submitted.has(item.id),
        });
        if (next) map.set(next.id, next);
      }

      const cutoff = Date.now() - OVERDUE_KEEP_MS;
      const list = Utils.normalizeDeadlines([...map.values()])
        .filter((d) => d.dueMs === null || d.dueMs > cutoff)
        .slice(0, MAX_DEADLINES);

      if (JSON.stringify(list) !== JSON.stringify(before)) await Storage.set(KEY_DEADLINES, list);
      return batch.size;
    });
  }

  function setDeadlineCompleted(id, completed) {
    return exclusive(async () => {
      const list = Utils.normalizeDeadlines(await Storage.get(KEY_DEADLINES, []));
      const item = list.find((d) => d.id === id);
      if (!item) return false;
      item.completed = Boolean(completed);
      return Storage.set(KEY_DEADLINES, list);
    });
  }

  async function fetchUpcomingEvents() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${location.origin}/calendar/view.php?view=upcoming`, {
        method: "GET",
        credentials: "include",
        signal: ctrl.signal,
      });
      if (!res.ok || /\/login\//.test(res.url)) return null;
      return scrapeUpcomingPage(new DOMParser().parseFromString(await res.text(), "text/html"));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function syncDeadlines({ force = false } = {}) {
    if (location.pathname.startsWith("/login")) return { found: 0, calendarOk: null };

    let calendarOk = null;
    let remote = [];
    const last = Number(await Storage.get(KEY_DEADLINES_SYNCED, 0)) || 0;

    if (force || Date.now() - last > DEADLINE_SYNC_MS) {
      const events = await fetchUpcomingEvents();
      calendarOk = events !== null;
      if (calendarOk) {
        remote = events;
        await Storage.set(KEY_DEADLINES_SYNCED, Date.now());
      }
    }

    const byId = new Map(scrapeTimeline().map((d) => [d.id, d]));
    for (const d of remote) byId.set(d.id, { ...byId.get(d.id), ...d });

    const found = await mergeDeadlines([...byId.values()]);
    return { found, calendarOk };
  }

  async function captureSubmissionReceipt() {
    const { pathname, search, origin } = location;
    if (!pathname.endsWith("/mod/assign/view.php")) return;

    const params = new URLSearchParams(search);
    const cmid = params.get("id");
    const action = params.get("action");
    if (!/^\d+$/.test(cmid || "") || (action && action !== "view")) return;

    const table = document
      .getElementById("region-main")
      ?.querySelector(".submissionstatustable, .submissionsummarytable");
    if (!table) return;

    const rows = [...table.querySelectorAll("tr")];
    const cellFor = (label) => {
      const row = rows.find((tr) => label.test(clean(tr.querySelector("th, td")?.textContent)));
      return row ? clean(row.querySelector("td:last-child")?.textContent) : "";
    };
    if (!/^submitted for grading/i.test(cellFor(/^submission status$/i))) return;

    const activity = safeActivity(`${origin}${pathname}?id=${cmid}`);
    if (!activity) return;

    const crumbs = [...document.querySelectorAll(".breadcrumb a[href]")];
    const courseCrumb = crumbs.find((a) => a.getAttribute("href").includes("/course/view.php"));
    const assignCrumb = crumbs.find((a) => a.getAttribute("href").includes("/mod/assign/view.php"));
    const assignment =
      clean(assignCrumb?.getAttribute("title") || assignCrumb?.textContent) ||
      clean(document.title.split("|")[0].split(":").pop()) ||
      "Assignment";
    const course = clean(courseCrumb?.getAttribute("title") || courseCrumb?.textContent) || "Course";
    const submittedAt = cellFor(/^last modified$/i);
    const files = [...table.querySelectorAll('.fileuploadsubmission a, a[href*="assignsubmission_file"]')]
      .map((a) => clean(a.textContent))
      .filter(Boolean);

    const receiptId = `${activity.id}|${submittedAt}`;
    const stored = await loadReceipts();
    const duplicate = stored.some(
      (r) =>
        r.id === receiptId ||
        (safeActivity(r.url)?.id === activity.id && (!submittedAt || r.submittedAt === submittedAt))
    );

    if (!duplicate) {
      stored.unshift({
        id: receiptId,
        course,
        assignment,
        submittedAt: submittedAt || Utils.formatManilaDateTime(Date.now()),
        files: [...new Set(files)],
        url: activity.url,
      });
      await Storage.set(KEY_RECEIPTS, stored.slice(0, 100));
    }

    await setDeadlineCompleted(activity.id, true);
  }

  window.AdduCompanion.DaiglerBridge = {
    startSessionKeepAlive,
    detectAndSaveStudentEduEmail,
    syncAndRenameCourses,
    startDynamicObserver,
    unhideAllCourses,
    getCourseStatus: () => ({ ...courseStatus }),
    syncDeadlines,
    setDeadlineCompleted,
    captureSubmissionReceipt,
  };
})();
