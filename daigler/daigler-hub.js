(() => {
  "use strict";

  const { Privacy, ExtensionTheme, DaiglerBridge, DaiglerTools, Storage, Utils } = window.AdduCompanion;
  const { escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const KEY_DEADLINES = "addu_deadlines";
  const KEY_PRIVACY = "addu_privacy_blur";
  const URGENT_MS = 6 * 3600 * 1000;
  const SOON_MS = 24 * 3600 * 1000;

  const TOOLS = [
    { id: "addu-dg-dark", icon: "🌙", title: "Dark Mode", desc: "Darken Daigler pages", toggle: true },
    { id: "addu-dg-focus", icon: "📖", title: "Focus Reader", desc: "Hide side panels", toggle: true },
    { id: "addu-dg-due", icon: "⏰", title: "Due Soon", desc: "Upcoming assignments & quizzes" },
    { id: "addu-dg-beadle", icon: "📋", title: "Beadle Roster", desc: "Attendance list for this course" },
    { id: "addu-dg-unhide", icon: "👁", title: "Show Hidden", desc: "Restore hidden courses" },
  ];

  const byId = (id) => document.getElementById(id);

  let statusTimer = null;

  function setStatus(message, tone = "ok") {
    const el = byId("addu-dg-status");
    if (!el) return;
    el.textContent = message;
    el.className = `addu-dg-status is-${tone}`;
    clearTimeout(statusTimer);
    if (tone !== "err") statusTimer = setTimeout(() => (el.textContent = ""), 5000);
  }

  async function guard(label, fn) {
    try {
      return await fn();
    } catch (err) {
      console.warn(`[AdDU DaiglerHub] ${label} failed:`, err);
      setStatus(`${label} failed. Reload the page.`, "err");
      return undefined;
    }
  }

  function bind(el, label, handler) {
    let busy = false;
    el.addEventListener("click", async (e) => {
      if (busy) return;
      busy = true;
      try {
        await guard(label, () => handler(e));
      } finally {
        busy = false;
      }
    });
  }

  function formatRelative(ms) {
    if (ms <= 0) return "overdue";
    const mins = Math.max(1, Math.floor(ms / 60000));
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    if (d) return `in ${d}d ${h}h`;
    return h ? `in ${h}h ${mins % 60}m` : `in ${mins}m`;
  }

  async function openDueBoard() {
    let items = [];
    let showDone = false;
    let animateRows = true;
    let unsubscribe = () => {};
    let ticker = null;

    const { overlay } = DaiglerTools.createModal({
      id: "addu-dg-due-modal",
      title: "Due Soon",
      subtitle: "Assignments & quizzes",
      actions: `
        <button type="button" class="addu-tf-btn" data-dg-done-toggle aria-pressed="false">Show done</button>
        <button type="button" class="addu-tf-btn addu-tf-btn--primary" data-dg-refresh>Refresh</button>`,
      body: `
        <p class="addu-tf-muted" role="status" data-dg-note></p>
        <div class="addu-tf-scroll-list addu-dg-scroll" data-dg-list></div>`,
      onClosed: () => {
        unsubscribe();
        clearInterval(ticker);
      },
    });

    const list = overlay.querySelector("[data-dg-list]");
    const note = overlay.querySelector("[data-dg-note]");

    function render() {
      const now = Date.now();
      const visible = items.filter(
        (d) => (showDone || !d.completed) && (d.dueMs === null || d.dueMs > now - SOON_MS)
      );
      list.innerHTML = visible.length
        ? visible
            .map((d, idx) => {
              const rem = d.dueMs === null ? null : d.dueMs - now;
              const tier = d.completed
                ? "is-done"
                : rem === null
                  ? ""
                  : rem <= URGENT_MS
                    ? "is-urgent"
                    : rem <= SOON_MS
                      ? "is-soon"
                      : "";
              const title = d.url
                ? `<a href="${escAttr(d.url)}">${esc(d.title)}</a>`
                : `<span>${esc(d.title)}</span>`;
              return `
              <div class="addu-dg-due ${tier}${animateRows ? " is-enter" : ""}" style="--i:${Math.min(idx, 8)}">
                <div class="addu-dg-due-main">
                  <strong>${title}</strong>
                  <span>${esc(d.course)}</span>
                </div>
                <div class="addu-dg-due-side">
                  <strong>${rem === null ? "No date" : esc(formatRelative(rem))}</strong>
                  <span>${esc(d.dueLabel)}</span>
                </div>
                <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-id="${escAttr(d.id)}">${
                  d.completed ? "Undo" : "Done"
                }</button>
              </div>`;
            })
            .join("")
        : `<p class="addu-tf-muted">Nothing due. Press Refresh to sync.</p>`;
      if (visible.length) animateRows = false;
    }

    async function load() {
      items = Utils.normalizeDeadlines(await Storage.get(KEY_DEADLINES, []));
      render();
    }

    async function refresh(force) {
      note.textContent = "Syncing…";
      const result = await DaiglerBridge.syncDeadlines({ force });
      note.textContent =
        result.calendarOk === false
          ? "Couldn't sync. Showing saved items."
          : "";
      await load();
    }

    list.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-id]");
      if (!btn) return;
      const item = items.find((d) => d.id === btn.dataset.id);
      if (item) guard("Update deadline", () => DaiglerBridge.setDeadlineCompleted(item.id, !item.completed));
    });
    overlay.querySelector("[data-dg-done-toggle]").addEventListener("click", (e) => {
      showDone = !showDone;
      e.currentTarget.setAttribute("aria-pressed", String(showDone));
      e.currentTarget.textContent = showDone ? "Hide done" : "Show done";
      render();
    });
    bind(overlay.querySelector("[data-dg-refresh]"), "Deadline refresh", () => refresh(true));

    unsubscribe = Storage.onChanged(() => load(), { keys: [KEY_DEADLINES] });
    ticker = setInterval(() => {
      if (!document.hidden && !list.contains(document.activeElement)) render();
    }, 60000);

    await load();
    await guard("Deadline sync", () => refresh(false));
  }

  function toolButton(t, i) {
    return `
      <button type="button" class="addu-dg-tool" id="${t.id}" style="--i:${i}" ${t.toggle ? 'aria-pressed="false"' : ""}>
        <span class="addu-dg-tool-icon" aria-hidden="true">${t.icon}</span>
        <span class="addu-dg-tool-copy">
          <span class="addu-dg-tool-title">${esc(t.title)}</span>
          <span class="addu-dg-tool-desc">${esc(t.desc)}</span>
        </span>
        ${t.toggle ? '<span class="addu-dg-tool-state">Off</span>' : ""}
      </button>`;
  }

  function panelMarkup() {
    const themes = ExtensionTheme.THEMES;
    return `
      <div class="addu-tf-header">
        <div class="addu-tf-title-group">
          <span class="addu-tf-crest"></span>
          <span class="addu-tf-title">KnightKit</span>
        </div>
        <div class="addu-tf-head-actions">
          <button type="button" class="addu-tf-icon-btn" id="addu-tf-privacy-btn" title="Privacy blur (Alt+B)" aria-label="Privacy blur">👁</button>
          <button type="button" class="addu-tf-icon-btn" id="addu-tf-min" title="Close" aria-label="Close">✕</button>
        </div>
      </div>

      <div class="addu-tf-body">
        <div class="addu-dg-tabs" role="tablist" aria-label="Views" data-active="tools">
          <button type="button" role="tab" id="addu-dg-tab-tools" class="addu-dg-tab" data-view="tools" aria-selected="true" aria-controls="addu-dg-view-tools">Tools</button>
          <button type="button" role="tab" id="addu-dg-tab-settings" class="addu-dg-tab" data-view="settings" aria-selected="false" aria-controls="addu-dg-view-settings">Settings</button>
        </div>

        <div class="addu-dg-view" id="addu-dg-view-tools" role="tabpanel" aria-labelledby="addu-dg-tab-tools">
          ${TOOLS.map(toolButton).join("")}
        </div>

        <div class="addu-dg-view" id="addu-dg-view-settings" role="tabpanel" aria-labelledby="addu-dg-tab-settings" hidden>
          <label class="addu-dg-section" for="addu-dg-theme-select">Page theme</label>
          <select id="addu-dg-theme-select" class="addu-tf-select addu-tf-select--xs">
            ${themes
              .map(
                (t) =>
                  `<option value="${escAttr(t.id)}">${esc(t.id === "light" ? "Light (default)" : t.name)}</option>`
              )
              .join("")}
          </select>

          <span class="addu-dg-section">KnightKit theme</span>
          <div class="addu-tf-theme-grid">
            ${themes
              .map(
                (t) => `
              <button type="button" class="addu-tf-theme-opt ${
                t.id === ExtensionTheme.getTheme() ? "is-selected" : ""
              }" data-ext-theme-opt="${escAttr(t.id)}" title="${escAttr(t.name)}">
                <span class="addu-tf-theme-dot" style="background:${escAttr(t.swatch)};"></span>
                <span>${esc(t.name)}</span>
              </button>`
              )
              .join("")}
          </div>

          <span class="addu-dg-section">Privacy blur</span>
          <label class="addu-tf-blur-opt">
            <input type="checkbox" id="addu-dg-privacy"> Blur names, photos and grades
          </label>
          <span class="addu-dg-hint">Shortcut: Alt+B</span>

          <span class="addu-dg-section">Course names</span>
          <span class="addu-dg-hint" id="addu-dg-renamer"></span>
          <button type="button" class="addu-tf-btn addu-tf-btn--xs" id="addu-dg-rescan">Rerun</button>
        </div>

        <div class="addu-dg-status" id="addu-dg-status" role="status" aria-live="polite"></div>
      </div>`;
  }

  function setPressed(id, on) {
    const btn = byId(id);
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(on));
    btn.querySelector(".addu-dg-tool-state").textContent = on ? "On" : "Off";
  }

  function syncControls() {
    const theme = DaiglerTools.getDaiglerTheme();
    setPressed("addu-dg-dark", theme !== "light");
    setPressed("addu-dg-focus", DaiglerTools.isFocusReader());
    byId("addu-dg-theme-select").value = theme;
  }

  function syncRenamerStatus() {
    const s = DaiglerBridge.getCourseStatus();
    byId("addu-dg-renamer").textContent = !s.lastRun
      ? "Not run yet."
      : !s.sisClasses
        ? "No SIS schedule yet. Scan it on SIS first."
        : `${s.matched} matched \u00b7 ${s.renamed} renamed \u00b7 ${s.hidden} hidden`;
  }

  function showView(name) {
    const panel = byId("addu-tf-panel");
    if (panel) panel.dataset.navDir = name === "tools" ? "back" : "forward";
    const tabs = document.querySelector("#addu-tf-panel .addu-dg-tabs");
    if (tabs) tabs.dataset.active = name;
    document.querySelectorAll("#addu-tf-panel .addu-dg-tab").forEach((tab) => {
      tab.setAttribute("aria-selected", String(tab.dataset.view === name));
    });
    byId("addu-dg-view-tools").hidden = name !== "tools";
    byId("addu-dg-view-settings").hidden = name !== "settings";
    if (name === "settings") syncRenamerStatus();
  }

  function wirePanel(panel) {
    panel.querySelectorAll(".addu-dg-tab").forEach((tab) => {
      tab.addEventListener("click", () => showView(tab.dataset.view));
    });

    bind(byId("addu-dg-dark"), "Dark mode", async () => {
      await DaiglerTools.toggleDarkTheme();
      syncControls();
    });
    bind(byId("addu-dg-focus"), "Focus Reader", async () => {
      await DaiglerTools.toggleFocusReader();
      syncControls();
    });
    bind(byId("addu-dg-due"), "Due Soon", openDueBoard);
    bind(byId("addu-dg-beadle"), "Beadle roster", () => DaiglerTools.openBeadleRosterModal());
    bind(byId("addu-dg-unhide"), "Show hidden", async () => {
      await DaiglerBridge.unhideAllCourses();
      setStatus("Courses restored.");
    });
    bind(byId("addu-dg-rescan"), "Course names", async () => {
      await DaiglerBridge.syncAndRenameCourses();
      syncRenamerStatus();
    });

    byId("addu-dg-theme-select").addEventListener("change", (e) =>
      guard("Page theme", async () => {
        await DaiglerTools.setDaiglerTheme(e.target.value);
        syncControls();
      })
    );

    panel.querySelectorAll("[data-ext-theme-opt]").forEach((btn) => {
      bind(btn, "Extension theme", () => ExtensionTheme.setTheme(btn.dataset.extThemeOpt));
    });

    Storage.onChanged(
      (changes) => {
        DaiglerTools.applyStoredChanges(changes);
        syncControls();
      },
      { keys: ["addu_daigler_theme", "addu_daigler_focus_mode"] }
    );

    const togglePrivacy = () =>
      guard("Privacy blur", async () => {
        if (!Privacy) throw new Error("Privacy module missing");
        byId("addu-dg-privacy").checked = await Privacy.toggle();
      });
    byId("addu-tf-privacy-btn").addEventListener("click", togglePrivacy);
    byId("addu-dg-privacy").addEventListener("change", togglePrivacy);
    Storage.onChanged(
      (changes) => {
        byId("addu-dg-privacy").checked = Boolean(changes[KEY_PRIVACY]?.newValue);
      },
      { keys: [KEY_PRIVACY] }
    );
  }

  async function initDaiglerHub() {
    if (byId("addu-tf-panel")) return;

    const panel = document.createElement("aside");
    panel.id = "addu-tf-panel";
    panel.className = "addu-dg-panel addu-kk-panel";
    panel.setAttribute("aria-label", "KnightKit");

    await guard("Extension theme", () => ExtensionTheme.init());
    await guard("Dark mode", () => DaiglerTools.initThemes());

    panel.innerHTML = panelMarkup();
    document.body.appendChild(panel);
    wirePanel(panel);
    syncControls();
    await guard("Launcher", () => window.AdduCompanion.Dock?.attach(panel));

    await guard("Privacy blur", async () => {
      await Privacy.init();
      byId("addu-dg-privacy").checked = Privacy.isEnabled();
      byId("addu-tf-privacy-btn").classList.toggle("is-active", Privacy.isEnabled());
    });
    await guard("Session keep-alive", () => DaiglerBridge.startSessionKeepAlive());
    await guard("File previewer", () => DaiglerTools.installInlinePdfPreviewer());
    await guard("E-mail detection", () => DaiglerBridge.detectAndSaveStudentEduEmail());
    await guard("Course renamer", () => DaiglerBridge.syncAndRenameCourses());
    await guard("Course watcher", () => DaiglerBridge.startDynamicObserver());
    await guard("Submission receipt", () => DaiglerBridge.captureSubmissionReceipt());
    await guard("Deadline sync", () => DaiglerBridge.syncDeadlines());
  }

  initDaiglerHub().catch((err) => console.warn("[AdDU DaiglerHub] startup failed:", err));
})();
