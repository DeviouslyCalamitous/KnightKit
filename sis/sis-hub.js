(() => {
  "use strict";

  const AC = window.AdduCompanion || {};
  const { ExtensionTheme, TeacherFinder, SisEnhancers, Storage, Utils, CatalogLoader } = AC;

  if (!Storage || !Utils || !TeacherFinder || !SisEnhancers || !ExtensionTheme) {
    console.error("[AdDU SIS Hub] Required modules missing — HUD not mounted.", {
      Storage: Boolean(Storage),
      Utils: Boolean(Utils),
      TeacherFinder: Boolean(TeacherFinder),
      SisEnhancers: Boolean(SisEnhancers),
      ExtensionTheme: Boolean(ExtensionTheme),
    });
    return;
  }

  const { clean, escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const Privacy = AC.Privacy || {
    FILTER_LABELS: [],
    init: async () => {},
    getFilters: () => ({}),
    isEnabled: () => false,
    setAllFilters: async () => {},
    setFilter: async () => {},
    refreshTags: () => {},
    toggle: async () => {},
  };

  const DAIGLER_HOME = "https://daigler25.addu.edu.ph/";
  const SENDER_KEY = "addu_gmail_authuser";
  const ADDU_EMAIL_RE = /^[^\s@]+@addu\.edu\.ph$/i;
  const HTTPS_RE = /^https:\/\//i;

  const TOOLS = [
    { id: "viz", icon: "📅", title: "Schedule & Lockscreen", desc: "Weekly timetable, calendar file and wallpaper" },
    { id: "campus", icon: "🏫", title: "Rooms & Hangouts", desc: "Find vacant rooms and shared free time" },
    { id: "qpi", icon: "🎓", title: "QPI & Honors Sim", desc: "Try grades against DL, PL and Latin honors" },
    { id: "daigler", icon: "📚", title: "Open in Daigler", desc: "Jump to your Daigler25 course pages" },
    { id: "deadlines", icon: "⏰", title: "Due Soon Deadlines", desc: "Upcoming work collected from Daigler25" },
  ];
  const VIEW_TITLES = { settings: "Settings", daigler: "Open in Daigler", deadlines: "Due Soon Deadlines" };

  const HUB_CSS = `
    #addu-tf-panel { display: flex; flex-direction: column; max-height: calc(100vh - 36px); }
    #addu-tf-panel [hidden] { display: none !important; }
    #addu-tf-panel .addu-tf-body { overflow-y: auto; min-height: 0; }
    #addu-tf-panel .addu-tf-body > *, #addu-tf-panel .addu-hub-view > * { flex-shrink: 0; }
    #addu-tf-panel .addu-hub-view { display: flex; flex-direction: column; gap: 9px; }
    #addu-tf-panel :is(button, a, input, select):focus-visible { outline: 2px solid var(--ext-highlight); outline-offset: 2px; }
    #addu-tf-panel .addu-hub-bar { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }
    #addu-tf-panel .addu-hub-row {
      display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 7px 9px;
      border: 1px solid var(--ext-border); border-radius: 8px; background: var(--ext-surface);
      color: var(--ext-text); font: inherit; text-align: left; text-decoration: none; cursor: pointer;
    }
    #addu-tf-panel .addu-hub-row:hover { background: var(--ext-surface-hover); border-color: var(--ext-highlight); }
    #addu-tf-panel .addu-hub-badge {
      display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 8px; font-size: 16px;
      background: color-mix(in srgb, var(--ext-highlight) 18%, var(--ext-bg));
    }
    #addu-tf-panel .addu-hub-text { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
    #addu-tf-panel .addu-hub-text small { color: var(--ext-muted); font-size: 10.5px; line-height: 1.35; }
    #addu-tf-panel fieldset { margin: 0; padding: 8px 9px; border: 1px solid var(--ext-border); border-radius: 8px; min-width: 0; }
    #addu-tf-panel legend { padding: 0 4px; font-weight: 700; font-size: 11.5px; }
    #addu-tf-panel .addu-hub-stack { display: flex; flex-direction: column; gap: 6px; }
    #addu-tf-panel .addu-hub-stack .addu-tf-select--xs { width: 100%; }
    #addu-tf-panel .addu-tf-blur-opt { color: var(--ext-text); }
    #addu-tf-panel .addu-hub-note { margin: 0; padding: 6px 13px; font-size: 11px; border-bottom: 1px solid var(--ext-border); }
    #addu-tf-panel .addu-hub-note.is-ok { background: var(--ext-ok-bg); color: var(--ext-ok-text); }
    #addu-tf-panel .addu-hub-note.is-warn { background: var(--ext-warn-bg); color: var(--ext-warn-text); }
    #addu-tf-panel .addu-hub-note.is-err { background: var(--ext-bad-bg); color: var(--ext-bad-text); }
    #addu-tf-panel.is-minimized .addu-hub-note { display: none; }
  `;

  const DENY_PATH_RE =
    /\/(?:user\/(?:login|password|reset|register|logout)|login|logout|password|forgot|reset)(?:[\/?#]|$)/i;
  const RELEVANT_PATH_RE =
    /enroll|regist|curricul|grade|assess|ledger|search_subjects|schedule|qpi|subject|student|account|my_/i;
  const RELEVANT_HEADING_RE = /\b(?:enrollment|registration|curriculum|grades?|assessment|ledger|search\s+subjects?)\b/i;

  function shouldMountHere() {
    if (DENY_PATH_RE.test(location.pathname)) return false;
    if (document.querySelector('input[type="password"]')) return false;
    if (RELEVANT_PATH_RE.test(location.pathname)) return true;

    const heading = document.querySelector("h1, h2, #page-title, .title")?.textContent || "";
    if (RELEVANT_HEADING_RE.test(heading)) return true;

    const m = TeacherFinder.getStudentMeta();
    return Boolean(m.name || m.idNo);
  }

  async function safe(label, fn, fallback) {
    try {
      return await fn();
    } catch (err) {
      console.warn(`[AdDU SIS Hub] ${label} failed:`, err);
      return fallback;
    }
  }

  const nonEmpty = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => clean(v)));

  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const PULSE_SELECTOR =
    ".addu-qpi-stat-tile strong, .addu-qpi-sem-metric strong, .addu-qpi-target-val, .addu-qpi-honor-pill, .addu-qpi-sem-standing";

  function pulseElement(el) {
    el.classList.remove("is-updated");
    void el.offsetWidth;
    el.classList.add("is-updated");
  }

  function watchQpiPulses() {
    if (reducedMotion() || !document.body) return;
    let attached = null;

    const attach = (shell) => {
      if (attached === shell) return;
      attached = shell;
      const armedAt = Date.now() + 500;
      const pending = new Set();
      let frame = 0;

      new MutationObserver((mutations) => {
        if (Date.now() < armedAt) return;
        for (const m of mutations) {
          const node = m.target.nodeType === Node.TEXT_NODE ? m.target.parentElement : m.target;
          const el = node?.closest?.(PULSE_SELECTOR);
          if (el && shell.contains(el)) pending.add(el);
        }
        if (pending.size && !frame) {
          frame = requestAnimationFrame(() => {
            frame = 0;
            pending.forEach(pulseElement);
            pending.clear();
          });
        }
      }).observe(shell, { childList: true, characterData: true, subtree: true });
    };

    new MutationObserver(() => {
      const shell = document.querySelector(".addu-qpi-shell");
      if (shell) attach(shell);
    }).observe(document.body, { childList: true, subtree: true });
  }

  function panelHtml(purgeInfo, theme) {
    const filters = Privacy.getFilters();
    const payUrl = HTTPS_RE.test(purgeInfo?.payUrl || "") ? purgeInfo.payUrl : "#";

    return `
      <div class="addu-tf-header">
        <div class="addu-tf-title-group">
          <span class="addu-tf-crest"></span>
          <span class="addu-tf-title">KnightKit · SIS</span>
        </div>
        <div class="addu-tf-head-actions">
          <button type="button" class="addu-tf-icon-btn" id="addu-hub-settings" title="Settings" aria-label="Settings" aria-pressed="false">⚙️</button>
          <button type="button" class="addu-tf-icon-btn" id="addu-tf-min" title="Minimize" aria-label="Minimize">−</button>
        </div>
      </div>
      <p class="addu-hub-note" id="addu-hub-note" role="status" hidden></p>

      <div class="addu-tf-body">
        <div class="addu-hub-bar" id="addu-hub-bar" hidden>
          <button type="button" class="addu-tf-btn addu-tf-btn--xs" id="addu-hub-back">← Back</button>
          <strong id="addu-hub-view-title"></strong>
        </div>

        <div class="addu-hub-view" data-view="main">
          ${
            purgeInfo?.isUnpaid
              ? `<div class="addu-tf-alert-banner">
                  <span>⚠ ${esc(purgeInfo.label)}</span>
                  <a href="${escAttr(payUrl)}" target="_blank" rel="noopener noreferrer">Pay Now ↗</a>
                </div>`
              : ""
          }
          <div id="addu-tf-ledger-slot"></div>
          <button type="button" class="addu-tf-primary-btn" id="addu-tf-scan-btn">Scan My Enrollment Schedule</button>
          <div class="addu-tf-progress-wrap" id="addu-tf-progress">
            <div class="addu-tf-progress-track"><div class="addu-tf-progress-bar" id="addu-tf-bar"></div></div>
            <div class="addu-tf-status-text">
              <span id="addu-tf-status-label">Ready</span>
              <span id="addu-tf-status-count">0/0</span>
            </div>
          </div>
          <div class="addu-tf-summary" id="addu-tf-summary">
            <div class="addu-tf-summary-top">
              <span class="addu-tf-compiled-badge">
                <svg class="addu-tf-check-svg" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"></polyline></svg>
                <span id="addu-tf-summary-label">Schedule Compiled</span>
              </span>
              <button type="button" class="addu-tf-copy-btn" id="addu-tf-copy">Copy List</button>
            </div>
            <div class="addu-tf-stats" id="addu-tf-stats"></div>
          </div>
          ${TOOLS.map(
            (t, i) => `
            <button type="button" class="addu-hub-row" data-tool="${t.id}" style="--i:${i}">
              <span class="addu-hub-badge" aria-hidden="true">${t.icon}</span>
              <span class="addu-hub-text"><strong>${esc(t.title)}</strong><small>${esc(t.desc)}</small></span>
            </button>`
          ).join("")}
        </div>

        <div class="addu-hub-view" data-view="daigler" hidden></div>
        <div class="addu-hub-view" data-view="deadlines" hidden></div>

        <div class="addu-hub-view" data-view="settings" hidden>
          <fieldset>
            <legend>Color theme</legend>
            <div class="addu-tf-theme-grid">
              ${ExtensionTheme.THEMES.map(
                (t) => `
                <button type="button" class="addu-tf-theme-opt ${t.id === theme ? "is-selected" : ""}"
                  data-ext-theme-opt="${escAttr(t.id)}" aria-pressed="${t.id === theme}" title="${escAttr(t.name)}">
                  <span class="addu-tf-theme-dot" style="background:${escAttr(t.swatch)};"></span>
                  <span>${esc(t.name)}</span>
                </button>`
              ).join("")}
            </div>
          </fieldset>

          <fieldset class="addu-hub-stack">
            <legend>Gmail sender account</legend>
            <select id="addu-mail-sender" class="addu-tf-select addu-tf-select--xs" aria-label="Gmail sender account">
              <option value="">Auto-detect my AdDU address</option>
              <option value="0">Google account 0</option>
              <option value="1">Google account 1</option>
              <option value="2">Google account 2</option>
              <option value="custom">Custom @addu.edu.ph address</option>
            </select>
            <input id="addu-mail-custom" type="email" class="addu-tf-input-xs" placeholder="yourname@addu.edu.ph"
              aria-label="Custom AdDU e-mail address" hidden />
          </fieldset>

          <fieldset class="addu-hub-stack">
            <legend>Privacy blur</legend>
            <label class="addu-tf-blur-opt">
              <input type="checkbox" id="addu-hub-blur-master" ${Privacy.isEnabled() ? "checked" : ""} />
              <strong>Blur sensitive fields (Alt+B)</strong>
            </label>
            <button type="button" class="addu-tf-btn addu-tf-btn--xs" id="addu-hub-blur-all">Toggle All</button>
            ${Privacy.FILTER_LABELS.map(
              (item) => `
              <label class="addu-tf-blur-opt">
                <input type="checkbox" data-blur-filter="${escAttr(item.key)}" ${filters[item.key] ? "checked" : ""} />
                <span>${esc(item.label)}</span>
              </label>`
            ).join("")}
          </fieldset>

          <fieldset class="addu-hub-stack">
            <legend>Academic archive</legend>
            <button type="button" class="addu-tf-btn addu-tf-btn--primary" data-export="json">Export Enriched JSON</button>
            <button type="button" class="addu-tf-btn" data-export="csv">Export CSV</button>
          </fieldset>
        </div>
      </div>`;
  }

  function wirePanel(panel, meta) {
    const $ = (sel) => panel.querySelector(sel);
    const $$ = (sel) => [...panel.querySelectorAll(sel)];

    const scanBtn = $("#addu-tf-scan-btn");
    const progressWrap = $("#addu-tf-progress");
    const progressBar = $("#addu-tf-bar");
    const statusLabel = $("#addu-tf-status-label");
    const statusCount = $("#addu-tf-status-count");
    const summaryBox = $("#addu-tf-summary");
    const copyBtn = $("#addu-tf-copy");
    const settingsBtn = $("#addu-hub-settings");
    let latestCompiled = [];
    let currentView = "main";
    let returnFocus = null;

    let noteTimer = null;
    const note = (message, kind = "ok") => {
      const el = $("#addu-hub-note");
      clearTimeout(noteTimer);
      el.textContent = message;
      el.className = `addu-hub-note is-${kind}`;
      el.hidden = !message;
      if (kind === "ok") noteTimer = setTimeout(() => (el.hidden = true), 4000);
    };

    const fail = (label, err) => {
      console.error(`[AdDU SIS Hub] ${label} failed:`, err);
      note(`${label} failed: ${err?.message || err}`, "err");
    };

    const on = (el, type, label, handler) => {
      el?.addEventListener(type, async (ev) => {
        if (type === "click") {
          if (el.dataset.busy === "1") return;
          el.dataset.busy = "1";
        }
        try {
          await handler(ev);
        } catch (err) {
          fail(label, err);
        } finally {
          delete el.dataset.busy;
        }
      });
    };

    function showView(name) {
      panel.dataset.navDir = name === "main" ? "back" : "forward";
      currentView = name;
      $$("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== name));
      $("#addu-hub-bar").hidden = name === "main";
      $("#addu-hub-view-title").textContent = VIEW_TITLES[name] || "";
      settingsBtn.classList.toggle("is-active", name === "settings");
      settingsBtn.setAttribute("aria-pressed", String(name === "settings"));
      $(".addu-tf-body").scrollTop = 0;
      note("");
      if (name === "main") returnFocus?.focus();
      else $("#addu-hub-back").focus();
    }

    const openView = (name, trigger) => {
      returnFocus = trigger;
      showView(name);
    };

    on($("#addu-hub-back"), "click", "Back", () => showView("main"));
    on(settingsBtn, "click", "Settings", async (ev) => {
      if (currentView === "settings") return showView("main");
      if (panel.classList.contains("is-minimized")) $("#addu-tf-min").click();
      openView("settings", ev.currentTarget);
      await loadSender();
    });
    panel.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && currentView !== "main") showView("main");
    });

    let collapseTimer = null;
    $("#addu-tf-min").onclick = () => {
      const minBtn = $("#addu-tf-min");
      clearTimeout(collapseTimer);
      const willMinimize = !panel.classList.contains("is-minimized");

      if (willMinimize && !reducedMotion()) {
        panel.classList.add("is-collapsing");
        minBtn.textContent = "+";
        collapseTimer = setTimeout(() => {
          panel.classList.remove("is-collapsing");
          panel.classList.add("is-minimized");
        }, 170);
        return;
      }

      panel.classList.remove("is-collapsing");
      panel.classList.toggle("is-minimized", willMinimize);
      minBtn.textContent = willMinimize ? "+" : "−";
    };

    $$("[data-ext-theme-opt]").forEach((btn) => {
      on(btn, "click", "Theme change", () => ExtensionTheme.setTheme(btn.dataset.extThemeOpt));
    });
    ExtensionTheme.onChange?.((detail) => {
      $$("[data-ext-theme-opt]").forEach((btn) => {
        const selected = ExtensionTheme.normalize(btn.dataset.extThemeOpt) === detail?.theme;
        btn.classList.toggle("is-selected", selected);
        btn.setAttribute("aria-pressed", String(selected));
      });
    });

    const senderSelect = $("#addu-mail-sender");
    const customInput = $("#addu-mail-custom");

    async function loadSender() {
      const value = clean(await SisEnhancers.readGmailSender());
      if (/^\d$/.test(value) && ![...senderSelect.options].some((o) => o.value === value)) {
        senderSelect.add(new Option(`Google account ${value}`, value));
      }
      const custom = value !== "" && !/^\d$/.test(value);
      senderSelect.value = custom ? "custom" : value;
      customInput.value = custom ? value : "";
      customInput.hidden = !custom;
    }

    async function saveSender(value) {
      if (!(await Storage.set(SENDER_KEY, value))) throw new Error("Storage unavailable — reload the page.");
      if (latestCompiled.length) await SisEnhancers.injectDaiglerAndEmailLinks(latestCompiled, meta);
      note("Gmail sender saved.");
    }

    on(senderSelect, "change", "Gmail sender", async () => {
      const custom = senderSelect.value === "custom";
      customInput.hidden = !custom;
      if (!custom) return saveSender(senderSelect.value);
      customInput.focus();
    });
    on(customInput, "change", "Gmail sender", async () => {
      const value = clean(customInput.value);
      if (!ADDU_EMAIL_RE.test(value)) {
        note("Enter an address ending in @addu.edu.ph. Nothing was saved.", "warn");
        return;
      }
      await saveSender(value);
    });

    const master = $("#addu-hub-blur-master");
    const toggleAll = $("#addu-hub-blur-all");
    const allFiltersOn = (current) => Privacy.FILTER_LABELS.every((item) => current[item.key]);

    const syncPrivacy = () => {
      const current = Privacy.getFilters();
      master.checked = Privacy.isEnabled();
      $$("[data-blur-filter]").forEach((cb) => (cb.checked = Boolean(current[cb.dataset.blurFilter])));
      toggleAll.textContent = allFiltersOn(current) ? "Untoggle All" : "Toggle All";
    };
    syncPrivacy();
    Storage.onChanged(syncPrivacy, { keys: ["addu_privacy_blur", "addu_privacy_filters"] });

    on(master, "change", "Privacy blur", async () => {
      if (master.checked !== Privacy.isEnabled()) await Privacy.toggle();
      syncPrivacy();
    });
    on(toggleAll, "click", "Toggle all blur filters", async () => {
      await Privacy.setAllFilters(!allFiltersOn(Privacy.getFilters()));
      syncPrivacy();
    });
    $$("[data-blur-filter]").forEach((cb) => {
      on(cb, "change", "Blur filter", async () => {
        await Privacy.setFilter(cb.dataset.blurFilter, cb.checked);
        syncPrivacy();
      });
    });

    $$("[data-export]").forEach((btn) => {
      const format = btn.dataset.export;
      on(btn, "click", `${format.toUpperCase()} export`, async () => {
        await SisEnhancers.exportAcademicArchive(format);
        note(`${format.toUpperCase()} exported to your downloads.`);
      });
    });

    const showSummary = async (counts, compiledRows, fromCache, info = {}) => {
      latestCompiled = compiledRows;
      scanBtn.disabled = false;
      scanBtn.textContent = "Re-Scan Schedule";
      progressWrap.classList.remove("is-active");
      $("#addu-tf-summary-label").textContent = fromCache ? "Saved Schedule Loaded" : "Schedule Compiled";

      $("#addu-tf-stats").innerHTML = `
        <span class="addu-tf-stat-chip addu-tf-stat-chip--ok">${Number(counts.confirmed) || 0} Confirmed</span>
        ${counts.estimated ? `<span class="addu-tf-stat-chip addu-tf-stat-chip--est">${Number(counts.estimated)} Estimated</span>` : ""}
        ${counts.tba ? `<span class="addu-tf-stat-chip addu-tf-stat-chip--tba">${Number(counts.tba)} TBA</span>` : ""}
        ${
          info?.liveErrors
            ? `<span class="addu-tf-stat-chip addu-tf-stat-chip--tba" title="Live SIS lookups failed; results rely on the bundled catalog. Re-scan to retry.">Live SIS unreachable</span>`
            : ""
        }`;

      const svg = summaryBox.querySelector(".addu-tf-check-svg");
      if (svg) svg.parentNode.replaceChild(svg.cloneNode(true), svg);
      summaryBox.classList.add("is-visible");

      await safe("Daigler / e-mail links", () => SisEnhancers.injectDaiglerAndEmailLinks(compiledRows, meta));
      await safe("Privacy.refreshTags", () => Privacy.refreshTags());
    };

    on(scanBtn, "click", "Scan", async () => {
      if (TeacherFinder.isScanning?.()) return;
      note("");
      try {
        await TeacherFinder.scan({
          onEmpty() {
            note("Open My Enrollment to scan.", "warn");
          },
          onStart(total) {
            scanBtn.disabled = true;
            scanBtn.textContent = "Scanning SIS...";
            summaryBox.classList.remove("is-visible");
            progressWrap.classList.add("is-active");
            progressBar.style.width = "5%";
            statusLabel.textContent = "Initializing...";
            statusCount.textContent = `0/${total}`;
          },
          onProgress(done, total, msg) {
            progressBar.style.width = `${Math.max(6, Math.round((done / total) * 100))}%`;
            statusLabel.textContent = msg;
            statusCount.textContent = `${done}/${total}`;
          },
          onDone: showSummary,
        });
      } catch (err) {
        scanBtn.disabled = false;
        scanBtn.textContent = "Scan My Enrollment Schedule";
        progressWrap.classList.remove("is-active");
        throw err;
      }
    });

    on(copyBtn, "click", "Copy list", async () => {
      if (!latestCompiled.length) return;
      const text = latestCompiled
        .map((r) => `${r.subject} (${r.schedule}) — ${r.status === "estimated" ? "[Est.] " : ""}${r.teacher}`)
        .join("\n");
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied!";
      setTimeout(() => (copyBtn.textContent = "Copy List"), 1600);
    });

    async function getScheduleForTools() {
      const saved = Utils.normalizeSavedSchedule(await Storage.get("addu_active_schedule", null));
      const { classes, meta: toolMeta } = Utils.normalizeSavedSchedule({
        savedAt: saved?.savedAt,
        meta: { ...saved?.meta, ...nonEmpty(meta) },
        classes: latestCompiled.length ? latestCompiled : saved?.classes || [],
      });
      return { classes, meta: toolMeta };
    }

    const linkRow = (url, icon, title, desc) => {
      const inner = `<span class="addu-hub-badge" aria-hidden="true">${icon}</span>
        <span class="addu-hub-text"><strong>${esc(title)}</strong><small>${esc(desc)}</small></span>`;
      return HTTPS_RE.test(url || "")
        ? `<a class="addu-hub-row" href="${escAttr(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
        : `<div class="addu-hub-row" style="cursor:default">${inner}</div>`;
    };

    const openers = {
      async viz() {
        const { classes, meta: toolMeta } = await getScheduleForTools();
        if (!classes.length) return note("Scan your schedule first.", "warn");
        if (!AC.Visualizer?.openModal) throw new Error("Schedule module did not load. Reload the page.");
        await AC.Visualizer.openModal(classes, toolMeta);
      },
      async campus() {
        if (!AC.CampusTools?.openModal) throw new Error("Campus Tools did not load. Reload the page.");
        const { classes, meta: toolMeta } = await getScheduleForTools();
        await AC.CampusTools.openModal(classes, toolMeta);
      },
      async qpi() {
        if (!AC.QpiSimulator?.openModal) throw new Error("QPI module did not load. Reload the page.");
        await AC.QpiSimulator.openModal();
      },
      async daigler(trigger) {
        const courses = await SisEnhancers.listDaiglerCourseLinks();
        $('[data-view="daigler"]').innerHTML =
          linkRow(DAIGLER_HOME, "🏠", "Daigler25 home", "Open the dashboard") +
          (courses.length
            ? courses.map((c) => linkRow(c.url, "📘", c.title || "Course", "Open course page")).join("")
            : `<p class="addu-tf-muted">No courses saved yet. Open your Daigler25 dashboard once, then come back.</p>`);
        openView("daigler", trigger);
      },
      async deadlines(trigger) {
        const now = Date.now();
        const due = Utils.normalizeDeadlines(await Storage.get("addu_deadlines", [])).filter(
          (d) => !d.completed && (d.dueMs === null || d.dueMs >= now)
        );
        $('[data-view="deadlines"]').innerHTML = due.length
          ? due
              .map((d) => linkRow(d.url, "⏰", d.title, [d.course, d.dueLabel || "No due date"].filter(Boolean).join(", ")))
              .join("")
          : `<p class="addu-tf-muted">Nothing due that we know of. Open your Daigler25 dashboard to refresh this list.</p>`;
        openView("deadlines", trigger);
      },
    };

    $$("[data-tool]").forEach((btn) => {
      const tool = TOOLS.find((t) => t.id === btn.dataset.tool);
      on(btn, "click", tool.title, async () => {
        note("");
        await openers[tool.id](btn);
      });
    });

    return { showSummary };
  }

  let mounting = false;

  async function initSisHub() {
    if (mounting || document.getElementById("addu-tf-panel")) return;
    if (!shouldMountHere()) return;
    mounting = true;

    let panel = null;
    try {
      await safe("Privacy.init", () => Privacy.init());
      const theme = await safe("ExtensionTheme.init", () => ExtensionTheme.init(), ExtensionTheme.getTheme?.() || "light");
      CatalogLoader?.load?.().catch(() => {});

      const meta = (await safe("getStudentMeta", () => TeacherFinder.getStudentMeta(), {})) || {};
      const purgeInfo = await safe("purge status", () => SisEnhancers.getPurgeAndPaymentStatus(meta), null);

      if (!document.getElementById("addu-tf-hub-style")) {
        const style = document.createElement("style");
        style.id = "addu-tf-hub-style";
        style.textContent = HUB_CSS;
        document.head.appendChild(style);
      }

      panel = document.createElement("aside");
      panel.id = "addu-tf-panel";
      panel.className = "addu-kk-panel";
      panel.setAttribute("aria-label", "KnightKit · SIS");
      panel.innerHTML = panelHtml(purgeInfo, theme);
      document.body.appendChild(panel);
      const { showSummary } = wirePanel(panel, meta);
      watchQpiPulses();

      const renderLedger = (info) => {
        panel.querySelector("#addu-tf-ledger-slot").innerHTML = info?.balance
          ? `<div class="addu-tf-ledger-chip">
               <span>Exam Permit / Ledger Balance:</span>
               <strong class="addu-tf-sensitive">${esc(info.balance)}</strong>
             </div>`
          : "";
        safe("Privacy.refreshTags", () => Privacy.refreshTags());
      };
      SisEnhancers.scanLedgerSummary({ onUpdate: renderLedger })
        .then(renderLedger)
        .catch((err) => console.warn("[AdDU SIS Hub] ledger scan failed:", err));

      await safe("restoreSaved", () => TeacherFinder.restoreSaved(showSummary));
      await safe("Privacy.refreshTags", () => Privacy.refreshTags());
    } catch (err) {
      console.error("[AdDU SIS Hub] Mount failed:", err);
      const noteEl = panel?.querySelector("#addu-hub-note");
      if (noteEl) {
        noteEl.textContent = `KnightKit did not load fully: ${err?.message || err}. Reload the page.`;
        noteEl.className = "addu-hub-note is-err";
        noteEl.hidden = false;
      }
    } finally {
      mounting = false;
    }
  }

  initSisHub().catch((err) => console.error("[AdDU SIS Hub] Mount failed:", err));
})();
