(() => {
  "use strict";

  if (window.location.hostname !== "mail.google.com") return;

  const PENDING_KEY = "addu_pending_gmail_recipient";
  const SENDER_KEY = "addu_gmail_authuser";
  const PREFS_KEY = "addu_gmail_prefs";
  const TTL_MS = 5 * 60 * 1000;
  const POLL_MS = 250;
  const FIELD_TIMEOUT_MS = 30000;
  const SUBJECT_ATTEMPTS = 20;
  const INSERT_RETRIES = 3;

  const TO_SELECTORS = [
    "input[peoplekit-id]",
    'input[aria-label~="To" i]',
    'textarea[name="to"]',
    '[name="to"] input',
  ];
  const NOT_COMPOSE_SELECTOR = 'form[role="search"], [role="search"], header, [role="banner"]';
  const SUBJECT_SELECTOR = 'input[name="subjectbox"]';
  const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

  const urlSubject = new URLSearchParams(window.location.search).get("su") || "";

  const storageGet = (keys) =>
    new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (res) => resolve(chrome.runtime.lastError ? {} : res || {}));
      } catch {
        resolve({});
      }
    });

  const storageRemove = (key) => {
    try {
      chrome.storage.local.remove([key]);
    } catch {}
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const isVisible = (el) => el.getClientRects().length > 0;

  const poll = (probe, attempts) =>
    new Promise((resolve) => {
      let count = 0;
      const timer = setInterval(() => {
        const result = probe();
        if (result || ++count >= attempts) {
          clearInterval(timer);
          resolve(result || null);
        }
      }, POLL_MS);
    });

  function findToInput() {
    for (const selector of TO_SELECTORS) {
      const el = [...document.querySelectorAll(selector)].find(
        (node) => isVisible(node) && !node.disabled && !node.closest(NOT_COMPOSE_SELECTOR)
      );
      if (el) return el;
    }
    return null;
  }

  function waitForToInput(timeoutMs) {
    return new Promise((resolve) => {
      let finished = false;
      let observer = null;
      let timer = null;
      let deadline = null;

      const finish = (value) => {
        if (finished) return;
        finished = true;
        observer?.disconnect();
        clearInterval(timer);
        clearTimeout(deadline);
        resolve(value);
      };
      const probe = () => {
        const el = findToInput();
        if (el) finish(el);
      };

      observer = new MutationObserver(probe);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      timer = setInterval(probe, POLL_MS);
      deadline = setTimeout(() => finish(null), timeoutMs);
      probe();
    });
  }

  function accountEmail() {
    const label = document.querySelector('a[aria-label*="Google Account" i]')?.getAttribute("aria-label") || "";
    return (label.match(EMAIL_RE) || document.title.match(EMAIL_RE) || [""])[0].toLowerCase();
  }

  function senderMismatch(sender) {
    if (/^\d$/.test(sender)) {
      const slot = window.location.pathname.match(/\/mail\/u\/(\d+)/)?.[1];
      return slot !== undefined && slot !== sender ? `Google account ${sender}` : "";
    }
    if (sender.includes("@")) {
      const current = accountEmail();
      return current && current !== sender.toLowerCase() ? sender : "";
    }
    return "";
  }

  let toastEl = null;
  function toast(message, kind) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.setAttribute("role", "status");
      toastEl.style.cssText =
        "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;max-width:90vw;" +
        "padding:10px 14px;border-radius:8px;font:13px/1.4 Arial,sans-serif;" +
        "box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer";
      toastEl.title = "Click to dismiss";
      toastEl.addEventListener("click", () => toastEl.remove());
    }
    // Same solid status pairs as the extension themes; storage.js is not loaded on Gmail.
    toastEl.style.background = kind === "ok" ? "#196537" : "#ecbd3a";
    toastEl.style.color = kind === "ok" ? "#f8fbf9" : "#251807";
    toastEl.textContent = message;
    if (!toastEl.isConnected) document.body.appendChild(toastEl);
    clearTimeout(toastEl._hideTimer);
    if (kind === "ok") toastEl._hideTimer = setTimeout(() => toastEl.remove(), 9000);
  }

  function setNativeValue(input, value) {
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(input, value);
  }

  function setValue(input, value) {
    input.focus();
    setNativeValue(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function focusAtEnd(input) {
    input.focus();
    try {
      input.setSelectionRange?.(input.value.length, input.value.length);
    } catch {}
  }

  function typeIntoRecipient(input, text) {
    focusAtEnd(input);

    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch {}

    if (!inserted || !String(input.value || "").includes(text)) {
      setNativeValue(input, text);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
      );
    }
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: text.slice(-1) }));
  }

  const composeRoot = (input) => input.closest('div[role="dialog"], form') || document.body;

  function recipientAddress(root) {
    const own = accountEmail();
    for (const el of root.querySelectorAll("[data-hovercard-id], [email]")) {
      if (el.closest('[role="listbox"], header, [role="banner"]')) continue;
      const email = (el.getAttribute("email") || el.getAttribute("data-hovercard-id") || "").toLowerCase();
      if (email.endsWith("@addu.edu.ph") && email !== own) return email;
    }
    return "";
  }

  async function run() {
    const res = await storageGet([PENDING_KEY, SENDER_KEY, PREFS_KEY]);
    const pending = res[PENDING_KEY];
    if (!pending) return;

    const query = String(pending.query || pending.name || "").trim();
    const age = Date.now() - Number(pending.createdAt);
    if (!query || !(age >= 0 && age <= TTL_MS)) {
      storageRemove(PENDING_KEY);
      return;
    }

    const prefs = res[PREFS_KEY];
    const legacy =
      prefs?.mode === "index" ? prefs.accountIndex : prefs?.mode === "custom" ? prefs.customEmail : "";
    const sender = String(res[SENDER_KEY] ?? legacy ?? "").trim();

    const toInput = await waitForToInput(Math.min(FIELD_TIMEOUT_MS, TTL_MS - age));
    if (!toInput) {
      toast(`Couldn't find the To field. Type "${query}" there yourself.`, "warn");
      return;
    }

    const wanted = senderMismatch(sender);
    if (wanted) {
      toast(`This window isn't ${wanted}, your chosen sender. Nothing was filled; switch accounts.`, "warn");
      return;
    }

    // Another Gmail tab may have used or replaced this request while we waited.
    const latest = (await storageGet([PENDING_KEY]))[PENDING_KEY];
    if (latest?.createdAt !== pending.createdAt) return;

    storageRemove(PENDING_KEY);
    const root = composeRoot(toInput);

    if (!recipientAddress(root)) {
      for (let attempt = 0; attempt < INSERT_RETRIES; attempt++) {
        const field = findToInput() || toInput;
        if (String(field.value || "").includes(query) || recipientAddress(root)) break;
        if (!field.value) typeIntoRecipient(field, query);
        await wait(450);
      }
    }

    const subjectText = String(pending.subject || urlSubject || "");
    const subject = subjectText ? await poll(() => root.querySelector(SUBJECT_SELECTOR), SUBJECT_ATTEMPTS) : null;
    if (subject && !subject.value) setValue(subject, subjectText);

    const field = findToInput() || toInput;
    focusAtEnd(field);

    const entered = String(field.value || "").includes(query) || Boolean(recipientAddress(root));
    toast(
      entered
        ? `✓ Searching Gmail contacts for "${query}". Pick the matching @addu.edu.ph address from the list.`
        : `Couldn't enter "${query}" automatically. Type it into the To field.`,
      entered ? "ok" : "warn"
    );
  }

  run().catch((err) => console.warn("[AdDU Gmail] compose helper failed:", err));
})();
