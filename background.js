importScripts("shared/storage.js");

(() => {
  "use strict";

  const { Storage, Utils, CatalogLoader } = self.AdduCompanion;
  const { clean } = Utils;

  const ALARM_CLASS = "addu_class_check";
  const ALARM_DEADLINE = "addu_deadline_check";
  const ALARM_PERIODS = { [ALARM_CLASS]: 1, [ALARM_DEADLINE]: 30 };

  const KEY_SCHEDULE = "addu_active_schedule";
  const KEY_DEADLINES = "addu_deadlines";
  const KEY_NOTIFIED_DEADLINES = "addu_notified_ids";
  const KEY_NOTIFIED_CLASSES = "addu_notified_classes";

  const CLASS_LEAD_MIN = 15;
  const DEADLINE_WINDOW_MS = 6 * 60 * 60 * 1000;
  const SIS_URL = "https://sis.addu.edu.ph/";
  const DAIGLER_HOST = "daigler25.addu.edu.ph";

  const NOTIFICATION_ICON =
    "data:image/png;base64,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";

  async function ensureAlarms() {
    for (const [name, period] of Object.entries(ALARM_PERIODS)) {
      try {
        const existing = await chrome.alarms.get(name);
        if (!existing || existing.periodInMinutes !== period) {
          await chrome.alarms.create(name, { delayInMinutes: 1, periodInMinutes: period });
        }
      } catch (err) {
        console.warn(`[AdDU BG] alarm ${name} setup failed:`, err);
      }
    }
  }

  let chain = Promise.resolve();
  function runExclusive(fn) {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next.catch((err) => console.warn("[AdDU BG] check failed:", err));
  }

  async function notify(id, options) {
    try {
      await chrome.notifications.create(id, {
        type: "basic",
        iconUrl: NOTIFICATION_ICON,
        priority: 2,
        ...options,
      });
      return true;
    } catch (err) {
      console.warn("[AdDU BG] notification failed:", err);
      return false;
    }
  }

  function formatRemaining(ms) {
    const totalMin = Math.max(1, Math.round(ms / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h && m) return `${h}h ${m}m`;
    if (h) return `${h}h`;
    return `${m} min`;
  }

  async function checkClassReminders() {
    const schedule = Utils.normalizeSavedSchedule(await Storage.get(KEY_SCHEDULE, null));
    if (!schedule?.classes?.length) return;

    const clock = Utils.manilaClock();
    const leadSec = CLASS_LEAD_MIN * 60;
    const due = [];
    const seen = new Set();

    for (const cls of schedule.classes) {
      for (const slot of cls.slots || []) {
        if (slot.day !== clock.dayCode || !Number.isFinite(slot.startMins)) continue;
        const delta = slot.startMins * 60 - clock.secondsOfDay;
        if (delta <= 0 || delta > leadSec) continue;

        const subject = clean(cls.subject || cls.code) || "Class";
        const key = `${subject}|${slot.day}|${slot.startMins}|${clock.dateKey}`;
        if (seen.has(key)) continue;
        seen.add(key);
        due.push({ key, cls, slot, subject, minsLeft: Math.max(1, Math.ceil(delta / 60)) });
      }
    }
    if (!due.length) return;

    const record = await Storage.get(KEY_NOTIFIED_CLASSES, null);
    const sent = new Set(record?.dateKey === clock.dateKey && Array.isArray(record.keys) ? record.keys : []);
    let changed = false;

    for (const item of due) {
      if (sent.has(item.key)) continue;

      const instructor = clean(item.cls.instructor);
      const room = clean(item.slot.room || item.cls.room);
      const details = [
        item.slot.timeLabel,
        room,
        instructor && !/^TBA/i.test(instructor) ? instructor : "",
      ].filter(Boolean);

      const ok = await notify(`class_${Utils.stableHash(item.key)}`, {
        title: `Next class in ${item.minsLeft} min`,
        message: clean(`${item.subject} ${item.cls.title ? "— " + item.cls.title : ""}`),
        contextMessage: details.join(" · "),
      });
      if (ok) {
        sent.add(item.key);
        changed = true;
      }
    }

    if (changed) {
      await Storage.set(KEY_NOTIFIED_CLASSES, { dateKey: clock.dateKey, keys: [...sent] });
    }
  }

  async function checkDeadlines() {
    const deadlines = Utils.normalizeDeadlines(await Storage.get(KEY_DEADLINES, []));
    if (!deadlines.length) return;

    const stored = await Storage.get(KEY_NOTIFIED_DEADLINES, []);
    const notified = new Set(Array.isArray(stored) ? stored.map(String) : []);
    const now = Date.now();
    let updated = false;

    for (const d of deadlines) {
      if (d.completed || d.dueMs === null || notified.has(d.id)) continue;
      const diff = d.dueMs - now;
      if (diff <= 0 || diff > DEADLINE_WINDOW_MS) continue;

      const ok = await notify(`due_${d.id}`, {
        title: d.course ? `Due Soon: ${d.course}` : "Due Soon",
        message: `${d.title} is due in ${formatRemaining(diff)}.`,
        contextMessage: d.dueLabel,
      });
      if (ok) {
        notified.add(d.id);
        updated = true;
      }
    }

    if (updated) {
      await Storage.set(KEY_NOTIFIED_DEADLINES, [...notified].slice(-200));
    }
  }

  function runAllChecks() {
    runExclusive(checkClassReminders);
    runExclusive(checkDeadlines);
  }

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_CLASS) runExclusive(checkClassReminders);
    else if (alarm.name === ALARM_DEADLINE) runExclusive(checkDeadlines);
  });

  const onLifecycle = () => {
    ensureAlarms().then(runAllChecks);
  };

  chrome.runtime.onInstalled.addListener(onLifecycle);
  chrome.runtime.onStartup.addListener(onLifecycle);

  chrome.notifications.onClicked.addListener(async (notificationId) => {
    try {
      let url = SIS_URL;
      if (notificationId.startsWith("due_")) {
        const list = Utils.normalizeDeadlines(await Storage.get(KEY_DEADLINES, []));
        const match = list.find((d) => `due_${d.id}` === notificationId);
        url = match?.url && new URL(match.url).hostname === DAIGLER_HOST ? match.url : `https://${DAIGLER_HOST}/`;
      }
      await chrome.tabs.create({ url });
      chrome.notifications.clear(notificationId);
    } catch (err) {
      console.warn("[AdDU BG] notification click failed:", err);
    }
  });

  const WORKER_ORIGIN = new URL(CatalogLoader.WORKER_BASE).origin;
  const WORKER_HEADERS = new Set(["x-challenge-token", "x-challenge-proof", "if-none-match"]);
  const SIS_PAGE_RE = /^https:\/\/sis\.addu\.edu\.ph\//;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== CatalogLoader.WORKER_MESSAGE) return false;
    if (sender.id !== chrome.runtime.id || !SIS_PAGE_RE.test(sender.url || "")) return false;

    (async () => {
      try {
        const url = new URL(String(message.url));
        if (url.origin !== WORKER_ORIGIN) throw new Error("Blocked request.");

        const headers = {};
        for (const [name, value] of Object.entries(message.headers || {})) {
          if (WORKER_HEADERS.has(name.toLowerCase())) headers[name] = String(value);
        }

        const res = await fetch(url.href, { headers, signal: AbortSignal.timeout(CatalogLoader.WORKER_TIMEOUT_MS) });
        sendResponse({
          status: res.status,
          etag: res.headers.get("ETag") || "",
          text: res.status === 304 ? "" : await res.text(),
        });
      } catch (err) {
        sendResponse({ error: String(err?.message ?? err) });
      }
    })();
    return true;
  });

  ensureAlarms();
})();
