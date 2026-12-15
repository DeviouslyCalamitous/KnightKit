(() => {
  "use strict";

  const { Utils, Storage, ExtensionTheme } = window.AdduCompanion;
  const { clean, escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const EXT_UI = "#addu-tf-panel, .addu-tf-modal-backdrop";

  const SWEEP_SELECTOR =
    "div, section, ul, li, nav, header, footer, aside, article, form, table, thead, tbody, tr, th, td, span.userinitials, button.btn, a.nav-link";
  const KEEP_SELECTOR = `${EXT_UI}, .addu-qr-safe, .alert, .badge, .btn-warning, .btn-danger, .btn-success, .btn-info, .btn-primary`;
  const QR_SELECTOR =
    '#qrcode, .qrcode, [id*="qrcode" i], [class*="qrcode" i], [class*="qr-code" i], img[src*="qrcode" i], img[alt*="qr code" i]';
  const SWEEP_BATCH = 600;
  const SWEEP_FRAME_BUDGET_MS = 4;
  const SWEEP_DEBOUNCE_MS = 120;

  let darkObserver = null;
  let currentDaiglerTheme = "light";
  let lastDarkTheme = "midnight";
  const pendingRoots = new Set();
  const pendingSingles = new Set();
  let sweepQueue = [];
  let sweepIndex = 0;
  let sweepTimer = null;
  let sweepFrame = null;

  const isDarkActive = () => currentDaiglerTheme !== "light";

  const isLayoutRoot = (el) =>
    el === document.body || /^(region-main|region-main-box|page|page-content|page-wrapper)$/.test(el.id);

  function markQr(el) {
    if (isLayoutRoot(el)) return;
    if (!el.classList.contains("addu-qr-safe")) el.classList.add("addu-qr-safe");
    if (/^(IMG|CANVAS|SVG)$/i.test(el.tagName) && !el.classList.contains("addu-qr-code")) {
      el.classList.add("addu-qr-code");
    }
    const wrap = el.parentElement;
    if (wrap && !isLayoutRoot(wrap) && wrap.childElementCount <= 3 && !wrap.classList.contains("addu-qr-safe")) {
      wrap.classList.add("addu-qr-safe");
    }
  }

  function protectQrCodes(root) {
    if (root.matches?.(QR_SELECTOR)) markQr(root);
    root.querySelectorAll?.(QR_SELECTOR).forEach(markQr);

    if (!location.pathname.includes("/mod/attendance/")) return;
    const candidates = [...(root.querySelectorAll?.("canvas, svg, img") || [])];
    if (/^(CANVAS|SVG|IMG)$/i.test(root.tagName)) candidates.push(root);
    for (const el of candidates) {
      if (el.closest(EXT_UI)) continue;
      const { width, height } = el.getBoundingClientRect();
      if (width >= 100 && Math.abs(width - height) < width * 0.08) markQr(el);
    }
  }

  function classify(el) {
    if (!el.isConnected || !el.matches(SWEEP_SELECTOR) || el.closest(KEEP_SELECTOR)) return;
    const styles = getComputedStyle(el);

    const bg = styles.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    if (bg) {
      const alpha = bg[4] !== undefined ? Number(bg[4]) : 1;
      if (alpha > 0.15 && Number(bg[1]) > 175 && Number(bg[2]) > 175 && Number(bg[3]) > 175) {
        el.dataset.adduDarkFixed = "1";
      }
    }

    const fg = styles.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (fg && Number(fg[1]) < 95 && Number(fg[2]) < 95 && Number(fg[3]) < 95) {
      el.dataset.adduDarkTextFixed = "1";
    }
  }

  function processQueue() {
    sweepFrame = null;
    if (!isDarkActive()) {
      sweepQueue = [];
      sweepIndex = 0;
      return;
    }

    const startedAt = performance.now();
    let processed = 0;
    while (sweepIndex < sweepQueue.length && processed < SWEEP_BATCH) {
      classify(sweepQueue[sweepIndex++]);
      processed++;
      if (performance.now() - startedAt >= SWEEP_FRAME_BUDGET_MS) break;
    }

    if (sweepIndex >= sweepQueue.length) {
      sweepQueue = [];
      sweepIndex = 0;
    } else {
      sweepFrame = requestAnimationFrame(processQueue);
    }
  }

  function flushPending() {
    sweepTimer = null;
    if (!isDarkActive()) return;

    for (const root of pendingRoots) {
      if (!root.isConnected || root.closest(EXT_UI)) continue;
      protectQrCodes(root);
      sweepQueue.push(root);
      for (const el of root.querySelectorAll(SWEEP_SELECTOR)) sweepQueue.push(el);
    }
    for (const el of pendingSingles) sweepQueue.push(el);
    pendingRoots.clear();
    pendingSingles.clear();

    if (!sweepFrame && sweepQueue.length) sweepFrame = requestAnimationFrame(processQueue);
  }

  function scheduleFlush() {
    if (!sweepTimer) sweepTimer = setTimeout(flushPending, SWEEP_DEBOUNCE_MS);
  }

  function sanitizeBrightSurfaces(root = document.getElementById("page") || document.body) {
    pendingRoots.add(root);
    scheduleFlush();
  }

  function onMutations(mutations) {
    for (const m of mutations) {
      const target = m.target;
      if (target.nodeType !== Node.ELEMENT_NODE || target.closest(EXT_UI)) continue;
      if (m.type === "attributes") {
        if (target !== document.body) pendingSingles.add(target);
        continue;
      }
      for (const node of m.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && !node.matches(EXT_UI)) pendingRoots.add(node);
      }
    }
    if (pendingRoots.size || pendingSingles.size) scheduleFlush();
  }

  function stopSweeper() {
    darkObserver?.disconnect();
    darkObserver = null;
    clearTimeout(sweepTimer);
    sweepTimer = null;
    if (sweepFrame) cancelAnimationFrame(sweepFrame);
    sweepFrame = null;
    sweepQueue = [];
    sweepIndex = 0;
    pendingRoots.clear();
    pendingSingles.clear();
  }

  function applyDaiglerThemeState(themeId) {
    const valid = ExtensionTheme.THEMES.some((t) => t.id === themeId) ? themeId : "light";
    currentDaiglerTheme = valid;
    const body = document.body;

    if (valid === "light") {
      body.classList.remove("addu-daigler-dark", "addu-daigler-themed");
      delete body.dataset.adduDgTheme;
      stopSweeper();
      document.querySelectorAll("[data-addu-dark-fixed], [data-addu-dark-text-fixed]").forEach((el) => {
        delete el.dataset.adduDarkFixed;
        delete el.dataset.adduDarkTextFixed;
      });
      return;
    }

    lastDarkTheme = valid;
    body.classList.add("addu-daigler-dark", "addu-daigler-themed");
    body.dataset.adduDgTheme = valid;
    protectQrCodes(body);

    if (!darkObserver) {
      darkObserver = new MutationObserver(onMutations);
      darkObserver.observe(body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style"],
      });
      sanitizeBrightSurfaces();
      setTimeout(() => isDarkActive() && sanitizeBrightSurfaces(), 600);
    }
  }

  async function initThemes() {
    let savedTheme = await Storage.get("addu_daigler_theme", null);
    if (!savedTheme) {
      const legacyDark = Boolean(await Storage.get("addu_daigler_dark_mode", false));
      savedTheme = legacyDark ? "midnight" : "light";
    }
    const storedDark = await Storage.get("addu_daigler_last_dark", null);
    if (storedDark && storedDark !== "light" && ExtensionTheme.THEMES.some((t) => t.id === storedDark)) {
      lastDarkTheme = storedDark;
    }
    const isFocus = Boolean(await Storage.get("addu_daigler_focus_mode", false));
    applyDaiglerThemeState(savedTheme);
    document.body.classList.toggle("addu-daigler-focus", isFocus);
    return currentDaiglerTheme;
  }

  async function setDaiglerTheme(themeId) {
    applyDaiglerThemeState(themeId);
    await Storage.set("addu_daigler_theme", currentDaiglerTheme);
    if (isDarkActive()) await Storage.set("addu_daigler_last_dark", currentDaiglerTheme);
    return currentDaiglerTheme;
  }

  const toggleDarkTheme = () => setDaiglerTheme(isDarkActive() ? "light" : lastDarkTheme);

  // Mirrors theme and focus changes made in another Daigler tab.
  function applyStoredChanges(changes) {
    if (changes.addu_daigler_theme) applyDaiglerThemeState(changes.addu_daigler_theme.newValue);
    if (changes.addu_daigler_focus_mode) {
      const on = Boolean(changes.addu_daigler_focus_mode.newValue);
      document.body.classList.toggle("addu-daigler-focus", on);
    }
  }

  async function toggleFocusReader() {
    const next = !document.body.classList.contains("addu-daigler-focus");
    document.body.classList.toggle("addu-daigler-focus", next);
    window.dispatchEvent(new Event("resize"));
    await Storage.set("addu_daigler_focus_mode", next);
    return next;
  }

  function createModal({ id, title, subtitle = "", actions = "", body = "", wide = false, onClosed }) {
    document.getElementById(id)?.adduClose?.();

    const overlay = document.createElement("div");
    overlay.id = id;
    overlay.className = "addu-tf-modal-backdrop";
    overlay.innerHTML = `
      <div class="addu-tf-modal addu-dg-modal${wide ? " addu-dg-modal--wide" : ""}"
           role="dialog" aria-modal="true" aria-labelledby="${id}-title">
        <div class="addu-tf-modal-header">
          <div class="addu-qpi-header-copy">
            <h3 id="${id}-title">${esc(title)}</h3>
            <p data-dg-subtitle>${esc(subtitle)}</p>
          </div>
          <div class="addu-qpi-toolbar-right">
            ${actions}
            <button type="button" class="addu-tf-close-btn" data-dg-close aria-label="Close">✕</button>
          </div>
        </div>
        ${body}
      </div>`;
    document.body.appendChild(overlay);

    const close = () => {
      if (!overlay.isConnected) return;
      release();
      overlay.remove();
      onClosed?.();
    };
    overlay.adduClose = close;
    overlay.querySelector("[data-dg-close]").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    const release = Utils.modalA11y(overlay, {
      dialog: overlay.querySelector(".addu-tf-modal"),
      onClose: close,
      initialFocus: "[data-dg-close]",
    });

    return { overlay, close };
  }

  const MAX_PREVIEW_BYTES = 40 * 1024 * 1024;
  const PREVIEW_TIMEOUT_MS = 30000;
  const NON_PREVIEW_HINT = /\b(docx?|pptx?|xlsx?|zip|rar|7z|mp4|mp3)\b/i;
  const NON_PREVIEW_ICON = /\/f\/(?:document|spreadsheet|powerpoint|archive|video|audio|mpeg|quicktime)/i;
  let previewerInstalled = false;

  function previewTarget(link) {
    if (link.hasAttribute("download") || link.closest(EXT_UI)) return null;
    let url;
    try {
      url = new URL(link.href, location.origin);
    } catch {
      return null;
    }
    if (url.origin !== location.origin) return null;

    const isResource = url.pathname.endsWith("/mod/resource/view.php") && url.searchParams.has("id");
    const isPdf = /\.pdf$/i.test(url.pathname);
    if (!isResource && !isPdf) return null;

    if (!isPdf) {
      const item = link.closest(".activity-item, li.activity");
      const badge = clean(item?.querySelector(".activitybadge, .resourcelinkdetails")?.textContent);
      const icon = item?.querySelector("img.activityicon, .activityiconcontainer img")?.getAttribute("src") || "";
      if (NON_PREVIEW_HINT.test(badge) || NON_PREVIEW_ICON.test(icon)) return null;
    }
    return url.href;
  }

  async function resolveFile(url, signal, depth = 0) {
    const res = await fetch(url, { method: "GET", credentials: "include", signal });
    if (!res.ok) throw new Error(`Daigler answered HTTP ${res.status}.`);
    if (/\/login\//.test(res.url)) throw new Error("Session expired. Sign in again.");

    const type = (res.headers.get("content-type") || "").toLowerCase();
    const fileUrl = res.url;

    if (type.includes("text/html")) {
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const el = doc.querySelector(
        '#region-main object#resourceobject, #region-main iframe#resourceobject, #region-main .resourceworkaround a[href], #region-main a[href*="/pluginfile.php/"]'
      );
      const next = el?.getAttribute("data") || el?.getAttribute("src") || el?.getAttribute("href");
      if (!next || depth > 1) return { kind: "other", fileUrl: url };
      const nextUrl = new URL(next, fileUrl);
      if (nextUrl.origin !== location.origin) return { kind: "other", fileUrl: url };
      return resolveFile(nextUrl.href, signal, depth + 1);
    }

    if (Number(res.headers.get("content-length")) > MAX_PREVIEW_BYTES) return { kind: "large", fileUrl };

    const looksPdf = type.includes("pdf") || /\.pdf(?:[?#]|$)/i.test(fileUrl);
    const looksImage = /^image\/(png|jpe?g|gif|webp)/.test(type);
    if (!looksPdf && !looksImage) return { kind: "other", fileUrl };

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_PREVIEW_BYTES) return { kind: "large", fileUrl };
    if (looksPdf) {
      const magic = String.fromCharCode(...new Uint8Array(buffer.slice(0, 5)));
      if (magic !== "%PDF-") return { kind: "other", fileUrl };
      return { kind: "pdf", fileUrl, blob: new Blob([buffer], { type: "application/pdf" }) };
    }
    return { kind: "image", fileUrl, blob: new Blob([buffer], { type: type.split(";")[0] }) };
  }

  async function openFilePreview(url, title) {
    const ctrl = new AbortController();
    let objectUrl = "";
    let timedOut = false;

    const { overlay } = createModal({
      id: "addu-dg-preview",
      title,
      subtitle: "Inline preview",
      wide: true,
      actions: `<a class="addu-tf-btn addu-tf-btn--primary" data-dg-open href="${escAttr(url)}"
                   target="_blank" rel="noopener noreferrer">Open / Download</a>`,
      body: `<div class="addu-dg-preview-stage" data-dg-stage>
               <p class="addu-tf-muted" role="status">Loading preview…</p>
             </div>`,
      onClosed: () => {
        ctrl.abort();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      },
    });

    const stage = overlay.querySelector("[data-dg-stage]");
    const say = (text) => {
      stage.innerHTML = `<p class="addu-tf-muted" role="status">${esc(text)}</p>`;
    };
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, PREVIEW_TIMEOUT_MS);

    try {
      const file = await resolveFile(url, ctrl.signal);
      if (!overlay.isConnected) return;
      overlay.querySelector("[data-dg-open]").href = file.fileUrl;

      if (file.kind === "pdf" || file.kind === "image") {
        objectUrl = URL.createObjectURL(file.blob);
        const view = document.createElement(file.kind === "pdf" ? "iframe" : "img");
        view.className = "addu-dg-preview-view";
        view.src = objectUrl;
        if (file.kind === "pdf") {
          view.title = title;
          view.tabIndex = 0;
        } else {
          view.alt = title;
        }
        stage.replaceChildren(view);
      } else if (file.kind === "large") {
        say("Too large to preview. Use Open / Download.");
      } else {
        say("This file type can't be previewed. Use Open / Download.");
      }
      ctrl.abort();
    } catch (err) {
      if (!overlay.isConnected) return;
      say(
        timedOut
          ? "Preview timed out. Use Open / Download."
          : `Preview unavailable. ${err?.message || ""} Use Open / Download.`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  function installInlinePdfPreviewer() {
    if (previewerInstalled) return;
    previewerInstalled = true;

    document.addEventListener(
      "click",
      (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
        const url = link && previewTarget(link);
        if (!url) return;
        e.preventDefault();
        e.stopPropagation();

        const label = (link.querySelector(".instancename") || link).cloneNode(true);
        label.querySelectorAll(".accesshide, .sr-only, .visually-hidden").forEach((el) => el.remove());
        openFilePreview(url, clean(label.textContent) || "Course file");
      },
      true
    );
  }

  const PAGE_SIZE = 40;
  const STATUSES = ["Present", "Late", "Absent"];
  const NAME_SUFFIXES = new Set(["JR.", "JR", "SR.", "SR", "II", "III", "IV"]);
  const attendanceMemory = new Map();

  function getLastNameSortKey(fullName) {
    const cleaned = clean(fullName);
    if (cleaned.includes(",")) return cleaned.split(",")[0].trim().toLowerCase();
    const tokens = cleaned.split(/\s+/);
    while (tokens.length > 1 && NAME_SUFFIXES.has(tokens.at(-1).toUpperCase())) tokens.pop();
    return (tokens.at(-1) || cleaned).toLowerCase();
  }

  const initialOf = (text) => {
    const ch = String(text || "").normalize("NFD").charAt(0).toUpperCase();
    return /[A-Z]/.test(ch) ? ch : "#";
  };

  function currentCourseId() {
    const fromBody = document.body.className.match(/(?:^|\s)course-(\d+)(?:\s|$)/);
    if (fromBody && fromBody[1] !== "1") return fromBody[1];
    if (/\/(course\/view|user\/index)\.php$/.test(location.pathname)) {
      const id = new URLSearchParams(location.search).get("id");
      if (/^\d+$/.test(id || "")) return id;
    }
    return "";
  }

  function parseParticipants(doc) {
    const table = doc.querySelector("table#participants") || doc.querySelector("table.generaltable");
    if (!table) return [];

    const headers = [...table.querySelectorAll("thead th")].map((th) => clean(th.textContent).toLowerCase());
    const col = (re) => headers.findIndex((h) => re.test(h));
    const roleCol = col(/^roles?\b/);
    const idCol = col(/id number/);
    const emailCol = col(/e-?mail/);

    const students = [];
    const seen = new Set();

    for (const row of table.querySelectorAll("tbody tr")) {
      const link = row.querySelector('a[href*="/user/view.php"], a[href*="/user/profile.php"]');
      if (!link) continue;

      const clone = link.cloneNode(true);
      clone.querySelectorAll(".userinitials, img, .sr-only, .accesshide").forEach((el) => el.remove());
      const name = clean(clone.textContent);
      if (!name) continue;

      const cell = (i) => (i >= 0 ? clean(row.cells[i]?.textContent) : "");
      const role = (roleCol >= 0 ? cell(roleCol) : clean(row.textContent)).toLowerCase();
      if (/\b(teacher|instructor|manager)\b/.test(role)) continue;

      const idNo = cell(idCol);
      const email = cell(emailCol);
      let userId = "";
      try {
        userId = new URL(link.getAttribute("href"), location.origin).searchParams.get("id") || "";
      } catch {}
      const key = userId || `${name}|${email}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      students.push({ key, name, idNo, email, lastNameKey: getLastNameSortKey(name), status: "Present" });
    }
    return students;
  }

  async function fetchCourseParticipants(signal) {
    const courseId = currentCourseId();
    if (courseId) {
      try {
        const res = await fetch(`${location.origin}/user/index.php?id=${courseId}&perpage=5000`, {
          method: "GET",
          credentials: "include",
          signal,
        });
        if (res.ok && !/\/login\//.test(res.url)) {
          const students = parseParticipants(new DOMParser().parseFromString(await res.text(), "text/html"));
          if (students.length) return students;
        }
      } catch {}
    }
    return location.pathname.endsWith("/user/index.php") ? parseParticipants(document) : [];
  }

  async function openBeadleRosterModal() {
    const ctrl = new AbortController();
    const letters = ["All", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

    const { overlay } = createModal({
      id: "addu-beadle-modal",
      title: "Beadle Roster",
      subtitle: "Loading…",
      actions: `
        <button type="button" class="addu-tf-btn" data-dg-sort>Sort: Last name</button>
        <button type="button" class="addu-tf-btn addu-tf-btn--primary" data-dg-copy disabled>Copy report</button>`,
      body: `
        <input type="search" class="addu-dg-search" data-dg-search
               placeholder="Search name, ID or email" aria-label="Search students">
        <div class="addu-dg-azbar" role="group" aria-label="Filter by initial">
          ${letters
            .map(
              (l) =>
                `<button type="button" class="addu-dg-az" data-letter="${l}" aria-pressed="${l === "All"}">${l}</button>`
            )
            .join("")}
        </div>
        <div class="addu-tf-scroll-list addu-dg-scroll" data-dg-list>
          <p class="addu-tf-muted" role="status">Loading…</p>
        </div>
        <div class="addu-dg-pager" data-dg-pager></div>`,
      onClosed: () => ctrl.abort(),
    });

    const $ = (sel) => overlay.querySelector(sel);
    const courseId = currentCourseId() || "page";
    const students = await fetchCourseParticipants(ctrl.signal);
    if (!overlay.isConnected) return;

    if (!attendanceMemory.has(courseId)) attendanceMemory.set(courseId, new Map());
    const memory = attendanceMemory.get(courseId);
    const byKey = new Map(students.map((s) => [s.key, s]));
    students.forEach((s) => {
      s.status = memory.get(s.key) || "Present";
    });

    let sortMode = "last";
    let letter = "All";
    let query = "";
    let page = 0;

    const sorted = () =>
      [...students].sort((a, b) =>
        sortMode === "last"
          ? a.lastNameKey.localeCompare(b.lastNameKey) || a.name.localeCompare(b.name)
          : a.name.localeCompare(b.name)
      );

    function render() {
      const all = sorted();
      const rank = new Map(all.map((s, i) => [s.key, i + 1]));
      const q = query.toLowerCase();
      const list = all.filter(
        (s) =>
          (letter === "All" || initialOf(sortMode === "last" ? s.lastNameKey : s.name) === letter) &&
          (!q || `${s.name} ${s.idNo} ${s.email}`.toLowerCase().includes(q))
      );
      const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
      page = Math.min(page, pages - 1);

      $("[data-dg-subtitle]").textContent = `${list.length} of ${students.length} students`;
      $("[data-dg-list]").innerHTML = !students.length
        ? `<p class="addu-tf-muted">Open a course or its Participants page first.</p>`
        : !list.length
          ? `<p class="addu-tf-muted">No matches.</p>`
          : list
              .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
              .map((s) => {
                const detail = [s.idNo, s.email].filter(Boolean).join(" · ");
                return `
              <div class="addu-tf-list-row addu-dg-row">
                <span><strong>${rank.get(s.key)}.</strong> ${esc(s.name)}
                  ${detail ? `<small>${esc(detail)}</small>` : ""}</span>
                <select class="addu-tf-select addu-tf-select--xs" data-key="${escAttr(s.key)}"
                        aria-label="${escAttr(`Attendance for ${s.name}`)}">
                  ${STATUSES.map((v) => `<option ${s.status === v ? "selected" : ""}>${v}</option>`).join("")}
                </select>
              </div>`;
              })
              .join("");

      $("[data-dg-pager]").innerHTML =
        pages > 1
          ? `<button type="button" class="addu-tf-btn addu-tf-btn--xs" data-step="-1" ${page === 0 ? "disabled" : ""}>Previous</button>
             <span class="addu-tf-muted">Page ${page + 1} of ${pages}</span>
             <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-step="1" ${page >= pages - 1 ? "disabled" : ""}>Next</button>`
          : "";
    }

    $("[data-dg-copy]").disabled = !students.length;

    $("[data-dg-list]").addEventListener("change", (e) => {
      const student = byKey.get(e.target.dataset.key);
      if (!student) return;
      student.status = e.target.value;
      memory.set(student.key, student.status);
    });
    $("[data-dg-search]").addEventListener("input", (e) => {
      query = e.target.value.trim();
      page = 0;
      render();
    });
    $(".addu-dg-azbar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-letter]");
      if (!btn) return;
      letter = btn.dataset.letter;
      page = 0;
      overlay.querySelectorAll("[data-letter]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      render();
    });
    $("[data-dg-pager]").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-step]");
      if (!btn) return;
      page += Number(btn.dataset.step);
      render();
      $("[data-dg-list]").scrollTop = 0;
    });
    $("[data-dg-sort]").addEventListener("click", (e) => {
      sortMode = sortMode === "last" ? "first" : "last";
      e.currentTarget.textContent = sortMode === "last" ? "Sort: Last name" : "Sort: Full name";
      page = 0;
      render();
    });
    $("[data-dg-copy]").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const lines = [
        `Attendance Report (${Utils.manilaClock().dateKey})`,
        ...sorted().map((s, i) => `${i + 1}. ${s.name} — ${s.status}`),
      ];
      try {
        await navigator.clipboard.writeText(lines.join("\n"));
        btn.textContent = "Copied!";
      } catch {
        btn.textContent = "Copy failed";
      }
      setTimeout(() => (btn.textContent = "Copy report"), 1500);
    });

    render();
  }

  window.AdduCompanion.DaiglerTools = {
    initThemes,
    setDaiglerTheme,
    toggleDarkTheme,
    applyStoredChanges,
    getDaiglerTheme: () => currentDaiglerTheme,
    toggleFocusReader,
    isFocusReader: () => document.body.classList.contains("addu-daigler-focus"),
    installInlinePdfPreviewer,
    createModal,
    openBeadleRosterModal,
  };
})();
