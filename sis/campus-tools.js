(() => {
  "use strict";

  const AC = (window.AdduCompanion = window.AdduCompanion || {});
  const { Storage, Utils, CatalogLoader } = AC;

  if (!Storage || !Utils || !CatalogLoader) {
    console.error("[AdDU Campus Tools] Shared modules missing — Campus Tools not available.");
    return;
  }

  const {
    clean,
    stripStars,
    escapeHtml: esc,
    escapeAttr: escAttr,
    formatMins: fmtMins,
    isPlainObject,
    pad2,
    toBase64Utf8,
  } = Utils;

  const DAYS = Utils.DAY_ORDER;
  const DAY_LABELS = Utils.DAY_NAMES;

  const SHARE_PREFIX = "ADDU1:";
  const SHARE_MAX_LENGTH = 24000;
  const SHARE_MAX_SESSIONS = 120;
  const MAX_FRIEND_CLASSES = 14;

  const DAY_START_MINS = 7 * 60 + 30;
  const DAY_END_MINS = 21 * 60;
  const GAP_MIN_MINS = 30;
  const MIN_WINDOW_MINS = 30;
  const SKIP_ROOMS = new Set(["TBA", "ONLINE", "FIELD", "NONE", "N/A"]);

  const normKey = (s) => clean(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const subjKey = (s) => Utils.subjectKey(s);

  const toMins = (hhmm, fallback = 0) => {
    const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return fallback;
    const hours = Number(m[1]);
    const minutes = Number(m[2]);
    return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : fallback;
  };
  const toTimeValue = (mins) => `${pad2(Math.floor(mins / 60) % 24)}:${pad2(mins % 60)}`;

  // Default Find-a-room window: now until the start of the user's next class.
  // Falls back to the rest of the campus day, then to the next school day, when no class is left.
  function defaultRoomWindow(sessions, clock = Utils.manilaClock()) {
    const now = clock.minutes;
    const classesOn = (day) => sessions.filter((s) => s.day === day).sort((a, b) => a.startMins - b.startMins);
    const describe = (s) => `${s.subject || "class"} at ${fmtMins(s.startMins)}`;

    if (DAYS.includes(clock.dayCode) && now < DAY_END_MINS) {
      const next = classesOn(clock.dayCode).find((s) => s.startMins > now);
      if (next) {
        return {
          day: clock.dayCode,
          start: now,
          end: next.startMins,
          note: `From now until your next class (${describe(next)}).`,
        };
      }
      if (DAY_END_MINS - now >= MIN_WINDOW_MINS) {
        return {
          day: clock.dayCode,
          start: now,
          end: DAY_END_MINS,
          note: sessions.length
            ? "No more classes today. Showing now until the end of the day."
            : "Showing now until the end of the day. Scan your schedule to end at your next class.",
        };
      }
    }

    // The campus day is over, or it is Sunday: show the next school day from opening time.
    const day = DAYS[(DAYS.indexOf(clock.dayCode) + 1) % DAYS.length];
    const first = classesOn(day)[0];
    const untilClass = Boolean(first) && first.startMins - DAY_START_MINS >= MIN_WINDOW_MINS;
    return {
      day,
      start: DAY_START_MINS,
      end: untilClass ? first.startMins : DAY_END_MINS,
      note: untilClass
        ? `${DAY_LABELS[day]}: from opening until your first class (${describe(first)}).`
        : `${DAY_LABELS[day]}: the whole campus day.`,
    };
  }

  function setStatus(el, message, kind = "") {
    if (!el) return;
    el.textContent = message || "";
    el.className = `addu-ct-status${kind ? ` is-${kind}` : ""}`;
  }

  function slotsOf(item) {
    if (!item || typeof item !== "object") return [];
    const subject = clean(item.subject) || clean(item.code);
    const sources = [item.slots, item.sessions, Utils.parseScheduleSlots(item.schedule || item.time || "")];
    for (const raw of sources) {
      if (!Array.isArray(raw) || !raw.length) continue;
      const out = [];
      for (const s of raw) {
        if (
          !Number.isInteger(s?.startMins) ||
          !Number.isInteger(s?.endMins) ||
          s.startMins < 0 ||
          s.endMins > 1440 ||
          s.endMins <= s.startMins
        ) continue;
        const rawDays = Array.isArray(s.days) && s.days.length ? s.days : s.day ? [s.day] : [];
        for (const rawDay of rawDays) {
          const day = Utils.normalizeDayToken(rawDay) || rawDay;
          if (!DAYS.includes(day)) continue;
          out.push({
            day,
            startMins: s.startMins,
            endMins: s.endMins,
            room: clean(s.room).toUpperCase(),
            subject,
          });
        }
      }
      if (out.length) return out;
    }
    return [];
  }

  function dedupeSessions(list) {
    const seen = new Set();
    return list.filter((s) => {
      const key = `${s.day}|${s.startMins}|${s.endMins}|${s.subject}|${s.room}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const gridSessions = (list) => dedupeSessions(list.filter((s) => DAYS.includes(s.day)));

  async function getCatalog() {
    try {
      const catalog = await CatalogLoader.load();
      if (Array.isArray(catalog?.offerings)) return catalog;
    } catch (err) {
      console.warn("[AdDU Campus Tools] Catalog load failed:", err);
    }
    return { offerings: [], subjects: [], source: "none" };
  }

  let roomIndexCache = null;

  function getRoomIndex(catalog) {
    const offerings = Array.isArray(catalog?.offerings) ? catalog.offerings : [];
    const key = `${CatalogLoader.getVersion(catalog) || "unversioned"}|${offerings.length}`;
    if (roomIndexCache?.key === key && roomIndexCache.offeringsRef === offerings) return roomIndexCache;

    const roomMap = new Map();
    const seenBookings = new Set();
    for (const off of offerings) {
      for (const s of slotsOf(off)) {
        const { room } = s;
        if (!room || SKIP_ROOMS.has(room) || !DAYS.includes(s.day)) continue;

        // The catalog can list one class twice; keep a single booking per room/time/class.
        const bookingKey = `${room}|${s.day}|${s.startMins}|${s.endMins}|${clean(off.code)}|${clean(off.subject)}`;
        if (seenBookings.has(bookingKey)) continue;
        seenBookings.add(bookingKey);

        let entry = roomMap.get(room);
        if (!entry) {
          const b = Utils.resolveBuilding(room);
          const code = b.code || "?";
          const num = room.match(/\d+/);
          entry = {
            room,
            bldg: code,
            bldgName: Utils.BUILDINGS[code] || b.name || code,
            floor: num && (code.length === 1 || num[0].length >= 3) ? num[0].charAt(0) : "?",
            bookings: Object.fromEntries(DAYS.map((d) => [d, []])),
          };
          roomMap.set(room, entry);
        }

        entry.bookings[s.day].push({
          startMins: s.startMins,
          endMins: s.endMins,
          subject: clean(off.subject),
          classCode: clean(off.code),
          sections: clean(off.sections),
          teacher: clean(off.teacher) || "TBA",
        });
      }
    }

    for (const info of roomMap.values()) {
      for (const d of DAYS) info.bookings[d].sort((a, b) => a.startMins - b.startMins);
    }

    const rooms = [...roomMap.values()].sort((a, b) => a.room.localeCompare(b.room, "en", { numeric: true }));
    const bldgs = [...new Map(rooms.map((r) => [r.bldg, r.bldgName]))].sort((a, b) => a[0].localeCompare(b[0]));

    roomIndexCache = { key, offeringsRef: offerings, rooms, bldgs };
    return roomIndexCache;
  }

  function queryRooms(rooms, { day, startMins, endMins, bldg, floor, search }) {
    const free = [];
    const busy = [];
    const q = clean(search).toUpperCase().replace(/[\s-]+/g, "");

    for (const r of rooms) {
      if (bldg && r.bldg !== bldg) continue;
      if (floor && r.floor !== floor) continue;
      if (q && !r.room.includes(q)) continue;

      const dayBookings = r.bookings[day] || [];
      const conflict = dayBookings.find((b) => b.startMins < endMins && b.endMins > startMins);

      if (conflict) {
        busy.push({ ...r, conflict });
      } else {
        free.push({ ...r, nextClass: dayBookings.find((b) => b.startMins >= endMins) || null });
      }
    }
    return { free, busy };
  }

  function searchOfferings(offerings, query, limit = 12) {
    const needle = clean(query).toUpperCase();
    if (needle.length < 2) return [];
    const compact = subjKey(needle);
    const scored = [];

    for (const o of offerings) {
      const code = clean(o.code).toUpperCase();
      const subjectKey = subjKey(o.subject);
      const teacher = clean(o.teacher).toUpperCase();
      const desc = clean(o.description).toUpperCase();

      let rank = 9;
      if (code && code === needle) rank = 0;
      else if (code && code.startsWith(needle)) rank = 1;
      else if (subjectKey && compact && subjectKey === compact) rank = 2;
      else if (subjectKey && compact && subjectKey.startsWith(compact)) rank = 3;
      else if (teacher && teacher.includes(needle)) rank = 4;
      else if (desc && desc.includes(needle)) rank = 5;

      if (rank < 9) scored.push({ o, rank });
    }

    scored.sort(
      (a, b) =>
        a.rank - b.rank ||
        clean(a.o.subject).localeCompare(clean(b.o.subject)) ||
        clean(a.o.code).localeCompare(clean(b.o.code))
    );
    return scored.slice(0, limit).map((x) => x.o);
  }

  function fromBase64Utf8(b64) {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  function encodeShareCode(name, sessions) {
    const rows = gridSessions(sessions || [])
      .filter(
        (s) =>
          Number.isInteger(s.startMins) &&
          Number.isInteger(s.endMins) &&
          s.startMins >= 0 &&
          s.endMins <= 1440 &&
          s.endMins > s.startMins
      )
      .slice(0, SHARE_MAX_SESSIONS)
      .map((s) => [s.day, s.startMins, s.endMins, s.subject || "", s.room || ""]);
    const payload = { n: clean(name).slice(0, 40) || "Friend", s: rows };
    return `${SHARE_PREFIX}${toBase64Utf8(JSON.stringify(payload))}`;
  }

  function decodeShareCode(code) {
    const text = clean(code);
    if (!/^ADDU1:/i.test(text)) throw new Error("Share codes start with ADDU1:");

    const raw = text.slice(SHARE_PREFIX.length).replace(/\s+/g, "");
    if (!raw) throw new Error("The share code is empty.");
    if (raw.length > SHARE_MAX_LENGTH) throw new Error("The share code is too long.");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error("The share code has invalid characters.");

    let parsed;
    try {
      parsed = JSON.parse(fromBase64Utf8(raw));
    } catch {
      throw new Error("The share code could not be decoded (copy it again?).");
    }

    if (!isPlainObject(parsed) || !Array.isArray(parsed.s)) {
      throw new Error("The share code has an unexpected structure.");
    }
    if (parsed.s.length > SHARE_MAX_SESSIONS) throw new Error("The share code has too many sessions.");

    const sessions = [];
    for (const row of parsed.s) {
      if (!Array.isArray(row) || row.length < 3) throw new Error("A session entry is malformed.");
      const [day, startMins, endMins, subject, room] = row;
      if (!DAYS.includes(day)) throw new Error("A session has an unknown day.");
      if (
        !Number.isInteger(startMins) ||
        !Number.isInteger(endMins) ||
        startMins < 0 ||
        endMins > 1440 ||
        endMins <= startMins
      ) {
        throw new Error("A session has an invalid time range.");
      }
      sessions.push({
        day,
        startMins,
        endMins,
        subject: clean(typeof subject === "string" ? subject : "").slice(0, 40),
        room: clean(typeof room === "string" ? room : "").toUpperCase().slice(0, 16),
      });
    }

    return {
      name: clean(typeof parsed.n === "string" ? parsed.n : "").slice(0, 40) || "Friend",
      sessions,
    };
  }

  function computeCommonGaps(participants) {
    const result = {};
    for (const d of DAYS) {
      const busy = [];
      for (const p of participants) {
        for (const s of p.sessions) {
          if (s.day !== d) continue;
          const a = Math.max(DAY_START_MINS, s.startMins);
          const b = Math.min(DAY_END_MINS, s.endMins);
          if (b > a) busy.push([a, b]);
        }
      }
      busy.sort((a, b) => a[0] - b[0]);

      const merged = [];
      for (const [s, e] of busy) {
        const last = merged.at(-1);
        if (!last || s > last[1]) merged.push([s, e]);
        else last[1] = Math.max(last[1], e);
      }

      const gaps = [];
      let cursor = DAY_START_MINS;
      for (const [bs, be] of merged) {
        if (bs - cursor >= GAP_MIN_MINS) gaps.push({ startMins: cursor, endMins: bs, duration: bs - cursor });
        cursor = Math.max(cursor, be);
      }
      if (DAY_END_MINS - cursor >= GAP_MIN_MINS) {
        gaps.push({ startMins: cursor, endMins: DAY_END_MINS, duration: DAY_END_MINS - cursor });
      }
      result[d] = gaps;
    }
    return result;
  }

  let activeCleanup = null;

  async function openModal(classes = [], meta = {}) {
    activeCleanup?.();

    const classList = Array.isArray(classes) ? classes : [];
    const safeMeta = isPlainObject(meta) ? meta : {};

    let catalog = { offerings: [], subjects: [], source: "none" };
    let offerings = [];
    let roomIdx = { rooms: [], bldgs: [] };

    const mySessions = gridSessions(classList.flatMap(slotsOf));
    const myName = clean(safeMeta.name).split(",")[0] || "You";
    const myCode = encodeShareCode(myName, mySessions);

    const participants = [{ id: "me", name: `${myName} (You)`, sessions: mySessions, locked: true }];
    let nextPid = 1;
    let lookupResults = [];
    const lookupPicked = [];

    const defaults = defaultRoomWindow(mySessions);
    const defaultTimes = { start: toTimeValue(defaults.start), end: toTimeValue(defaults.end) };
    const roomFilters = {
      day: defaults.day,
      ...defaultTimes,
      bldg: "",
      floor: "",
      search: "",
      showBusy: false,
    };

    const overlay = document.createElement("div");
    overlay.id = "addu-ct-overlay";
    overlay.className = "addu-tf-modal-backdrop";
    overlay.innerHTML = `
      <div class="addu-tf-modal addu-tf-modal--wide addu-ct-shell" role="dialog" aria-modal="true" aria-labelledby="addu-ct-title">
        <div class="addu-tf-modal-header">
          <div>
            <h3 id="addu-ct-title">Rooms &amp; Hangouts</h3>
            <p id="addu-ct-sub"></p>
          </div>
          <button type="button" id="addu-ct-close" class="addu-tf-close-btn" aria-label="Close">\u2715</button>
        </div>
        <div class="addu-ct-tabs" role="tablist" aria-label="Campus tools">
          <button type="button" role="tab" class="addu-ct-tab" data-tab="rooms">Find a room</button>
          <button type="button" role="tab" class="addu-ct-tab" data-tab="hangout">Match free time</button>
        </div>
        <div id="addu-ct-body" class="addu-ct-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const body = overlay.querySelector("#addu-ct-body");
    const $ = (sel) => body.querySelector(sel);
    const tabs = [...overlay.querySelectorAll(".addu-ct-tab")];

    function updateHeader() {
      const version = clean(CatalogLoader.getVersion(catalog));
      const stamp = version && Number.isFinite(Date.parse(version)) ? Utils.formatManilaDateTime(Date.parse(version)) : version;
      overlay.querySelector("#addu-ct-sub").textContent = `${roomIdx.rooms.length} rooms${stamp ? ` \u00b7 catalog ${stamp}` : ""}`;
    }

    async function loadCatalogState() {
      catalog = await getCatalog();
      offerings = catalog.offerings || [];
      roomIdx = getRoomIndex(catalog);
      if (overlay.isConnected) updateHeader();
    }

    let release = () => {};

    function cleanup() {
      release();
      overlay.remove();
      if (activeCleanup === cleanup) activeCleanup = null;
    }
    activeCleanup = cleanup;

    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) cleanup();
    });
    overlay.querySelector("#addu-ct-close").onclick = cleanup;
    release = Utils.modalA11y(overlay, {
      dialog: overlay.querySelector(".addu-ct-shell"),
      onClose: cleanup,
      initialFocus: "#addu-ct-close",
    });

    function setActiveTab(name) {
      tabs.forEach((t) => {
        const active = t.dataset.tab === name;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
      });
      if (name === "rooms") renderRoomsTab();
      else renderHangoutTab();
    }
    tabs.forEach((t) => (t.onclick = () => setActiveTab(t.dataset.tab)));

    function renderRoomsTab() {
      body.innerHTML = `
        <div class="addu-ct-section-head">
          <div><span class="addu-ct-eyebrow">ROOM FINDER</span><h4>When and where?</h4>
            <p>Choose a time window, then narrow by building, floor, or room.</p></div>
          <span class="addu-ct-live"><i></i> Live availability</span>
        </div>
        <div class="addu-ct-controls">
          <div class="addu-ct-filter-grid">
          <label class="addu-ct-field"><span>Day</span>
            <select id="ct-day" class="addu-tf-select">
              ${DAYS.map(
                (d) => `<option value="${escAttr(d)}" ${d === roomFilters.day ? "selected" : ""}>${esc(DAY_LABELS[d])}</option>`
              ).join("")}
            </select>
          </label>
          <label class="addu-ct-field"><span>From</span>
            <input id="ct-start" type="time" class="addu-tf-input-sm" value="${escAttr(roomFilters.start)}" />
          </label>
          <label class="addu-ct-field"><span>To</span>
            <input id="ct-end" type="time" class="addu-tf-input-sm" value="${escAttr(roomFilters.end)}" />
          </label>
          <label class="addu-ct-field"><span>Building</span>
            <select id="ct-bldg" class="addu-tf-select">
              <option value="">All buildings</option>
              ${roomIdx.bldgs
                .map(
                  ([code, name]) =>
                    `<option value="${escAttr(code)}" ${code === roomFilters.bldg ? "selected" : ""}>${esc(code)} \u2014 ${esc(name)}</option>`
                )
                .join("")}
            </select>
          </label>
          <label class="addu-ct-field"><span>Floor</span>
            <select id="ct-floor" class="addu-tf-select"></select>
          </label>
          <label class="addu-ct-field"><span>Room</span>
            <input id="ct-search" class="addu-tf-input-sm addu-ct-room-search" placeholder="e.g. F506" autocomplete="off" value="${escAttr(roomFilters.search)}" />
          </label>
          <label class="addu-ct-check"><input id="ct-show-busy" type="checkbox" ${roomFilters.showBusy ? "checked" : ""} /> <span>Show occupied</span></label>
          </div>
        </div>
        <p id="ct-defaults-note" class="addu-tf-muted"></p>
        <div id="ct-room-results" aria-live="polite"></div>
      `;

      const floorsFor = (bldg) =>
        [...new Set(roomIdx.rooms.filter((r) => !bldg || r.bldg === bldg).map((r) => r.floor))]
          .filter((f) => f !== "?")
          .sort((a, b) => Number(a) - Number(b));

      // Only offer floors that exist in the chosen building.
      const renderFloorOptions = () => {
        const floors = floorsFor(roomFilters.bldg);
        if (!floors.includes(roomFilters.floor)) roomFilters.floor = "";
        $("#ct-floor").innerHTML = `<option value="">All</option>${floors
          .map((f) => `<option value="${escAttr(f)}" ${f === roomFilters.floor ? "selected" : ""}>${esc(f)}F</option>`)
          .join("")}`;
      };

      const updateRooms = () => {
        Object.assign(roomFilters, {
          day: $("#ct-day").value,
          start: $("#ct-start").value,
          end: $("#ct-end").value,
          bldg: $("#ct-bldg").value,
          floor: $("#ct-floor").value,
          search: $("#ct-search").value,
          showBusy: $("#ct-show-busy").checked,
        });
        const { day, bldg, floor, search, showBusy } = roomFilters;
        const startMins = toMins(roomFilters.start, -1);
        const endMins = toMins(roomFilters.end, -1);
        const resWrap = $("#ct-room-results");

        $("#ct-defaults-note").textContent =
          day === defaults.day && roomFilters.start === defaultTimes.start && roomFilters.end === defaultTimes.end
            ? defaults.note
            : "";

        if (!roomIdx.rooms.length) {
          resWrap.innerHTML = `<div class="addu-ct-empty">Room data failed to load. Reload the page.</div>`;
          return;
        }
        if (startMins < 0 || endMins < 0 || endMins <= startMins) {
          resWrap.innerHTML = `<div class="addu-ct-empty">Pick a From time and a later To time.</div>`;
          return;
        }

        const { free, busy } = queryRooms(roomIdx.rooms, { day, startMins, endMins, bldg, floor, search });

        const freeCards = free
          .map(
            (r) => `
            <div class="addu-ct-room-card">
              <div class="addu-ct-room-name">${esc(r.room)} <span class="addu-ct-chip addu-ct-chip--free">Vacant</span></div>
              <div class="addu-ct-room-meta">${esc(r.bldgName)}</div>
              <div class="addu-ct-room-meta">${
                r.nextClass
                  ? `Free until <b>${esc(fmtMins(r.nextClass.startMins))}</b> (${esc(r.nextClass.subject)})`
                  : "Free the rest of the day"
              }</div>
            </div>`
          )
          .join("");

        const busyCards = showBusy
          ? busy
              .map(
                (r) => `
              <div class="addu-ct-room-card addu-ct-room-card--busy">
                <div class="addu-ct-room-name">${esc(r.room)} <span class="addu-ct-chip addu-ct-chip--busy">Occupied</span></div>
                <div class="addu-ct-room-meta">${esc(r.bldgName)}</div>
                <div class="addu-ct-room-meta">${esc(r.conflict.subject)} (${esc(fmtMins(r.conflict.startMins))}\u2013${esc(
                  fmtMins(r.conflict.endMins)
                )})</div>
              </div>`
              )
              .join("")
          : "";

        resWrap.innerHTML = `
          <div class="addu-ct-summary">${free.length} vacant \u00b7 ${busy.length} occupied \u00b7 ${esc(
          DAY_LABELS[day]
        )} ${esc(fmtMins(startMins))}\u2013${esc(fmtMins(endMins))}</div>
          ${
            free.length || busyCards
              ? `<div class="addu-ct-room-grid">${freeCards}${busyCards}</div>`
              : `<div class="addu-ct-empty">No vacant rooms match.</div>`
          }`;
      };

      $("#ct-bldg").addEventListener("change", () => {
        roomFilters.bldg = $("#ct-bldg").value;
        renderFloorOptions();
      });
      ["#ct-day", "#ct-start", "#ct-end", "#ct-bldg", "#ct-floor", "#ct-search", "#ct-show-busy"].forEach((sel) => {
        $(sel).addEventListener("input", updateRooms);
        $(sel).addEventListener("change", updateRooms);
      });
      renderFloorOptions();
      updateRooms();
    }

    function renderHangoutTab() {
      body.innerHTML = `
        <div class="addu-ct-share-box">
          <div class="addu-ct-share-copy">
            <span class="addu-ct-eyebrow">YOUR SCHEDULE</span>
            <strong>Share your free time</strong>
            <div class="addu-tf-muted">${
              mySessions.length
                ? "Send this code to friends. It stays on your device and contains no account details."
                : "Scan your SIS schedule first to include your class times."
            }</div>
          </div>
          <input id="ct-my-code" class="addu-ct-input addu-ct-code-input" readonly value="${escAttr(myCode)}" aria-label="Your share code" />
          <button type="button" id="ct-copy-code" class="addu-tf-btn addu-tf-btn--primary">Copy code</button>
        </div>
        <div id="ct-hangout-status" class="addu-ct-status" role="status" aria-live="polite"></div>

        <div class="addu-ct-section-head addu-ct-section-head--compact">
          <div><span class="addu-ct-eyebrow">BUILD YOUR GROUP</span><h4>Add friends</h4>
            <p>Use a share code, pick classes, or enter a section.</p></div>
        </div>
        <div class="addu-ct-hangout-layout">
          <div>
            <div class="addu-ct-subcard">
              <strong>Share code</strong>
              <div class="addu-ct-stack">
                <input id="ct-friend-code" class="addu-ct-input" placeholder="Paste ADDU1:\u2026 code" autocomplete="off" />
                <button type="button" id="ct-add-code" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">Add</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong>Pick classes</strong>
              <div class="addu-ct-stack">
                <input id="ct-lookup-q" class="addu-ct-input" placeholder="Class code, subject or professor" autocomplete="off" />
                <div id="ct-lookup-results" class="addu-ct-results"></div>
                <div id="ct-lookup-picked" class="addu-ct-picked"></div>
                <input id="ct-lookup-name" class="addu-ct-input" placeholder="Friend's name (optional)" autocomplete="off" />
                <button type="button" id="ct-lookup-create" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">Add friend</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong>Use a section</strong>
              <div class="addu-ct-stack">
                <input id="ct-friend-name" class="addu-ct-input" placeholder="Friend's name (optional)" autocomplete="off" />
                <input id="ct-friend-sec" class="addu-ct-input" placeholder="Section (e.g. ComSc 1-A)" autocomplete="off" />
                <button type="button" id="ct-add-sec" class="addu-tf-btn addu-tf-btn--primary addu-ct-block">Add section</button>
              </div>
            </div>

            <div class="addu-ct-subcard">
              <strong id="ct-group-title">Your group</strong>
              <div class="addu-ct-participants" id="ct-part-list"></div>
            </div>
          </div>

          <div>
            <div class="addu-ct-section-head addu-ct-section-head--compact">
              <div><span class="addu-ct-eyebrow">BEST OVERLAPS</span><h4>Shared free time</h4>
                <p>Open windows of 30 minutes or longer.</p></div>
            </div>
            <div class="addu-ct-gaps-grid" id="ct-gaps-grid"></div>
          </div>
        </div>
      `;

      const status = (msg, kind) => setStatus($("#ct-hangout-status"), msg, kind);

      const addParticipant = (name, sessions) => {
        participants.push({ id: `p${nextPid++}`, name: clean(name).slice(0, 40) || "Friend", sessions });
        refreshHangout();
      };

      $("#ct-copy-code").onclick = async () => {
        try {
          await navigator.clipboard.writeText(myCode);
          status("Code copied.", "ok");
        } catch {
          const input = $("#ct-my-code");
          input.focus();
          input.select();
          status("Copy blocked. Press Ctrl+C.", "warn");
        }
      };

      $("#ct-add-code").onclick = () => {
        try {
          const decoded = decodeShareCode($("#ct-friend-code").value);
          addParticipant(decoded.name, decoded.sessions);
          $("#ct-friend-code").value = "";
          status(`Added ${decoded.name} (${decoded.sessions.length} sessions).`, "ok");
        } catch (err) {
          status(err?.message || "Invalid ADDU1 share code.", "err");
        }
      };

      const renderPicked = () => {
        $("#ct-lookup-picked").innerHTML = lookupPicked.length
          ? lookupPicked
              .map(
                (o, i) => `<span class="addu-ct-pick-chip">${esc(o.subject)} <span class="addu-tf-muted">${esc(
                  o.code
                )}</span><button type="button" data-unpick="${i}" aria-label="Remove ${escAttr(o.subject)}">\u2715</button></span>`
              )
              .join("")
          : `<span class="addu-tf-muted">No classes picked yet.</span>`;

        $("#ct-lookup-picked")
          .querySelectorAll("[data-unpick]")
          .forEach((btn) => {
            btn.onclick = () => {
              lookupPicked.splice(Number(btn.dataset.unpick), 1);
              renderPicked();
            };
          });
        $("#ct-lookup-create").textContent = lookupPicked.length ? `Add friend (${lookupPicked.length})` : "Add friend";
      };

      const renderLookup = () => {
        const q = $("#ct-lookup-q").value;
        const wrap = $("#ct-lookup-results");
        lookupResults = searchOfferings(offerings, q, 8);

        if (clean(q).length < 2) {
          wrap.innerHTML = "";
          return;
        }
        if (!lookupResults.length) {
          wrap.innerHTML = `<div class="addu-ct-empty addu-ct-empty--tight">No matches for \u201c${esc(clean(q))}\u201d.</div>`;
          return;
        }

        wrap.innerHTML = lookupResults
          .map(
            (o, i) => `
            <div class="addu-ct-result">
              <div class="addu-ct-result-main">
                <strong>${esc(o.subject)}</strong> <span class="addu-tf-muted">${esc(o.code)}</span>
                <div class="addu-tf-muted">${esc(o.description)}</div>
                <div class="addu-tf-muted">${esc(o.teacher || "TBA")} \u00b7 ${esc(stripStars(o.schedule))}</div>
              </div>
              <button type="button" class="addu-tf-btn addu-tf-btn--xs" data-pick="${i}">+ Add</button>
            </div>`
          )
          .join("");

        wrap.querySelectorAll("[data-pick]").forEach((btn) => {
          btn.onclick = () => {
            const o = lookupResults[Number(btn.dataset.pick)];
            if (!o) return;
            if (lookupPicked.length >= MAX_FRIEND_CLASSES) {
              status(`Max ${MAX_FRIEND_CLASSES} classes per friend.`, "warn");
              return;
            }
            if (lookupPicked.some((p) => p.code === o.code && p.subject === o.subject && p.schedule === o.schedule)) {
              status(`${o.subject} is already picked.`, "warn");
              return;
            }
            lookupPicked.push(o);
            renderPicked();
          };
        });
      };

      let lookupTimer = null;
      $("#ct-lookup-q").addEventListener("input", () => {
        clearTimeout(lookupTimer);
        lookupTimer = setTimeout(renderLookup, 150);
      });

      $("#ct-lookup-create").onclick = () => {
        if (!lookupPicked.length) {
          status("Pick a class first.", "warn");
          return;
        }
        const sessions = gridSessions(lookupPicked.flatMap(slotsOf));
        if (!sessions.length) {
          status("Those classes have no schedule yet.", "err");
          return;
        }
        const name = clean($("#ct-lookup-name").value) || `Friend (${lookupPicked.map((o) => o.subject).join(", ")})`;
        addParticipant(name, sessions);
        lookupPicked.length = 0;
        $("#ct-lookup-name").value = "";
        $("#ct-lookup-q").value = "";
        $("#ct-lookup-results").innerHTML = "";
        renderPicked();
        status(`Added ${name.slice(0, 40)} with ${sessions.length} sessions.`, "ok");
      };

      $("#ct-add-sec").onclick = () => {
        const secQuery = normKey($("#ct-friend-sec").value);
        if (!secQuery) {
          status("Enter a section first.", "warn");
          return;
        }
        const matched = offerings.filter((o) =>
          String(o.sections || "")
            .split(/[,;]/)
            .some((s) => normKey(s) === secQuery)
        );
        if (!matched.length) {
          status(`No classes found for section \u201c${clean($("#ct-friend-sec").value)}\u201d.`, "err");
          return;
        }
        const friendName = clean($("#ct-friend-name").value) || clean($("#ct-friend-sec").value).toUpperCase();
        const sessions = gridSessions(matched.flatMap(slotsOf));
        addParticipant(friendName, sessions);
        $("#ct-friend-sec").value = "";
        status(`Added ${friendName.slice(0, 40)} (${matched.length} classes, ${sessions.length} sessions).`, "ok");
      };

      function refreshHangout() {
        $("#ct-group-title").textContent = `Group (${participants.length})`;

        const listEl = $("#ct-part-list");
        listEl.innerHTML = participants
          .map(
            (p) => `
            <div class="addu-ct-person-row">
              <span><b>${esc(p.name)}</b> <span class="addu-tf-muted">(${p.sessions.length} slots)</span></span>
              ${
                p.locked
                  ? ""
                  : `<button type="button" class="addu-ct-remove" data-rm="${escAttr(p.id)}" aria-label="Remove ${escAttr(
                      p.name
                    )}">\u2715</button>`
              }
            </div>`
          )
          .join("");

        listEl.querySelectorAll("[data-rm]").forEach((btn) => {
          btn.onclick = () => {
            const idx = participants.findIndex((p) => p.id === btn.dataset.rm);
            if (idx !== -1) participants.splice(idx, 1);
            refreshHangout();
          };
        });

        const gapsByDay = computeCommonGaps(participants);
        $("#ct-gaps-grid").innerHTML = DAYS.map((d) => {
          const gaps = gapsByDay[d] || [];
          const pills = gaps.length
            ? gaps
                .map((g) => {
                  const sample = roomIdx.rooms.length
                    ? queryRooms(roomIdx.rooms, { day: d, startMins: g.startMins, endMins: g.endMins })
                        .free.slice(0, 3)
                        .map((r) => r.room)
                        .join(", ")
                    : "";
                  return `
                    <div class="addu-ct-gap-pill">
                      <b>${esc(fmtMins(g.startMins))} \u2013 ${esc(fmtMins(g.endMins))}</b> (${g.duration}m)
                      ${sample ? `<div class="addu-ct-gap-open">Open: ${esc(sample)}</div>` : ""}
                    </div>`;
                })
                .join("")
            : `<div class="addu-ct-none">None</div>`;

          return `
            <div class="addu-ct-day-card">
              <div class="addu-ct-day-head">${esc(DAY_LABELS[d])}</div>
              <div class="addu-ct-day-list">${pills}</div>
            </div>`;
        }).join("");
      }

      renderPicked();
      refreshHangout();
    }

    tabs.forEach((t) => (t.disabled = true));
    body.innerHTML = `<div class="addu-ct-empty" role="status">Loading\u2026</div>`;
    try {
      await loadCatalogState();
      if (!overlay.isConnected) return;
      setActiveTab("rooms");
      tabs.forEach((t) => (t.disabled = false));
    } catch (err) {
      console.error("[AdDU Campus Tools] Open failed:", err);
      body.innerHTML = `<div class="addu-ct-status is-err" role="alert">Couldn't load room data: ${esc(err?.message || err)}. Reload the page.</div>`;
    }
  }

  AC.CampusTools = { openModal };
})();
