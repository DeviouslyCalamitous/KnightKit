(() => {
  "use strict";

  const { Storage, Utils, ExtensionTheme } = window.AdduCompanion || {};
  const $ = (id) => document.getElementById(id);

  if (!Storage || !Utils || !ExtensionTheme) {
    const el = $("next-class-content");
    if (el) {
      el.innerHTML =
        '<div class="empty-title">Extension files failed to load</div><div class="empty-sub">Reload the extension from chrome://extensions.</div>';
    }
    return;
  }

  const { clean, escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const SCHEDULE_KEY = "addu_active_schedule";
  const DEADLINES_KEY = "addu_deadlines";
  const THEME_CACHE_KEY = "addu_popup_theme_cache";

  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const DAY_IDX = { Su: 0, M: 1, T: 2, W: 3, Th: 4, F: 5, Sa: 6 };

  const URGENT_MS = 6 * 3600 * 1000;
  const SOON_MS = 24 * 3600 * 1000;
  const MAX_DEADLINES = 3;

  let sessions = [];
  let hasClasses = false;
  let lastClassKey = null;
  let deadlines = [];
  let tickTimer = null;
  let deadlinesPainted = false;
  const unsubscribers = [];

  try {
    const cached = localStorage.getItem(THEME_CACHE_KEY);
    if (cached) {
      const root = document.documentElement;
      for (const [name, value] of Object.entries(ExtensionTheme.getTokens(cached))) {
        root.style.setProperty(name, value);
      }
    }
  } catch {}

  function syncSelectedChip() {
    const current = ExtensionTheme.getTheme();
    document.querySelectorAll("[data-ext-theme-opt]").forEach((chip) => {
      chip.classList.toggle("is-selected", chip.dataset.extThemeOpt === current);
    });
  }

  function renderThemePicker() {
    const grid = $("theme-grid");
    grid.innerHTML = ExtensionTheme.THEMES.map(
      (t) => `
      <button type="button" class="theme-chip" data-ext-theme-opt="${escAttr(t.id)}">
        <span class="theme-swatch" style="background:${escAttr(t.swatch)}"></span>
        <span>${esc(t.name)}</span>
      </button>`
    ).join("");

    grid.querySelectorAll(".theme-chip").forEach((btn) => {
      btn.addEventListener("click", () => ExtensionTheme.setTheme(btn.dataset.extThemeOpt));
    });
    syncSelectedChip();
  }

  unsubscribers.push(
    ExtensionTheme.onChange(({ theme }) => {
      try {
        localStorage.setItem(THEME_CACHE_KEY, theme);
      } catch {}
      syncSelectedChip();
    })
  );

  const pad2 = (n) => String(n).padStart(2, "0");

  function formatCountdown(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}m ${pad2(sec)}s`;
  }

  function formatRelative(ms) {
    if (ms <= 0) return "due now";
    const totalMin = Math.max(1, Math.floor(ms / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d >= 2) return `in ${d}d ${h}h`;
    if (d === 1 || h) return `in ${d * 24 + h}h ${pad2(m)}m`;
    return `in ${m}m`;
  }

  const hasInstructor = (name) => Boolean(name) && !/^TBA/i.test(name);

  function replayFresh(el) {
    if (!el) return;
    el.classList.remove("is-fresh");
    void el.offsetWidth;
    el.classList.add("is-fresh");
  }

  function buildSessions(schedule) {
    const out = [];
    const seen = new Set();

    for (const cls of schedule?.classes || []) {
      const code = clean(cls.subject || cls.code) || "SUBJ";
      const instructor = clean(cls.instructor);

      for (const slot of cls.slots || []) {
        const dayIdx = DAY_IDX[slot.day];
        if (dayIdx === undefined || !Number.isFinite(slot.startMins) || !Number.isFinite(slot.endMins)) continue;

        const id = `${code}|${slot.day}|${slot.startMins}|${slot.endMins}`;
        if (seen.has(id)) continue;
        seen.add(id);

        out.push({
          id,
          code,
          description: clean(cls.title || cls.description),
          instructor: hasInstructor(instructor) ? instructor : "",
          room: clean(slot.room || cls.room),
          dayIdx,
          startSec: slot.startMins * 60,
          endSec: slot.endMins * 60,
          timeLabel: slot.timeLabel || "",
        });
      }
    }
    return out;
  }

  function setSchedule(raw) {
    const schedule = Utils.normalizeSavedSchedule(raw);
    const badge = $("course-badge");

    badge.textContent = schedule?.course || "";
    badge.title = [schedule?.studentName, schedule?.course, schedule?.term].filter(Boolean).join(" · ");

    hasClasses = Boolean(schedule?.classes?.length);
    sessions = buildSessions(schedule);
    lastClassKey = null;
  }

  const byStart = (a, b) => a.startSec - b.startSec;

  function computeClassState(clock) {
    if (!hasClasses) return { kind: "unsynced", key: "unsynced" };
    if (!sessions.length) return { kind: "untimed", key: "untimed" };

    const nowSec = clock.secondsOfDay;
    const today = sessions.filter((s) => s.dayIdx === clock.dayIdx).sort(byStart);
    const ongoing = today.find((s) => s.startSec <= nowSec && nowSec < s.endSec);
    const upcoming = today.find((s) => s.startSec > nowSec);
    const active = ongoing || upcoming;

    if (active) {
      return {
        kind: ongoing ? "ongoing" : "upcoming",
        active,
        today,
        key: `${ongoing ? "ongoing" : "upcoming"}|${active.id}|${clock.dateKey}`,
      };
    }

    let next = null;
    for (let offset = 1; offset <= 7 && !next; offset++) {
      const dayIdx = (clock.dayIdx + offset) % 7;
      const list = sessions.filter((s) => s.dayIdx === dayIdx).sort(byStart);
      if (list.length) {
        next = {
          session: list[0],
          label: offset === 1 ? "Tomorrow" : offset === 7 ? `Next ${DAY_NAMES[dayIdx]}` : DAY_NAMES[dayIdx],
        };
      }
    }

    return {
      kind: today.length ? "done" : "free",
      today,
      next,
      key: `${today.length ? "done" : "free"}|${next?.session.id || "none"}|${clock.dateKey}`,
    };
  }

  function setPill(text, live) {
    const pill = $("next-class-pill");
    if (!text) {
      pill.style.display = "none";
      return;
    }
    if (pill.textContent !== text) pill.textContent = text;
    pill.className = live ? "status-pill is-live" : "status-pill";
    pill.style.display = "inline-block";
  }

  function pillTextFor(state, clock) {
    if (state.kind === "ongoing") return `Ends in ${formatCountdown(state.active.endSec - clock.secondsOfDay)}`;
    if (state.kind === "upcoming") return `In ${formatCountdown(state.active.startSec - clock.secondsOfDay)}`;
    return "";
  }

  function paintClassCard(state, clock) {
    const label = $("next-class-label");
    const content = $("next-class-content");

    if (state.kind === "unsynced") {
      label.textContent = "NEXT CLASS";
      setPill("");
      content.innerHTML = `
        <div class="empty-title">No schedule synced yet</div>
        <div class="empty-sub">Open SIS My Enrollment and click Re-Scan Schedule.</div>`;
      return;
    }

    if (state.kind === "untimed") {
      label.textContent = "NEXT CLASS";
      setPill("");
      content.innerHTML = `
        <div class="empty-title">No timed classes found</div>
        <div class="empty-sub">Click Re-Scan Schedule on your SIS enrollment page.</div>`;
      return;
    }

    if (state.active) {
      const a = state.active;
      const later = state.today.filter((s) => s.startSec > a.startSec).slice(0, 3);
      label.textContent = state.kind === "ongoing" ? "IN PROGRESS NOW" : "NEXT CLASS TODAY";
      setPill(pillTextFor(state, clock), state.kind === "ongoing");

      content.innerHTML = `
        <div class="class-main">
          <span class="class-code">${esc(a.code)}</span>
          ${a.room ? `<span class="room-badge">${esc(a.room)}</span>` : ""}
        </div>
        ${a.description ? `<div class="class-desc">${esc(a.description)}</div>` : ""}
        <div class="class-meta">${esc(a.timeLabel)}${a.instructor ? ` · ${esc(a.instructor)}` : ""}</div>
        ${
          later.length
            ? `<div class="later-list">${later
                .map(
                  (r) => `
              <div class="later-item">
                <div><strong>${esc(r.code)}</strong> · ${esc(r.timeLabel)}</div>
                <span>${esc(r.room || "TBA")}</span>
              </div>`
                )
                .join("")}</div>`
            : ""
        }`;
      return;
    }

    label.textContent = "NEXT CLASS";
    setPill("");
    const n = state.next;
    content.innerHTML = `
      <div class="empty-title">${state.kind === "done" ? "No more classes today" : `No classes today (${esc(DAY_NAMES[clock.dayIdx])})`}</div>
      <div class="empty-sub">${
        n
          ? `Next up (${esc(n.label)}): <strong>${esc(n.session.code)}</strong> · ${esc(n.session.timeLabel)}${
              n.session.room ? ` (${esc(n.session.room)})` : ""
            }`
          : "Enjoy your free day."
      }</div>`;
  }

  function updateClassCard(clock) {
    const state = computeClassState(clock);
    if (state.key !== lastClassKey) {
      const firstPaint = lastClassKey === null;
      lastClassKey = state.key;
      paintClassCard(state, clock);
      if (!firstPaint) replayFresh($("next-class-content"));
    } else if (state.active) {
      setPill(pillTextFor(state, clock), state.kind === "ongoing");
    }
  }

  const tierOf = (remMs) => (remMs <= URGENT_MS ? "is-urgent" : remMs <= SOON_MS ? "is-soon" : "");

  function setDeadlines(raw) {
    deadlines = Utils.normalizeDeadlines(raw).filter((d) => !d.completed);
    paintDeadlines(Date.now());
    if (deadlinesPainted) replayFresh($("deadlines-content"));
    deadlinesPainted = true;
  }

  function paintDeadlines(now) {
    const container = $("deadlines-content");
    const upcoming = deadlines.filter((d) => d.dueMs === null || d.dueMs > now);

    if (!upcoming.length) {
      container.innerHTML = `<div class="empty-sub">No synced deadlines yet.</div>`;
      return;
    }

    const shown = upcoming.slice(0, MAX_DEADLINES);
    const extra = upcoming.length - shown.length;

    container.innerHTML = `
      <div class="deadline-list">
        ${shown
          .map((d) => {
            const rem = d.dueMs === null ? null : d.dueMs - now;
            const tier = rem === null ? "" : tierOf(rem);
            const tag = d.url ? "a" : "div";
            const attrs = d.url ? ` href="${escAttr(d.url)}" target="_blank" rel="noopener noreferrer"` : "";
            const due = d.dueMs === null ? "" : ` data-due-ms="${d.dueMs}"`;
            return `
          <${tag} class="deadline-item ${tier}"${attrs}${due}>
            <div class="deadline-main">
              <span class="deadline-title">${esc(d.title)}</span>
              ${d.course ? `<span class="deadline-course">${esc(d.course)}</span>` : ""}
            </div>
            <div class="deadline-side">
              <span class="deadline-rel">${rem === null ? "" : esc(formatRelative(rem))}</span>
              <span class="deadline-due">${esc(d.dueLabel)}</span>
            </div>
          </${tag}>`;
          })
          .join("")}
      </div>
      ${extra > 0 ? `<div class="deadline-more">+${extra} more on Daigler25</div>` : ""}`;
  }

  function updateDeadlineTicks(now) {
    for (const el of document.querySelectorAll(".deadline-item[data-due-ms]")) {
      const rem = Number(el.dataset.dueMs) - now;
      if (rem <= 0) {
        paintDeadlines(now);
        return;
      }
      const rel = el.querySelector(".deadline-rel");
      const text = formatRelative(rem);
      if (rel && rel.textContent !== text) rel.textContent = text;
      el.classList.toggle("is-urgent", rem <= URGENT_MS);
      el.classList.toggle("is-soon", rem > URGENT_MS && rem <= SOON_MS);
    }
  }

  function tick() {
    const now = Date.now();
    updateClassCard(Utils.manilaClock(now));
    updateDeadlineTicks(now);
  }

  function teardown() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    unsubscribers.splice(0).forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  async function openOrFocusUrl(targetUrl, matchPattern) {
    try {
      const tabs = await chrome.tabs.query({ url: matchPattern });
      if (tabs?.length) {
        await chrome.tabs.update(tabs[0].id, { active: true });
        if (tabs[0].windowId) await chrome.windows.update(tabs[0].windowId, { focused: true });
        window.close();
        return;
      }
    } catch {}
    await chrome.tabs.create({ url: targetUrl });
    window.close();
  }

  async function init() {
    const toggleBtn = $("theme-toggle-btn");
    const drawer = $("theme-drawer");

    toggleBtn.addEventListener("click", () => {
      const isOpen = drawer.classList.toggle("is-open");
      toggleBtn.classList.toggle("is-active", isOpen);
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
    });

    $("open-sis-btn").addEventListener("click", () =>
      openOrFocusUrl("https://sis.addu.edu.ph", "*://sis.addu.edu.ph/*")
    );
    $("open-daigler-btn").addEventListener("click", () =>
      openOrFocusUrl("https://daigler25.addu.edu.ph", "*://daigler25.addu.edu.ph/*")
    );

    renderThemePicker();

    try {
      const [schedule, rawDeadlines] = await Promise.all([
        Storage.get(SCHEDULE_KEY, null),
        Storage.get(DEADLINES_KEY, []),
      ]);
      setSchedule(schedule);
      setDeadlines(rawDeadlines);
    } catch {
      $("next-class-content").innerHTML = `
        <div class="empty-title">Unable to read saved schedule</div>
        <div class="empty-sub">Open SIS My Enrollment and click Re-Scan Schedule.</div>`;
    }

    tick();
    tickTimer = setInterval(tick, 1000);

    unsubscribers.push(
      Storage.onChanged(
        (changes) => {
          if (changes[SCHEDULE_KEY]) setSchedule(changes[SCHEDULE_KEY].newValue ?? null);
          if (changes[DEADLINES_KEY]) setDeadlines(changes[DEADLINES_KEY].newValue ?? []);
          tick();
        },
        { keys: [SCHEDULE_KEY, DEADLINES_KEY] }
      )
    );

    window.addEventListener("pagehide", teardown, { once: true });
  }

  init();
})();
