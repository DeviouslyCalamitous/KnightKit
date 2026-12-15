(() => {
  "use strict";

  const { Storage, Utils } = window.AdduCompanion;
  const { clean } = Utils;

  const ENABLED_KEY = "addu_privacy_blur";
  const FILTERS_KEY = "addu_privacy_filters";

  const DEFAULT_FILTERS = {
    identity: true,
    cardNo: true,
    academic: true,
    semester: false,
    division: false,
    curriculumYear: false,
    maxLoad: false,
    creditUnits: false,
    grades: true,
    finance: true,
    schedule: false,
    teachers: false,
  };

  const FILTER_LABELS = [
    { key: "identity", label: "Student Name & ID No." },
    { key: "cardNo", label: "Card No." },
    { key: "academic", label: "Course, Year & Section" },
    { key: "semester", label: "Semester" },
    { key: "division", label: "Division" },
    { key: "curriculumYear", label: "Curriculum Year" },
    { key: "maxLoad", label: "Max Load" },
    { key: "creditUnits", label: "Credit Units" },
    { key: "grades", label: "QPI & Subject Grades" },
    { key: "finance", label: "Ledger Balance & Registration Status" },
    { key: "schedule", label: "Class Schedule & Rooms" },
    { key: "teachers", label: "Instructors / Professors" },
  ];

  const LABEL_CATEGORY = {
    name: "identity",
    "student name": "identity",
    "id no": "identity",
    "id number": "identity",
    "card no": "cardNo",
    "card number": "cardNo",
    course: "academic",
    section: "academic",
    year: "academic",
    "year level": "academic",
    semester: "semester",
    "school year": "semester",
    division: "division",
    "school / division": "division",
    "curriculum year": "curriculumYear",
    curriculum: "curriculumYear",
    "max load": "maxLoad",
    "maximum load": "maxLoad",
    "credit units": "creditUnits",
    "total units": "creditUnits",
    units: "creditUnits",
    "annual qpi": "grades",
    "cum qpi": "grades",
    "cumulative qpi": "grades",
    "semestral qpi": "grades",
    qpi: "grades",
    status: "finance",
    balance: "finance",
    "amount due": "finance",
  };

  const INLINE_RE =
    /^(\s*(?:student name|name|id\s*no\.?|card\s*no\.?|semester|division|curriculum year|max(?:imum)? load|credit units|annual qpi|cum\.?\s*qpi|balance|amount due)\s*:\s*)(\S(?:.*\S)?)\s*$/i;

  const normLabel = (text) =>
    clean(text).toLowerCase().replace(/\./g, "").replace(/\s*:\s*$/, "").trim();

  function categoryFor(label) {
    if (!label || label.length > 40) return null;
    if (Object.hasOwn(LABEL_CATEGORY, label)) return LABEL_CATEGORY[label];
    return /balance|amount/.test(label) ? "finance" : null;
  }

  const EXTENSION_UI = "#addu-tf-panel, .addu-tf-modal-backdrop";

  const DAIGLER_RULES = [
    ["identity", ".usermenu .usertext, .usermenu .userbutton"],
    ["identity", '.logininfo a[href*="/user/profile.php"]'],
    ["identity", '[data-region="user-menu"] span:not(.dropdown-menu, .dropdown-menu span)'],
    ["identity", ".userpicture, .userinitials, .userprofile"],
    [
      "identity",
      "body.pagelayout-mydashboard .page-header-headings h1, body.pagelayout-mypublic .page-header-headings h1, body[id^='page-user-'] .page-header-headings h1, body[id^='page-grade-report-user'] .page-header-headings h1",
    ],
    ["identity", "table#participants tbody, table#user-grades th.user, table#user-grades td.userfield"],
    [
      "grades",
      ".user-grade td.column-grade, .user-grade td.column-percentage, .user-grade td.column-lettergrade, .user-grade td.column-feedback",
    ],
    ["grades", "table#user-grades td.grade, .submissionstatustable .feedback, .feedbacktable td"],
  ];

  const isSis = window.location.hostname.includes("sis.addu.edu.ph");
  const isDaigler = window.location.hostname.includes("daigler25.addu.edu.ph");

  let enabled = false;
  let filters = { ...DEFAULT_FILTERS };
  let initPromise = null;

  function tag(el, cat) {
    if (!el || el.dataset.adduBlurCat === cat) return;
    el.dataset.adduBlurCat = cat;
    el.classList.toggle("addu-tf-sensitive", Boolean(filters[cat]));
  }

  function wrapText(node, start, end, cat) {
    const parent = node.parentElement;
    if (!parent || parent.closest("[data-addu-blur-cat], script, style, textarea, option, select")) return;
    if (parent.closest(EXTENSION_UI) || end <= start) return;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const span = document.createElement("span");
    range.surroundContents(span);
    tag(span, cat);
  }

  function tagSisLabelCells() {
    for (const cell of document.querySelectorAll("td, th")) {
      const value = cell.nextElementSibling;
      if (!value || value.dataset.adduBlurCat || cell.querySelector("table")) continue;
      const cat = categoryFor(normLabel(cell.textContent));
      if (!cat || cell.closest(EXTENSION_UI) || value.querySelector("table")) continue;
      if (categoryFor(normLabel(value.textContent))) continue;
      tag(value, cat);
    }
  }

  function tagSisInlineText() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    for (const node of nodes) {
      const text = node.nodeValue;
      if (!text || !text.trim()) continue;

      const inline = text.match(INLINE_RE);
      if (inline) {
        const cat = categoryFor(normLabel(inline[1]));
        if (cat) wrapText(node, inline[1].length, inline[1].length + inline[2].length, cat);
        continue;
      }

      const prev = node.previousSibling;
      if (!(prev instanceof HTMLElement) || !/^(?:B|STRONG|SPAN|LABEL|EM|FONT)$/.test(prev.tagName)) continue;
      const cat = categoryFor(normLabel(prev.textContent));
      if (!cat) continue;
      const start = text.match(/^\s*:?\s*/)[0].length;
      wrapText(node, start, text.trimEnd().length, cat);
    }
  }

  const SUBJECT_RE = /^[A-Z]{2,8}\s*\d{1,4}[A-Z]?$/i;
  const SCHED_RE = /\d{1,2}:\d{2}[AP]-\d{1,2}:\d{2}[AP]/i;
  const GRADE_RE = /^(A|B\+|B|C\+|C|D|F|W|WP|INC|S|U)$/i;
  const UNITS_RE = /^\d+(\.\d+)?(\/\d+(\.\d+)?)?$/;

  function tagSisSubjectRows() {
    for (const row of document.querySelectorAll("table tr")) {
      const cells = [...row.querySelectorAll(":scope > td")];
      if (cells.length < 4 || row.closest(EXTENSION_UI)) continue;
      const texts = cells.map((c) => clean(c.textContent));
      if (!texts.some((t) => SUBJECT_RE.test(t))) continue;

      cells.forEach((cell, idx) => {
        if (SCHED_RE.test(texts[idx])) tag(cell, "schedule");
        if (GRADE_RE.test(texts[idx])) tag(cell, "grades");
        if (UNITS_RE.test(texts[idx]) && idx >= 2) tag(cell, "creditUnits");
      });
    }
  }

  function scan() {
    if (!document.body) return;
    try {
      if (isSis) {
        tagSisLabelCells();
        tagSisInlineText();
        tagSisSubjectRows();
        document.querySelectorAll(".addu-tf-slot").forEach((el) => tag(el, "teachers"));
        document
          .querySelectorAll(".addu-tf-ledger-chip strong, .addu-tf-alert-banner span")
          .forEach((el) => tag(el, "finance"));
      }
      if (isDaigler) {
        for (const [cat, selector] of DAIGLER_RULES) {
          document.querySelectorAll(selector).forEach((el) => {
            if (!el.dataset.adduBlurCat && !el.closest(EXTENSION_UI)) tag(el, cat);
          });
        }
      }
    } catch (err) {
      console.warn("[AdDU Privacy] scan failed:", err);
    }
  }

  function syncClasses() {
    document.querySelectorAll("[data-addu-blur-cat]").forEach((el) => {
      el.classList.toggle("addu-tf-sensitive", Boolean(filters[el.dataset.adduBlurCat]));
    });
    document.body.classList.toggle("addu-tf-privacy-active", enabled);
    document.getElementById("addu-tf-privacy-btn")?.classList.toggle("is-active", enabled);
  }

  function refreshTags() {
    scan();
    syncClasses();
  }

  const mergeFilters = (saved) =>
    saved && typeof saved === "object" ? { ...DEFAULT_FILTERS, ...saved } : { ...DEFAULT_FILTERS };

  function watchDaigler() {
    if (!isDaigler) return;
    let timer = null;
    new MutationObserver((mutations) => {
      const hasPageChanges = mutations.some((mutation) => {
        const target = mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : mutation.target.parentElement;
        if (target?.closest(EXTENSION_UI)) return false;

        const changedElements = [...mutation.addedNodes, ...mutation.removedNodes].filter(
          (node) => node.nodeType === Node.ELEMENT_NODE
        );
        return (
          changedElements.length === 0 ||
          changedElements.some((node) => !node.matches(EXTENSION_UI) && !node.closest(EXTENSION_UI))
        );
      });
      if (!hasPageChanges) return;
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        scan();
      }, 300);
    }).observe(document.body, { childList: true, subtree: true });
  }

  async function start() {
    enabled = Boolean(await Storage.get(ENABLED_KEY, false));
    filters = mergeFilters(await Storage.get(FILTERS_KEY, null));
    refreshTags();
    watchDaigler();

    Storage.onChanged(
      (changes) => {
        if (changes[ENABLED_KEY]) enabled = Boolean(changes[ENABLED_KEY].newValue);
        if (changes[FILTERS_KEY]) filters = mergeFilters(changes[FILTERS_KEY].newValue);
        // Rescan so content rendered since the last pass is covered too.
        refreshTags();
      },
      { keys: [ENABLED_KEY, FILTERS_KEY] }
    );

    document.addEventListener("keydown", (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat || e.code !== "KeyB") return;
      e.preventDefault();
      toggle();
    });
  }

  function init() {
    initPromise ??= start();
    return initPromise;
  }

  async function toggle() {
    enabled = !enabled;
    refreshTags();
    await Storage.set(ENABLED_KEY, enabled);
    return enabled;
  }

  async function setFilter(key, value) {
    filters[key] = Boolean(value);
    syncClasses();
    await Storage.set(FILTERS_KEY, filters);
  }

  async function setAllFilters(value) {
    for (const item of FILTER_LABELS) filters[item.key] = Boolean(value);
    syncClasses();
    await Storage.set(FILTERS_KEY, filters);
  }

  window.AdduCompanion.Privacy = {
    FILTER_LABELS,
    init,
    toggle,
    setFilter,
    setAllFilters,
    refreshTags,
    getFilters: () => ({ ...filters }),
    isEnabled: () => enabled,
  };
})();
