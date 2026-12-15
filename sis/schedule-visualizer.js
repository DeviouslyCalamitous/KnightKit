(() => {
  "use strict";

  const { Storage, Utils, ExtensionTheme } = window.AdduCompanion;
  const { clean, escapeHtml: esc, escapeAttr: escAttr } = Utils;

  const GRID_DAYS = [
    { code: "M", name: "Monday", short: "MON" },
    { code: "T", name: "Tuesday", short: "TUE" },
    { code: "W", name: "Wednesday", short: "WED" },
    { code: "Th", name: "Thursday", short: "THU" },
    { code: "F", name: "Friday", short: "FRI" },
    { code: "Sa", name: "Saturday", short: "SAT" },
  ];
  const SUNDAY = { code: "Su", name: "Sunday", short: "SUN" };
  const ALL_DAYS = [...GRID_DAYS, SUNDAY];
  const DAY_BY_CODE = Object.fromEntries(ALL_DAYS.map((d) => [d.code, d]));

  const MANILA_OFFSET_MS = 8 * 3600 * 1000;
  const SEMESTER_WEEKS = 18;

  const LOCKSCREEN_DESIGNS = [
    { id: "cards", label: "1. Classic Day Cards", short: "Cards" },
    { id: "twocol", label: "2. Compact 2-Column Grid", short: "Grid" },
    { id: "timeline", label: "3. Minimalist Timeline", short: "Timeline" },
    { id: "glass", label: "4. Frosted Glass Panels", short: "Glass" },
    { id: "matrix", label: "5. Visual Time-Block Matrix", short: "Matrix" },
  ];

  const DEVICES = { phone: "Phone", tablet: "iPad / Tablet", desktop: "Desktop" };
  const FORMATS = [
    ["iphone", "phone", "iPhone", 1170, 2532],
    ["iphone_max", "phone", "Large iPhone", 1290, 2796],
    ["android", "phone", "Android", 1080, 2400],
    ["ipad_portrait", "tablet", "Portrait", 2048, 2732],
    ["ipad_landscape", "tablet", "Landscape", 2732, 2048],
    ["fhd", "desktop", "Full HD", 1920, 1080],
    ["qhd", "desktop", "QHD", 2560, 1440],
    ["uhd", "desktop", "4K", 3840, 2160],
    ["laptop", "desktop", "Laptop 16:10", 2560, 1600],
  ].map(([id, device, name, w, h]) => ({ id, device, w, h, label: `${name} (${w} \u00d7 ${h})` }));

  // Layout happens in logical units, then scales to the export size.
  // tops/bottom keep clear of lockscreen clocks, docks and taskbars.
  function getLayout({ device, w, h }) {
    if (device === "phone") return { scale: w / 1170, marginX: 68, tops: [700, 670, 640], bottom: 290, cols: 1, gridCols: 2 };
    if (device === "desktop") {
      const scale = h / 1440;
      return { scale, marginX: Math.round((w / scale) * 0.13), tops: [150], bottom: 110, cols: 3, gridCols: 3 };
    }
    if (w > h) return { scale: h / 1536, marginX: 150, tops: [350], bottom: 110, cols: 3, gridCols: 3 };
    return { scale: w / 1536, marginX: 96, tops: [520], bottom: 160, cols: 2, gridCols: 2 };
  }

  const LOCKSCREEN_PALETTES = [
    { id: "match_theme", label: "0. Match Extension Theme" },
    {
      id: "ateneo_blue",
      label: "1. Ateneo Royal Blue",
      bgTop: "#040f22",
      bgBottom: "#11213c",
      cardBg: "rgba(27, 43, 71, 0.86)",
      cardBorder: "rgba(81, 191, 238, 0.28)",
      accent: "#51bfee",
      accentText: "#021620",
      textPrimary: "#ebeff4",
      textSecondary: "#bfc8d6",
      textMuted: "#7bd0f9",
      isDark: true,
    },
    {
      id: "midnight_oled",
      label: "2. Midnight OLED Black",
      bgTop: "#000000",
      bgBottom: "#0c0f17",
      cardBg: "rgba(25, 29, 38, 0.86)",
      cardBorder: "rgba(110, 189, 243, 0.24)",
      accent: "#6ebdf3",
      accentText: "#041622",
      textPrimary: "#eceef4",
      textSecondary: "#c0c7d6",
      textMuted: "#86cdff",
      isDark: true,
    },
    {
      id: "emerald_gold",
      label: "3. Deep Emerald & Gold",
      bgTop: "#01140d",
      bgBottom: "#09281f",
      cardBg: "rgba(20, 50, 40, 0.86)",
      cardBorder: "rgba(235, 189, 87, 0.28)",
      accent: "#ebbd57",
      accentText: "#1b1202",
      textPrimary: "#eaf0ee",
      textSecondary: "#baccc5",
      textMuted: "#7dd9ba",
      isDark: true,
    },
    {
      id: "jesuit_crimson",
      label: "4. Jesuit Crimson & Slate",
      bgTop: "#1c080c",
      bgBottom: "#34181d",
      cardBg: "rgba(63, 34, 38, 0.86)",
      cardBorder: "rgba(243, 144, 152, 0.28)",
      accent: "#f39098",
      accentText: "#210d0f",
      textPrimary: "#f4eced",
      textSecondary: "#d5c2c4",
      textMuted: "#fea9af",
      isDark: true,
    },
    {
      id: "clean_light",
      label: "5. Clean Light Minimal",
      bgTop: "#f4f7fb",
      bgBottom: "#e0e7f0",
      cardBg: "rgba(252, 254, 255, 0.9)",
      cardBorder: "rgba(15, 26, 41, 0.14)",
      accent: "#244d9e",
      accentText: "#ffffff",
      textPrimary: "#101b2b",
      textSecondary: "#414e60",
      textMuted: "#244d9e",
      isDark: false,
    },
    {
      id: "amethyst_dusk",
      label: "6. Royal Amethyst Dusk",
      bgTop: "#130a1f",
      bgBottom: "#261b38",
      cardBg: "rgba(48, 37, 67, 0.86)",
      cardBorder: "rgba(200, 165, 240, 0.28)",
      accent: "#c8a5f0",
      accentText: "#170f20",
      textPrimary: "#efedf3",
      textSecondary: "#c9c4d4",
      textMuted: "#d3b4f9",
      isDark: true,
    },
  ];

  // OKLCH hue angles, evenly spaced and ordered so consecutive courses are far apart.
  const COURSE_HUES = [255, 39, 147, 327, 75, 183, 3, 291, 111, 219];

  const nonEmpty = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => clean(v)));

  function expandSessions(classes) {
    const sessions = [];
    const colorByCode = new Map();

    for (const cls of classes || []) {
      const code = clean(cls.subject || cls.code) || "SUBJ";
      if (!colorByCode.has(code)) colorByCode.set(code, colorByCode.size);
      const colorIndex = colorByCode.get(code);

      const slots =
        Array.isArray(cls.slots) && cls.slots.length
          ? cls.slots
          : Utils.parseScheduleSlots(cls.schedule || cls.time || "");

      const rawInstructor = clean(cls.instructor || cls.teacher);
      const instructor = /^TBA/i.test(rawInstructor) ? "" : rawInstructor;

      for (const s of slots) {
        const day = DAY_BY_CODE[s.day];
        if (!day || !Number.isFinite(s.startMins) || !Number.isFinite(s.endMins)) continue;
        const room = clean(s.room);

        sessions.push({
          code,
          description: clean(cls.description || cls.title),
          instructor,
          room: /^TBA$/i.test(room) ? "" : room,
          dayCode: day.code,
          day: day.name,
          startMin: s.startMins,
          endMin: s.endMins,
          timeLabel: s.timeLabel || `${Utils.formatMins(s.startMins)}\u2013${Utils.formatMins(s.endMins)}`,
          colorIndex,
        });
      }
    }

    return sessions;
  }

  function parseCssColorToRgb(colorStr) {
    if (!colorStr) return null;
    const s = String(colorStr).trim();
    if (s.startsWith("#")) {
      let hex = s.slice(1);
      if (hex.length === 3) {
        hex = hex
          .split("")
          .map((c) => c + c)
          .join("");
      }
      if (hex.length >= 6) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
        };
      }
    }
    const rgbMatch = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgbMatch) {
      return { r: +rgbMatch[1], g: +rgbMatch[2], b: +rgbMatch[3] };
    }
    return null;
  }

  function getRelativeLuminance(rgb) {
    if (!rgb) return 0.1;
    const toLinear = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  }

  function contrastRatio(colorA, colorB) {
    const la = getRelativeLuminance(parseCssColorToRgb(colorA));
    const lb = getRelativeLuminance(parseCssColorToRgb(colorB));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function readableOn(bg, preferred) {
    if (!parseCssColorToRgb(bg) || !parseCssColorToRgb(preferred)) return preferred;
    if (contrastRatio(preferred, bg) >= 4.5) return preferred;
    return contrastRatio("#0b1220", bg) >= contrastRatio("#ffffff", bg) ? "#0b1220" : "#ffffff";
  }

  function getActiveExtensionThemeInfo() {
    let id = "light";
    let tokens = {};
    let isDark = false;
    try {
      id = ExtensionTheme?.getTheme?.() || "light";
      tokens = ExtensionTheme?.getTokens?.(id) || {};
      isDark = Boolean(ExtensionTheme?.isDark?.(id));
    } catch {}

    const rootStyle = getComputedStyle(document.documentElement);
    const pick = (name, fallbackLight, fallbackDark) =>
      clean(tokens[name]) ||
      clean(rootStyle.getPropertyValue(name)) ||
      (isDark ? fallbackDark : fallbackLight);

    const info = {
      themeAttr: id,
      isDark,
      header: pick("--ext-header", "#002855", "#050b15"),
      bg: pick("--ext-bg", "#fcfeff", "#0e1725"),
      surface: pick("--ext-surface", "#f2f6fa", "#182231"),
      surfaceHover: pick("--ext-surface-hover", "#e6ecf2", "#232e3e"),
      border: pick("--ext-border", "#c8d2dd", "#303b4c"),
      text: pick("--ext-text", "#0f1a29", "#e5eaf2"),
      muted: pick("--ext-muted", "#414f61", "#afbbcc"),
      highlight: pick("--ext-highlight", "#00527b", "#5bc4fc"),
    };

    if (!ExtensionTheme?.isDark) {
      info.isDark = getRelativeLuminance(parseCssColorToRgb(info.bg)) < 0.45;
    }
    return info;
  }

  function getCourseBlockColors(colorIndex, themeInfo) {
    const hue = COURSE_HUES[colorIndex % COURSE_HUES.length];
    if (!themeInfo.isDark) {
      return {
        bg: `oklch(0.955 0.03 ${hue})`,
        border: `oklch(0.52 0.13 ${hue})`,
        outline: `oklch(0.85 0.06 ${hue})`,
        title: `oklch(0.35 0.1 ${hue})`,
        sub: `oklch(0.42 0.05 ${hue})`,
      };
    }
    return {
      bg: `color-mix(in oklab, oklch(0.65 0.12 ${hue}) 20%, ${themeInfo.surface})`,
      border: `oklch(0.76 0.12 ${hue})`,
      outline: `color-mix(in oklab, oklch(0.68 0.12 ${hue}) 34%, ${themeInfo.border})`,
      title: `oklch(0.87 0.07 ${hue})`,
      sub: themeInfo.text,
    };
  }

  function resolveLockscreenPaletteRaw(paletteId, themeInfo) {
    if (paletteId !== "match_theme") {
      return LOCKSCREEN_PALETTES.find((p) => p.id === paletteId) || LOCKSCREEN_PALETTES[1];
    }

    const bgRgb = parseCssColorToRgb(themeInfo.bg) || { r: 14, g: 23, b: 37 };
    const cardRgb = parseCssColorToRgb(themeInfo.isDark ? themeInfo.surface : themeInfo.bg) || bgRgb;
    const hiRgb = parseCssColorToRgb(themeInfo.highlight) || { r: 91, g: 196, b: 252 };

    const cardAlpha = themeInfo.isDark ? 0.86 : 0.92;
    const borderAlpha = themeInfo.isDark ? 0.34 : 0.22;

    return {
      id: "match_theme",
      isDark: themeInfo.isDark,
      bgTop: themeInfo.isDark ? themeInfo.header : themeInfo.surface,
      bgBottom: themeInfo.isDark ? themeInfo.bg : themeInfo.surfaceHover,
      cardBg: `rgba(${cardRgb.r}, ${cardRgb.g}, ${cardRgb.b}, ${cardAlpha})`,
      cardBorder: `rgba(${hiRgb.r}, ${hiRgb.g}, ${hiRgb.b}, ${borderAlpha})`,
      accent: themeInfo.highlight,
      accentText: themeInfo.isDark ? `rgb(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b})` : "#ffffff",
      textPrimary: themeInfo.text,
      textSecondary: themeInfo.muted,
      textMuted: themeInfo.highlight,
    };
  }

  function resolveLockscreenPalette(paletteId, themeInfo) {
    const pal = resolveLockscreenPaletteRaw(paletteId, themeInfo);
    return { ...pal, accentText: readableOn(pal.accent, pal.accentText) };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    roundRectPath(ctx, x, y, w, h, r);
  }

  function drawCard(ctx, pal, x, y, w, h, r, opts = {}) {
    const glass = Boolean(opts.glass);
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));

    ctx.save();
    ctx.beginPath();
    ctx.rect(-100, -100, 100000, 100000);
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.clip("evenodd");
    ctx.shadowColor = pal.isDark ? "rgba(0, 0, 0, 0.38)" : "rgba(10, 22, 40, 0.14)";
    ctx.shadowBlur = glass ? 34 : 24;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = "#000000";
    ctx.fill();
    ctx.restore();

    roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = pal.cardBorder;
    ctx.lineWidth = glass ? 2.5 : 1.8;
    ctx.stroke();

    ctx.strokeStyle = pal.isDark
      ? glass ? "rgba(255, 255, 255, 0.18)" : "rgba(255, 255, 255, 0.08)"
      : "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + radius, y + 1.5);
    ctx.lineTo(x + w - radius, y + 1.5);
    ctx.stroke();
  }

  function truncateCanvasText(ctx, text, maxWidth) {
    if (!text) return "";
    if (ctx.measureText(text).width <= maxWidth) return text;
    let str = text;
    while (str.length > 1 && ctx.measureText(`${str}\u2026`).width > maxWidth) {
      str = str.slice(0, -1);
    }
    return `${str}\u2026`;
  }

  const NOM = { row: 54, head: 62, pad: 14, gap: 22 };
  const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  const SAFE = { headerH: 132 };

  function planStack(groups, byDay, bottomLimit, tops, rowH) {
    const tallest = Math.max(
      ...groups.map(
        (days) =>
          days.reduce((sum, d) => sum + NOM.head + Math.max(1, (byDay.get(d.code) || []).length) * rowH + NOM.pad, 0) +
          NOM.gap * (days.length - 1)
      )
    );

    let plan;
    for (const topStart of tops) {
      const bodyTop = topStart + SAFE.headerH;
      const k = Math.min(1, (bottomLimit - bodyTop) / tallest);
      plan = { topStart, bodyTop, k: Math.max(0.4, k) };
      if (k >= 0.62) break;
    }
    return plan;
  }

  function renderLockscreenCanvas(canvas, scheduleData, sessions, options) {
    const format = FORMATS.find((f) => f.id === options.formatId) || FORMATS[0];
    const layout = getLayout(format);
    canvas.width = format.w;
    canvas.height = format.h;
    const W = format.w / layout.scale;
    const H = format.h / layout.scale;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(layout.scale, 0, 0, layout.scale, 0, 0);

    const themeInfo = getActiveExtensionThemeInfo();
    const pal = resolveLockscreenPalette(options.paletteId, themeInfo);

    const grad = ctx.createLinearGradient(0, 0, W * 0.35, H);
    grad.addColorStop(0, pal.bgTop);
    grad.addColorStop(1, pal.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(W * 0.85, H * 0.16, 20, W * 0.85, H * 0.16, 480);
    glow1.addColorStop(0, pal.cardBorder);
    glow1.addColorStop(1, "transparent");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    if (options.designId === "glass") {
      const glow2 = ctx.createRadialGradient(W * 0.15, H * 0.68, 20, W * 0.15, H * 0.68, 520);
      glow2.addColorStop(0, pal.cardBorder);
      glow2.addColorStop(1, "transparent");
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, W, H);
    }

    const { marginX, tops } = layout;
    const contentW = W - marginX * 2;
    const bottomLimit = H - layout.bottom;

    const activeDays = ALL_DAYS.filter((d) => sessions.some((s) => s.dayCode === d.code));
    const daysToDraw = activeDays.length ? activeDays : GRID_DAYS.slice(0, 5);

    const byDay = new Map();
    for (const d of daysToDraw) {
      byDay.set(
        d.code,
        sessions
          .filter((s) => s.dayCode === d.code)
          .sort((a, b) => a.startMin - b.startMin || a.code.localeCompare(b.code))
      );
    }

    const isStack = !["matrix", "twocol"].includes(options.designId);
    const colCount = Math.min(layout.cols, daysToDraw.length);
    const perCol = Math.ceil(daysToDraw.length / colCount);
    const groups = Array.from({ length: colCount }, (_, i) => daysToDraw.slice(i * perCol, (i + 1) * perCol)).filter(
      (g) => g.length
    );
    const colW = (contentW - NOM.gap * (groups.length - 1)) / groups.length;
    const narrow = colW < 820;
    const rowNom = narrow ? 86 : NOM.row;
    const stackPlan = isStack ? planStack(groups, byDay, bottomLimit, tops, rowNom) : null;
    const topStart = isStack ? stackPlan.topStart : sessions.length > 16 ? tops[tops.length - 1] : tops[0];
    const bodyTop = topStart + SAFE.headerH;
    const availH = bottomLimit - bodyTop;

    const setTracking = (px) => {
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${px}px`;
    };

    setTracking(4);
    ctx.fillStyle = pal.textMuted;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText("ATENEO DE DAVAO UNIVERSITY", marginX, topStart);
    setTracking(0);

    const courseName = clean(scheduleData?.course);
    const termName = clean(scheduleData?.term);
    ctx.fillStyle = pal.textPrimary;
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText(
      truncateCanvasText(ctx, courseName || termName || "Weekly Class Schedule", contentW),
      marginX,
      topStart + 58
    );
    if (courseName && termName) {
      ctx.fillStyle = pal.textSecondary;
      ctx.font = `600 28px ${FONT}`;
      ctx.fillText(truncateCanvasText(ctx, termName, contentW), marginX, topStart + 98);
    }

    ctx.save();
    setTracking(5);
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = pal.textSecondary;
    ctx.font = `700 21px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("KNIGHTKIT  \u00b7  ADDU SCHEDULE", W / 2, H - layout.bottom + 46);
    ctx.restore();

    if (!sessions.length) {
      ctx.fillStyle = pal.textSecondary;
      ctx.font = `600 30px ${FONT}`;
      ctx.fillText("No scheduled classes found yet.", marginX, bodyTop + 40);
      return;
    }

    if (options.designId === "matrix") {
      const matrixDays = ALL_DAYS.filter((d, i) => i < 5 || sessions.some((s) => s.dayCode === d.code));
      const timeColW = 105;
      const gridX = marginX + timeColW;
      const gridW = contentW - timeColW;
      const colW = gridW / matrixDays.length;

      const minHour = Math.max(6, Math.floor(Math.min(...sessions.map((s) => s.startMin)) / 60));
      const maxHour = Math.min(23, Math.ceil(Math.max(...sessions.map((s) => s.endMin)) / 60));
      const totalHours = Math.max(6, maxHour - minHour);
      const headerH = 54;
      const gridTop = bodyTop + headerH;
      const gridH = availH - headerH;
      const hourH = gridH / totalHours;

      drawCard(ctx, pal, marginX, bodyTop, contentW, availH, 26);

      ctx.font = `800 24px ${FONT}`;
      ctx.textAlign = "center";
      matrixDays.forEach((d, idx) => {
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(d.short, gridX + idx * colW + colW / 2, bodyTop + 36);
      });
      ctx.textAlign = "left";

      ctx.font = `600 20px ${FONT}`;
      for (let h = 0; h <= totalHours; h++) {
        const y = gridTop + h * hourH;
        ctx.strokeStyle = pal.cardBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(marginX + 14, y);
        ctx.lineTo(marginX + contentW - 14, y);
        ctx.stroke();

        if (h < totalHours) {
          const dispH = minHour + h;
          const label = dispH === 12 ? "12P" : dispH > 12 ? `${dispH - 12}P` : `${dispH}A`;
          ctx.fillStyle = pal.textSecondary;
          ctx.fillText(label, marginX + 20, y + 26);
        }
      }

      for (let c = 0; c <= matrixDays.length; c++) {
        const x = gridX + c * colW;
        ctx.strokeStyle = pal.cardBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, bodyTop + 12);
        ctx.lineTo(x, bodyTop + availH - 12);
        ctx.stroke();
      }

      for (const s of sessions) {
        const dIdx = matrixDays.findIndex((d) => d.code === s.dayCode);
        if (dIdx === -1) continue;
        const bx = gridX + dIdx * colW + 6;
        const by = gridTop + (s.startMin / 60 - minHour) * hourH + 3;
        const bw = colW - 12;
        const bh = Math.max(36, ((s.endMin - s.startMin) / 60) * hourH - 6);

        roundRect(ctx, bx, by, bw, bh, 14);
        ctx.fillStyle = pal.accent;
        ctx.fill();

        ctx.fillStyle = pal.accentText;
        ctx.font = `800 22px ${FONT}`;
        ctx.fillText(truncateCanvasText(ctx, s.code, bw - 14), bx + 8, by + 27);

        if (options.showRoom && s.room && bh >= 58) {
          ctx.font = `700 19px ${FONT}`;
          ctx.fillText(truncateCanvasText(ctx, s.room, bw - 14), bx + 8, by + 51);
        }
      }
      return;
    }

    if (options.designId === "twocol") {
      const cols = layout.gridCols;
      const gap = 24;
      const colW = (contentW - gap) / cols;
      const rowsCount = Math.ceil(daysToDraw.length / cols);
      const rowH = Math.min(540, (availH - gap * (rowsCount - 1)) / rowsCount);

      daysToDraw.forEach((day, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = marginX + col * (colW + gap);
        const y = bodyTop + row * (rowH + gap);
        const list = byDay.get(day.code) || [];

        drawCard(ctx, pal, x, y, colW, rowH, 24);

        ctx.fillStyle = pal.textMuted;
        ctx.font = `800 25px ${FONT}`;
        ctx.fillText(day.name.toUpperCase(), x + 26, y + 44);

        ctx.fillStyle = pal.textSecondary;
        ctx.font = `600 19px ${FONT}`;
        ctx.textAlign = "right";
        ctx.fillText(`${list.length} ${list.length === 1 ? "CLASS" : "CLASSES"}`, x + colW - 26, y + 44);
        ctx.textAlign = "left";

        const spacing = Math.min(82, (rowH - 94) / Math.max(list.length, 1));
        const compact = spacing < 56;
        const f = Math.max(0.55, Math.min(1, spacing / (compact ? 44 : 82)));

        list.forEach((s, i) => {
          const iy = y + 84 + i * spacing;

          ctx.fillStyle = pal.textPrimary;
          ctx.font = `800 ${Math.round(25 * f)}px ${FONT}`;
          ctx.fillText(s.code, x + 26, iy);

          if (compact) {
            ctx.fillStyle = pal.textSecondary;
            ctx.font = `500 ${Math.round(20 * f)}px ${FONT}`;
            ctx.fillText(s.timeLabel, x + 26 + Math.round(170 * f), iy);
          }

          if (options.showRoom && s.room) {
            const badgeW = Math.round(98 * f);
            const badgeH = Math.round(30 * f);
            roundRect(ctx, x + colW - badgeW - 22, iy - Math.round(22 * f), badgeW, badgeH, badgeH / 2);
            ctx.fillStyle = pal.accent;
            ctx.fill();
            ctx.fillStyle = pal.accentText;
            ctx.font = `800 ${Math.round(18 * f)}px ${FONT}`;
            ctx.textAlign = "center";
            ctx.fillText(
              truncateCanvasText(ctx, s.room, badgeW - 10),
              x + colW - badgeW / 2 - 22,
              iy - Math.round(f)
            );
            ctx.textAlign = "left";
          }

          if (!compact) {
            ctx.fillStyle = pal.textSecondary;
            ctx.font = `500 ${Math.round(20 * f)}px ${FONT}`;
            const subText =
              options.showInstructor && s.instructor ? `${s.timeLabel} \u00b7 ${s.instructor}` : s.timeLabel;
            ctx.fillText(truncateCanvasText(ctx, subText, colW - 52), x + 26, iy + Math.round(26 * f));
          }
        });
      });
      return;
    }

    const k = stackPlan.k;
    const px = (n) => n * k;
    const fs = (n) => `${Math.max(13, Math.round(n * k))}px`;
    const isTimeline = options.designId === "timeline";
    let cursorY = stackPlan.bodyTop;
    const colX = groups.map((_, g) => marginX + g * (colW + NOM.gap));
    const placed = groups.flatMap((days, g) => days.map((day, i) => ({ day, g, first: i === 0 })));

    for (const { day, g, first } of placed) {
      if (first) cursorY = stackPlan.bodyTop;
      // Within a card, the margin and width refer to its own column.
      const marginX = colX[g];
      const contentW = colW;
      const list = byDay.get(day.code) || [];
      const cardH = px(NOM.head + Math.max(1, list.length) * rowNom + NOM.pad);

      if (isTimeline) {
        const railX = marginX + 16;
        ctx.strokeStyle = pal.cardBorder;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(railX, cursorY + px(12));
        ctx.lineTo(railX, cursorY + cardH - px(8));
        ctx.stroke();

        ctx.fillStyle = pal.accent;
        ctx.beginPath();
        ctx.arc(railX, cursorY + px(22), Math.max(5, px(9)), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pal.textMuted;
        ctx.font = `800 ${fs(28)} ${FONT}`;
        ctx.fillText(day.name.toUpperCase(), marginX + 44, cursorY + px(31));
      } else {
        drawCard(ctx, pal, marginX, cursorY, contentW, cardH, px(options.designId === "glass" ? 30 : 22), {
          glass: options.designId === "glass",
        });

        ctx.fillStyle = pal.textMuted;
        ctx.font = `800 ${fs(26)} ${FONT}`;
        ctx.fillText(day.name.toUpperCase(), marginX + 32, cursorY + px(42));
      }

      ctx.fillStyle = pal.textSecondary;
      ctx.font = `600 ${fs(20)} ${FONT}`;
      ctx.textAlign = "right";
      ctx.fillText(
        `${list.length} ${list.length === 1 ? "CLASS" : "CLASSES"}`,
        marginX + contentW - (isTimeline ? 8 : 32),
        cursorY + (isTimeline ? px(31) : px(42))
      );
      ctx.textAlign = "left";

      const leftOffset = isTimeline ? marginX + 44 : marginX + 32;
      const rightEdge = marginX + contentW - (isTimeline ? 8 : 32);
      const codeX = narrow ? leftOffset : leftOffset + px(235);
      const instrX = leftOffset + px(425);

      list.forEach((s, idx) => {
        const y = cursorY + px(NOM.head) + idx * px(rowNom) + px(14);

        ctx.fillStyle = pal.textSecondary;
        ctx.font = `500 ${fs(24)} ${FONT}`;
        if (narrow) {
          const sub = options.showInstructor && s.instructor ? `${s.timeLabel} \u00b7 ${s.instructor}` : s.timeLabel;
          ctx.fillText(truncateCanvasText(ctx, sub, rightEdge - leftOffset), leftOffset, y + px(32));
        } else ctx.fillText(s.timeLabel, leftOffset, y);

        ctx.fillStyle = pal.textPrimary;
        ctx.font = `800 ${fs(26)} ${FONT}`;
        ctx.fillText(s.code, codeX, y);

        const pillW = px(122);
        const pillH = px(34);

        if (!narrow && options.showInstructor && s.instructor) {
          ctx.fillStyle = pal.textSecondary;
          ctx.font = `500 ${fs(22)} ${FONT}`;
          const maxInstrW = rightEdge - instrX - (options.showRoom && s.room ? pillW + 16 : 10);
          if (maxInstrW > 40) {
            ctx.fillText(truncateCanvasText(ctx, s.instructor, maxInstrW), instrX, y);
          }
        }

        if (options.showRoom && s.room) {
          const pxl = rightEdge - pillW;
          const pyl = y - px(24);
          roundRect(ctx, pxl, pyl, pillW, pillH, pillH / 2);
          ctx.fillStyle = pal.accent;
          ctx.fill();
          ctx.fillStyle = pal.accentText;
          ctx.font = `800 ${fs(21)} ${FONT}`;
          ctx.textAlign = "center";
          ctx.fillText(truncateCanvasText(ctx, s.room, pillW - 12), pxl + pillW / 2, y - px(1));
          ctx.textAlign = "left";
        }
      });

      cursorY += cardH + px(NOM.gap);
    }
  }

  const ICS_DAY_BY_INDEX = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const DAY_INDEX = { Su: 0, M: 1, T: 2, W: 3, Th: 4, F: 5, Sa: 6 };
  const utf8 = new TextEncoder();

  const pad2 = (n) => String(n).padStart(2, "0");

  function icsUtc(ms) {
    const d = new Date(ms);
    return (
      `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
      `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
    );
  }

  const icsEscape = (value) =>
    String(value ?? "")
      .replace(/\r\n|\r|\n/g, "\n")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n");

  function icsFold(line) {
    if (utf8.encode(line).length <= 75) return line;
    const parts = [];
    let current = "";
    let bytes = 0;
    let limit = 75;
    for (const ch of line) {
      const b = utf8.encode(ch).length;
      if (bytes + b > limit) {
        parts.push(current);
        current = "";
        bytes = 0;
        limit = 74;
      }
      current += ch;
      bytes += b;
    }
    parts.push(current);
    return parts.join("\r\n ");
  }

  function defaultSemesterStart(nowMs = Date.now()) {
    const clock = Utils.manilaClock(nowMs);
    const [y, m, d] = clock.dateKey.split("-").map(Number);
    const shift = clock.dayIdx === 0 ? 1 : 1 - clock.dayIdx;
    const dt = new Date(Date.UTC(y, m - 1, d + shift));
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
  }

  function buildIcsContent(scheduleData, sessions, options = {}) {
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(options.startDate || "")
      ? options.startDate
      : defaultSemesterStart();
    const weeks = Math.max(1, Math.min(30, Number(options.weeks) || SEMESTER_WEEKS));
    const nowMs = options.nowMs || Date.now();
    const [y, m, d] = startDate.split("-").map(Number);
    const baseWeekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();

    const untilStr = icsUtc(Date.UTC(y, m - 1, d + weeks * 7) - MANILA_OFFSET_MS - 1000);
    const stamp = icsUtc(nowMs);
    const calName = ["KnightKit \u00b7 AdDU Class Schedule", scheduleData?.term].filter(Boolean).join(" \u2013 ");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//KnightKit//Weekly Schedule//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${icsEscape(calName)}`,
      "X-WR-TIMEZONE:Asia/Manila",
    ];

    let count = 0;
    for (const s of sessions) {
      if (!(s.dayCode in DAY_INDEX)) continue;

      const offsetDays = (DAY_INDEX[s.dayCode] - baseWeekday + 7) % 7;
      const manilaMidnightUtc = Date.UTC(y, m - 1, d + offsetDays) - MANILA_OFFSET_MS;
      const startMs = manilaMidnightUtc + s.startMin * 60000;
      const endMs = manilaMidnightUtc + s.endMin * 60000;
      if (!(endMs > startMs)) continue;

      const byDay = ICS_DAY_BY_INDEX[new Date(startMs).getUTCDay()];

      const uid = `${Utils.stableHash([s.code, s.dayCode, s.startMin, s.endMin, s.room].join("|"))}-${s.dayCode}-${s.startMin}@adducompanion`;
      const summary = s.description ? `${s.code} - ${s.description}` : s.code;
      const description = [
        s.instructor ? `Instructor: ${s.instructor}` : "",
        s.room ? `Room: ${s.room}` : "",
        scheduleData?.term ? `Term: ${scheduleData.term}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      lines.push(
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsUtc(startMs)}`,
        `DTEND:${icsUtc(endMs)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${untilStr}`,
        `SUMMARY:${icsEscape(summary)}`
      );
      if (description) lines.push(`DESCRIPTION:${icsEscape(description)}`);
      lines.push(
        `LOCATION:${icsEscape(s.room ? `AdDU ${s.room}` : "Ateneo de Davao University")}`,
        "STATUS:CONFIRMED",
        "TRANSP:OPAQUE",
        "END:VEVENT"
      );
      count++;
    }

    lines.push("END:VCALENDAR");
    return { text: lines.map(icsFold).join("\r\n") + "\r\n", count };
  }

  let activeCleanup = null;

  async function openModal(classesArg, metaArg) {
    activeCleanup?.();

    const saved = Utils.normalizeSavedSchedule(await Storage.get("addu_active_schedule", null));
    const hasArg = Array.isArray(classesArg) && classesArg.length > 0;
    const schedule =
      Utils.normalizeSavedSchedule({
        ...(saved || {}),
        meta: { ...(saved?.meta || {}), ...nonEmpty(metaArg) },
        classes: hasArg ? classesArg : saved?.classes || [],
      }) || { studentName: "", course: "", term: "", classes: [] };

    const prefs = (await Storage.get("addu_lockscreen_prefs", null)) || {};
    let lockscreenDesign = LOCKSCREEN_DESIGNS.some((d) => d.id === prefs.designId) ? prefs.designId : "cards";
    let lockscreenPalette = LOCKSCREEN_PALETTES.some((p) => p.id === prefs.paletteId)
      ? prefs.paletteId
      : "match_theme";
    let showInstructor = prefs.showInstructor !== false;
    let showRoom = prefs.showRoom !== false;
    let formatId = FORMATS.some((f) => f.id === prefs.formatId) ? prefs.formatId : "iphone";
    const currentFormat = () => FORMATS.find((f) => f.id === formatId);
    const chip = (attr, id, label, extra = "") =>
      `<button type="button" class="addu-ls-preset" data-${attr}="${escAttr(id)}" aria-pressed="false">${extra}${esc(label)}</button>`;
    const swatch = (p) =>
      `<i class="addu-ls-swatch" style="background:linear-gradient(135deg, ${p.bgTop || "var(--ext-header)"} 50%, ${p.accent || "var(--ext-highlight)"} 50%)"></i>`;

    const sessions = expandSessions(schedule.classes);
    const sundaySessions = sessions.filter((s) => s.dayCode === "Su");

    const subtitle = [schedule.studentName, schedule.course, schedule.term].filter(Boolean).join(" \u00b7 ");

    const overlay = document.createElement("div");
    overlay.id = "addu-tt-modal";
    overlay.className = "addu-tf-modal-backdrop";
    overlay.innerHTML = `
      <div class="addu-tf-modal addu-tf-modal--wide addu-tt-modal-shell" role="dialog" aria-modal="true" aria-labelledby="addu-tt-title">
        <div class="addu-tf-modal-header">
          <div>
            <h3 id="addu-tt-title">Schedule</h3>
            <p>${
              subtitle
                ? esc(subtitle)
                : "Scan your schedule first."
            }</p>
          </div>
          <button id="addu-tt-close" class="addu-tf-close-btn" aria-label="Close">\u2715</button>
        </div>

        <div class="addu-tt-tabs">
          ${chip("tab", "timetable", "Timetable")}${chip("tab", "wallpaper", "Wallpaper")}
        </div>
        <div class="addu-tt-toolbar-group addu-tt-toggles">
          <span>Show</span>
          <label class="addu-tt-check"><input type="checkbox" id="addu-ls-instr" ${showInstructor ? "checked" : ""} /> Instructor</label>
          <label class="addu-tt-check"><input type="checkbox" id="addu-ls-room" ${showRoom ? "checked" : ""} /> Room</label>
        </div>
        <div id="addu-tt-status" class="addu-tt-status" role="status" aria-live="polite"></div>

        <section data-panel="timetable">
          <div id="addu-tt-sunday"></div>
          <div class="addu-tt-grid-card" id="addu-tt-grid-wrap"></div>
          <div class="addu-tt-toolbar">
            <label class="addu-tt-control-label" title="Repeats weekly for ${SEMESTER_WEEKS} weeks.">
              <span>Semester starts</span>
              <input type="date" id="addu-ics-start" class="addu-tf-input-sm" value="${escAttr(defaultSemesterStart())}" />
            </label>
            <button id="addu-tt-ics" class="addu-tf-btn addu-tf-btn--primary">Export calendar (.ics)</button>
          </div>
        </section>

        <section class="addu-tt-workspace" data-panel="wallpaper" hidden>
          <div class="addu-ls-controls">
            <h4>Device</h4>
            <div class="addu-ls-presets">${Object.entries(DEVICES).map(([id, l]) => chip("ls-device", id, l)).join("")}</div>
            <select id="addu-ls-format" class="addu-tf-select" aria-label="Wallpaper size"></select>
            <h4>Layout</h4>
            <div class="addu-ls-presets">${LOCKSCREEN_DESIGNS.map((d) => chip("ls-design", d.id, d.short)).join("")}</div>
            <h4>Colors</h4>
            <div class="addu-ls-presets addu-ls-palettes">${LOCKSCREEN_PALETTES.map((p) => chip("ls-palette", p.id, p.label.replace(/^\d+\.\s*/, ""), swatch(p))).join("")}</div>
            <button id="addu-ls-download" class="addu-tf-btn addu-tf-btn--primary">Download PNG</button>
            <button id="addu-ls-expand" class="addu-tf-btn">Full preview</button>
          </div>
          <div class="addu-ls-preview-pane">
            <div class="addu-ls-phone-frame">
              <div class="addu-ls-phone-notch"></div>
              <div class="addu-ls-phone-clock">
                <div class="addu-ls-clock-date" id="addu-ls-clock-date"></div>
                <div class="addu-ls-clock-time" id="addu-ls-clock-time"></div>
              </div>
              <canvas id="addu-ls-preview-canvas" class="addu-ls-canvas"></canvas>
            </div>
          </div>
        </section>
      </div>
    `;
    document.body.appendChild(overlay);

    const $ = (sel) => overlay.querySelector(sel);

    const setStatus = (msg, kind = "") => {
      const el = $("#addu-tt-status");
      if (!el) return;
      el.textContent = msg;
      el.className = `addu-tt-status${kind ? ` is-${kind}` : ""}`;
    };

    const savePrefs = () =>
      Storage.set("addu_lockscreen_prefs", {
        designId: lockscreenDesign,
        paletteId: lockscreenPalette,
        formatId,
        showInstructor,
        showRoom,
      });

    const canvasOptions = () => ({
      formatId,
      designId: lockscreenDesign,
      paletteId: lockscreenPalette,
      showInstructor,
      showRoom,
    });

    if (sundaySessions.length) {
      const items = sundaySessions
        .slice()
        .sort((a, b) => a.startMin - b.startMin)
        .map(
          (s) =>
            `<span class="addu-tt-sunday-pill"><strong>${esc(s.code)}</strong> ${esc(s.timeLabel)}${
              s.room ? ` \u00b7 ${esc(s.room)}` : ""
            }</span>`
        )
        .join("");
      $("#addu-tt-sunday").innerHTML = `<div class="addu-tt-sunday-banner"><span>Sunday:</span>${items}</div>`;
    }

    const renderGrid = () => {
      const wrap = $("#addu-tt-grid-wrap");
      if (!wrap) return;

      const themeInfo = getActiveExtensionThemeInfo();
      const gridSessions = sessions.filter((s) => s.dayCode !== "Su");
      let startHour = 7;
      let endHour = 21;
      if (gridSessions.length) {
        startHour = Math.min(7, Math.floor(Math.min(...gridSessions.map((s) => s.startMin)) / 60));
        endHour = Math.min(24, Math.max(21, Math.ceil(Math.max(...gridSessions.map((s) => s.endMin)) / 60)));
      }
      const totalHours = endHour - startHour;
      const pxPerHour = 58;
      const gridHeight = totalHours * pxPerHour;

      const hourLabelsHtml = Array.from({ length: totalHours }, (_, i) => {
        const h = startHour + i;
        const label = h === 12 ? "12:00 PM" : h > 12 ? `${h - 12}:00 PM` : `${h}:00 AM`;
        return `<div class="addu-tt-time-slot" style="height:${pxPerHour}px">${label}</div>`;
      }).join("");

      const dayColumnsHtml = GRID_DAYS.map((day) => {
        const blocksHtml = gridSessions
          .filter((s) => s.dayCode === day.code)
          .map((s) => {
            const topPx = ((s.startMin - startHour * 60) / 60) * pxPerHour;
            const heightPx = Math.max(38, ((s.endMin - s.startMin) / 60) * pxPerHour - 3);
            const c = getCourseBlockColors(s.colorIndex, themeInfo);
            const style = `top:${topPx}px;height:${heightPx}px;background:${c.bg};border:1px solid ${c.outline};border-left:4px solid ${c.border};`;
            const tip = `${s.code} (${s.timeLabel})${s.room ? ` \u00b7 ${s.room}` : ""}${
              s.instructor ? ` \u00b7 ${s.instructor}` : ""
            }`;

            return `
              <div class="addu-tt-course-block" style="${escAttr(style)}" title="${escAttr(tip)}">
                <div class="addu-tt-block-top">
                  <div class="addu-tt-block-identity">
                    <strong style="color:${escAttr(c.title)}">${esc(s.code)}</strong>
                    ${s.description && s.description.toUpperCase() !== s.code.toUpperCase()
                      ? `<span class="addu-tt-subject-name" title="${escAttr(s.description)}">${esc(s.description)}</span>`
                      : ""}
                  </div>
                  ${showRoom && s.room ? `<span style="color:${escAttr(c.title)}">${esc(s.room)}</span>` : ""}
                </div>
                <div class="addu-tt-block-meta" style="color:${escAttr(c.sub)}">
                  <div>${esc(s.timeLabel)}</div>
                  ${showInstructor && s.instructor ? `<div>${esc(s.instructor)}</div>` : ""}
                </div>
              </div>`;
          })
          .join("");

        return `
          <div class="addu-tt-day-col" style="height:${gridHeight}px">
            ${Array.from(
              { length: totalHours },
              () => `<div class="addu-tt-hour-line" style="height:${pxPerHour}px"></div>`
            ).join("")}
            ${blocksHtml}
          </div>`;
      }).join("");

      wrap.innerHTML = `
        <div class="addu-tt-grid-header">
          <div class="addu-tt-corner-cell">Time</div>
          ${GRID_DAYS.map((d) => `<div class="addu-tt-day-header">${esc(d.name)}</div>`).join("")}
        </div>
        <div class="addu-tt-grid-body">
          <div class="addu-tt-time-col">${hourLabelsHtml}</div>
          <div class="addu-tt-days-wrap">${dayColumnsHtml}</div>
        </div>
        ${
          sessions.length
            ? ""
            : `<div class="addu-tt-empty">No timed classes yet. Scan your schedule first.</div>`
        }`;
    };

    const previewCanvas = $("#addu-ls-preview-canvas");
    const phoneFrame = $(".addu-ls-phone-frame");
    const updatePreview = () => {
      try {
        renderLockscreenCanvas(previewCanvas, schedule, sessions, canvasOptions());
        const f = currentFormat();
        phoneFrame?.setAttribute("data-device", f.device);
        phoneFrame?.style.setProperty("--ratio", String(f.w / f.h));
        const pal = resolveLockscreenPalette(lockscreenPalette, getActiveExtensionThemeInfo());
        phoneFrame?.setAttribute("data-tone", pal.isDark ? "dark" : "light");
      } catch (err) {
        console.error("[AdDU Visualizer] Preview failed:", err);
        setStatus(`Preview failed: ${err?.message || err}`, "err");
      }
    };

    let previewFrame = 0;
    const schedulePreview = () => {
      cancelAnimationFrame(previewFrame);
      previewFrame = requestAnimationFrame(updatePreview);
    };

    const syncPresetChips = () => {
      const { device } = currentFormat();
      const active = { lsDesign: lockscreenDesign, lsPalette: lockscreenPalette, lsDevice: device };
      for (const [key, value] of Object.entries(active)) {
        overlay.querySelectorAll(".addu-ls-preset").forEach((btn) => {
          if (btn.dataset[key]) btn.setAttribute("aria-pressed", String(btn.dataset[key] === value));
        });
      }
      $("#addu-ls-format").innerHTML = FORMATS.filter((f) => f.device === device)
        .map((f) => `<option value="${f.id}" ${f.id === formatId ? "selected" : ""}>${esc(f.label)}</option>`)
        .join("");
    };

    const showTab = (name) => {
      overlay.querySelectorAll("[data-panel]").forEach((el) => (el.hidden = el.dataset.panel !== name));
      overlay.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === name)));
    };

    const setDesign = async (id) => {
      if (!LOCKSCREEN_DESIGNS.some((d) => d.id === id) || id === lockscreenDesign) return;
      lockscreenDesign = id;
      syncPresetChips();
      schedulePreview();
      await savePrefs();
    };

    const dateFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const tickClock = () => {
      const c = Utils.manilaClock();
      const h12 = Math.floor(c.minutes / 60) % 12 || 12;
      const dateEl = $("#addu-ls-clock-date");
      const timeEl = $("#addu-ls-clock-time");
      if (dateEl) dateEl.textContent = dateFmt.format(new Date());
      if (timeEl) timeEl.textContent = `${h12}:${pad2(c.minutes % 60)}`;
    };
    tickClock();
    const clockTimer = setInterval(tickClock, 15000);

    const onKeyDown = (ev) => {
      if (ev.key !== "Escape") return;
      const lightbox = document.querySelector(".addu-ls-lightbox");
      if (lightbox) lightbox.remove();
      else cleanup();
    };
    document.addEventListener("keydown", onKeyDown);

    const unsubscribeTheme = ExtensionTheme?.onChange?.(() => {
      if (!overlay.isConnected) return;
      renderGrid();
      if (lockscreenPalette === "match_theme") updatePreview();
    });

    function cleanup() {
      cancelAnimationFrame(previewFrame);
      clearInterval(clockTimer);
      document.removeEventListener("keydown", onKeyDown);
      try {
        unsubscribeTheme?.();
      } catch {}
      document.querySelector(".addu-ls-lightbox")?.remove();
      overlay.remove();
      if (activeCleanup === cleanup) activeCleanup = null;
    }
    activeCleanup = cleanup;

    $("#addu-tt-close").onclick = cleanup;

    const refresh = async () => {
      syncPresetChips();
      schedulePreview();
      await savePrefs();
    };
    overlay.querySelectorAll(".addu-ls-preset").forEach((btn) => {
      btn.onclick = () => {
        const { tab, lsDesign, lsPalette, lsDevice } = btn.dataset;
        if (tab) return showTab(tab);
        if (lsDesign) return setDesign(lsDesign);
        if (lsPalette) lockscreenPalette = lsPalette;
        if (lsDevice && lsDevice !== currentFormat().device) formatId = FORMATS.find((f) => f.device === lsDevice).id;
        refresh();
      };
    });
    $("#addu-ls-format").onchange = (e) => {
      formatId = e.target.value;
      refresh();
    };
    syncPresetChips();
    showTab("timetable");
    $("#addu-ls-instr").onchange = async (e) => {
      showInstructor = e.target.checked;
      renderGrid();
      updatePreview();
      await savePrefs();
    };
    $("#addu-ls-room").onchange = async (e) => {
      showRoom = e.target.checked;
      renderGrid();
      updatePreview();
      await savePrefs();
    };

    const renderExportCanvas = () => {
      const c = document.createElement("canvas");
      renderLockscreenCanvas(c, schedule, sessions, canvasOptions());
      return c;
    };

    $("#addu-ls-download").onclick = () => {
      try {
        renderExportCanvas().toBlob((blob) => {
          if (!blob) {
            setStatus("Could not create the PNG.", "err");
            return;
          }
          Utils.downloadBlob(blob, `KnightKit-Schedule-${lockscreenDesign}-${currentFormat().w}x${currentFormat().h}.png`);
          setStatus("Wallpaper saved.", "ok");
        }, "image/png");
      } catch (err) {
        setStatus(`PNG export failed: ${err?.message || err}`, "err");
      }
    };

    $("#addu-ls-expand").onclick = () => {
      try {
        document.querySelector(".addu-ls-lightbox")?.remove();
        const dataUrl = renderExportCanvas().toDataURL("image/png");
        const designLabel = LOCKSCREEN_DESIGNS.find((d) => d.id === lockscreenDesign)?.label || "";

        const lightbox = document.createElement("div");
        lightbox.className = "addu-ls-lightbox";
        lightbox.innerHTML = `
          <div class="addu-ls-lightbox-inner">
            <div class="addu-ls-lightbox-bar">
              <strong>${esc(designLabel)}, ${esc(currentFormat().label)}</strong>
              <div class="addu-ls-lightbox-actions">
                <button type="button" id="addu-ls-lb-dl" class="addu-tf-btn addu-tf-btn--primary">Download PNG</button>
                <button type="button" id="addu-ls-lb-close" class="addu-tf-close-btn" aria-label="Close preview">\u2715</button>
              </div>
            </div>
            <img alt="Lockscreen wallpaper preview" class="addu-ls-lightbox-img" />
          </div>`;
        lightbox.querySelector("img").src = dataUrl;
        document.body.appendChild(lightbox);

        lightbox.onclick = (ev) => {
          if (ev.target === lightbox) lightbox.remove();
        };
        lightbox.querySelector("#addu-ls-lb-close").onclick = () => lightbox.remove();
        lightbox.querySelector("#addu-ls-lb-dl").onclick = () => {
          const a = document.createElement("a");
          a.download = `KnightKit-Schedule-${lockscreenDesign}-${currentFormat().w}x${currentFormat().h}.png`;
          a.href = dataUrl;
          a.click();
        };
      } catch (err) {
        setStatus(`Preview failed: ${err?.message || err}`, "err");
      }
    };

    $("#addu-tt-ics").onclick = () => {
      try {
        if (!sessions.length) throw new Error("No timed classes to export.");
        const { text, count } = buildIcsContent(schedule, sessions, {
          startDate: $("#addu-ics-start").value,
        });
        if (!count) throw new Error("Nothing to export.");
        Utils.downloadBlob(text, "KnightKit-Weekly-Schedule.ics", "text/calendar;charset=utf-8");
        setStatus(
          `Saved ${count} weekly events. Import the file into Google Calendar.`,
          "ok"
        );
      } catch (err) {
        console.error("[AdDU Visualizer] ICS export failed:", err);
        setStatus(`ICS export failed: ${err?.message || err}`, "err");
      }
    };

    renderGrid();
    updatePreview();
  }

  window.AdduCompanion.Visualizer = {
    openModal,
    expandSessions,
    buildIcsContent,
  };
})();
