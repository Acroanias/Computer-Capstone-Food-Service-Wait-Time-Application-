(function () {
  const CFG = window.APP_CONFIG;

  // The four words shown on the page, keyed by an internal status key.
  // statusKeyFor() picks one from how full the location is (people inside
  // vs. seats), never from the server's own light/moderate/heavy level.
  const STATUS = {
    quiet: {
      label: "Quiet",
      hint: "Walk right in. Plenty of open seats.",
      fill: 1,
      line: "#5C7FD6"
    },
    moderate: {
      label: "Moderate",
      hint: "Filling up, but there's still plenty of room.",
      fill: 2,
      line: "#27409B"
    },
    busy: {
      label: "Busy",
      hint: "Busy. Seats are filling up fast.",
      fill: 3,
      line: "#E0960A"
    },
    "very-busy": {
      label: "Very Busy",
      hint: "Very busy. Consider another spot or a later time.",
      fill: 4,
      line: "#A34A06"
    },
    unknown: {
      label: "Unknown",
      hint: "Current status isn't available right now.",
      fill: 0,
      line: "#9397A6"
    }
  };

  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTH_SHORT = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  ];
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // display Monday first
  const MINUTES_PER_DAY = 24 * 60;

  const state = {
    status: null,
    snapshots: null,
    projection: null,
    peak: null,
    lastStatusAt: null,
    serverReachable: true,
    statusAttempted: false,
    peakAttempted: false,
    // Each venue card is rebuilt from scratch on every refresh (see
    // renderVenueCards); this is what lets an open hours dropdown survive
    // that, keyed by location id.
    hoursOpen: {},
    // "Demo data" footer toggle: an entirely made-up, client-side preview.
    // No network call — when on, every render function below reads from
    // `demo` (keyed by location id: { status, snapshots, projection, peak })
    // instead of the real feed. Real polling keeps running underneath
    // untouched, so turning demo mode off instantly shows the real data.
    demoMode: false,
    demo: null
  };

  // ---------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------

  function el(id) {
    return document.getElementById(id);
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function svgIcon(pathD, size) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", size || 14);
    svg.setAttribute("height", size || 14);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", pathD);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
  }

  const ICON_PIN =
    "M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z M12 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z";
  const ICON_PEOPLE =
    "M12 12.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M5 20c.8-4 3.4-6.5 7-6.5s6.2 2.5 7 6.5";

  function formatClockTime(date) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  // Server timestamps look like "2026-10-21 14:05:09" (local time, no zone).
  function parseServerTimestamp(ts) {
    if (typeof ts !== "string") return null;
    const date = new Date(ts.replace(" ", "T"));
    return isNaN(date.getTime()) ? null : date;
  }

  function isNum(v) {
    return typeof v === "number" && !isNaN(v);
  }

  function capacityOf(location) {
    return location && isNum(location.capacity) && location.capacity > 0 ? location.capacity : null;
  }

  // People inside -> whole-number percent of seats, or null if unknown.
  // The server field is still called queueLength, but the kiosk counts
  // entries minus exits, so it is the number of people inside.
  function percentFull(count, location) {
    const cap = capacityOf(location);
    if (!isNum(count) || count < 0 || !cap) return null;
    return Math.round((count / cap) * 100);
  }

  function statusKeyFor(count, location) {
    const pct = percentFull(count, location);
    if (pct === null) return "unknown";
    const t = CFG.occupancyThresholds;
    if (pct >= t.veryBusy * 100) return "very-busy";
    if (pct >= t.busy * 100) return "busy";
    if (pct >= t.moderate * 100) return "moderate";
    return "quiet";
  }

  function statusInfo(key) {
    return STATUS[key] || STATUS.unknown;
  }

  // Percentages are shown rounded to the nearest 5 with a "~" — the sensor
  // is an estimate, so "43%" would suggest more precision than it has.
  function approxPercentText(pct) {
    if (pct === null) return null;
    if (pct <= 0) return "0%";
    const r = Math.round(pct / 5) * 5;
    if (r === 0) return "under 5%";
    return "~" + Math.min(100, r) + "%";
  }

  function occupancyPhrase(count, location) {
    const text = approxPercentText(percentFull(count, location));
    return text === null ? null : text + " full";
  }

  function aboutOccupancyPhrase(count, location) {
    const text = approxPercentText(percentFull(count, location));
    return text === null ? "" : text + " full on average";
  }

  function liveLocation() {
    const list = CFG.locations || [];
    return list.find((l) => l.live) || null;
  }

  function demoFor(location) {
    return state.demo && location ? state.demo[location.id] || null : null;
  }

  function effectiveField(field) {
    if (!state.demoMode) return state[field];
    const d = demoFor(liveLocation());
    return d ? d[field] : null;
  }

  function effectiveStatus() {
    return effectiveField("status");
  }

  function effectiveSnapshots() {
    return effectiveField("snapshots");
  }

  function effectiveProjection() {
    return effectiveField("projection");
  }

  function effectivePeak() {
    return effectiveField("peak");
  }

  // ---------------------------------------------------------------
  // Made-up demo data. Shapes match the server's real responses, but every
  // number here is invented client-side — nothing here ever touches the
  // network. The model follows each location's own hours: zero people
  // whenever it is closed, emptying out in the last hour before closing,
  // peaks around 12:00 (lunch) and 15:00, and Wednesday the busiest day.
  // ---------------------------------------------------------------

  const DEMO_DAY_FACTOR = [0.68, 0.88, 0.93, 1.04, 0.92, 0.82, 0.7]; // Sun..Sat

  // Each venue's own daily rhythm (fractions of capacity), so they don't
  // all rise and fall together: the dining hall is all about meals, the
  // Grind is an afternoon coffee stop, Bush Café is a morning/lunch spot
  // for science classes, Tarpotle does lunch and a dinner rush.
  const DEMO_PROFILES = {
    default: { base: 0.35, breakfast: 0.15, lunch: 0.45, afternoon: 0.35, dinner: 0.3 },
    marketplace: { base: 0.38, breakfast: 0.15, lunch: 0.52, afternoon: 0.3, dinner: 0.4 },
    "grind-cafe": { base: 0.28, breakfast: 0.1, lunch: 0.3, afternoon: 0.45, dinner: 0.15 },
    "bush-cafe": { base: 0.25, breakfast: 0.35, lunch: 0.45, afternoon: 0.15, dinner: 0 },
    tarpotle: { base: 0.3, breakfast: 0.05, lunch: 0.5, afternoon: 0.25, dinner: 0.45 }
  };

  function fakeHourLabel(hour) {
    if (hour === 0) return "12 AM";
    if (hour < 12) return hour + " AM";
    if (hour === 12) return "12 PM";
    return hour - 12 + " PM";
  }

  function gauss(x, mu, sigma) {
    return Math.exp(-Math.pow(x - mu, 2) / (2 * sigma * sigma));
  }

  // Deterministic 0..1 noise so the preview looks natural but stays stable.
  function demoNoise(seed) {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  function hashString(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003;
    return h;
  }

  // Minutes until the current opening window ends, or null if closed.
  function minutesUntilClose(hoursArr, date) {
    const day = date.getDay();
    const nowMin = date.getHours() * 60 + date.getMinutes();
    for (const w of windowsForDay(hoursArr, (day + 6) % 7)) {
      if (w.closeAt > MINUTES_PER_DAY && nowMin < w.closeAt - MINUTES_PER_DAY) {
        return w.closeAt - MINUTES_PER_DAY - nowMin;
      }
    }
    for (const w of windowsForDay(hoursArr, day)) {
      if (nowMin >= w.openAt && nowMin < w.closeAt) return w.closeAt - nowMin;
    }
    return null;
  }

  // Minutes since the current opening window started, or null if closed.
  function minutesSinceOpen(hoursArr, date) {
    const day = date.getDay();
    const nowMin = date.getHours() * 60 + date.getMinutes();
    for (const w of windowsForDay(hoursArr, (day + 6) % 7)) {
      if (w.closeAt > MINUTES_PER_DAY && nowMin < w.closeAt - MINUTES_PER_DAY) {
        return nowMin + MINUTES_PER_DAY - w.openAt;
      }
    }
    for (const w of windowsForDay(hoursArr, day)) {
      if (nowMin >= w.openAt && nowMin < w.closeAt) return nowMin - w.openAt;
    }
    return null;
  }

  // Made-up number of people inside `location` at `date`. `hoursArr`
  // defaults to whatever schedule (regular or special) applies that day.
  function demoCount(location, date, hoursArr) {
    const hours = hoursArr || activeHoursFor(location, date).hours;
    const left = minutesUntilClose(hours, date);
    const cap = capacityOf(location);
    if (left === null || !cap) return 0;

    const venueSeed = hashString(location.id);
    const p = DEMO_PROFILES[location.id] || DEMO_PROFILES.default;
    const h = date.getHours() + date.getMinutes() / 60;
    let f =
      p.base +
      p.lunch * gauss(h, 12, 1.1) +
      p.afternoon * gauss(h, 15, 0.9) +
      p.breakfast * gauss(h, 8.3, 0.9) +
      p.dinner * gauss(h, 18.3, 1.1);
    f *= DEMO_DAY_FACTOR[date.getDay()];
    if (left < 45) f *= Math.max(0.4, left / 45); // emptying out before close
    const sinceOpen = minutesSinceOpen(hours, date);
    if (sinceOpen !== null && sinceOpen < 20) f *= 0.6 + 0.4 * (sinceOpen / 20); // filling up after opening
    const slotSeed = venueSeed + date.getDay() * 1440 + date.getHours() * 60 + date.getMinutes();
    f *= 0.92 + 0.16 * demoNoise(slotSeed);
    return Math.round(Math.min(0.97, Math.max(0, f)) * cap);
  }

  // Average over the OPEN quarter-hours of the hour starting at `start`.
  // Closed quarters are skipped rather than counted as 0% — otherwise an
  // hour the place opens halfway through looks half as full as it is.
  function demoHourAverage(location, start, hoursArr) {
    let sum = 0;
    let open = 0;
    for (let q = 0; q < 4; q++) {
      const t = new Date(start.getTime() + q * 15 * 60000);
      const hours = hoursArr || activeHoursFor(location, t).hours;
      if (minutesUntilClose(hours, t) === null) continue;
      open++;
      sum += demoCount(location, t, hoursArr);
    }
    return { avg: open ? Math.round((sum / open) * 10) / 10 : 0, open: open > 0 };
  }

  function serverTimestamp(d) {
    const pad = (n) => String(n).padStart(2, "0");
    return dateKey(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function buildDemoStatus(location, now) {
    return { queueLength: demoCount(location, now) };
  }

  // The last 20 readings taken while the location was OPEN (a sensor in a
  // closed room has nothing to report), walking back from now in 5-minute
  // steps — so between meals the chart shows the end of the last service.
  function buildDemoSnapshots(location, now) {
    const rows = [];
    const step = 5 * 60000;
    const start = new Date(Math.floor(now.getTime() / step) * step);
    for (let i = 0; rows.length < 20 && i < 7 * 24 * 12; i++) {
      const ts = new Date(start.getTime() - i * step);
      if (minutesUntilClose(activeHoursFor(location, ts).hours, ts) === null) continue;
      rows.push({
        id: 1000 - rows.length,
        queueLength: demoCount(location, ts),
        dayOfWeek: ts.getDay(),
        hour: ts.getHours(),
        timestamp: serverTimestamp(ts)
      });
    }
    return rows;
  }

  function buildDemoProjection(location, now) {
    const hours = [];
    for (let i = 0; i < 6; i++) {
      const slot = new Date(now.getTime() + i * 3600000);
      const start = new Date(slot.getFullYear(), slot.getMonth(), slot.getDate(), slot.getHours());
      const hour = slot.getHours();
      hours.push({
        dayOfWeek: slot.getDay(),
        dayName: DAY_NAMES[slot.getDay()],
        hour,
        hourLabel: fakeHourLabel(hour),
        hasData: true,
        projectedQueueLength: demoHourAverage(location, start).avg,
        samples: 24
      });
    }
    return { basedOn: "made-up demo data", hours };
  }

  // A "typical week" from the REGULAR schedule; fully closed hours are left
  // out so they show as blank cells rather than as quiet ones.
  function buildDemoPeak(location, now) {
    const monday = mondayOfWeek(now);
    const pattern = [];
    for (let day = 0; day < 7; day++) {
      const date = new Date(monday);
      date.setDate(monday.getDate() + ((day + 6) % 7));
      for (let hour = 0; hour < 24; hour++) {
        const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour);
        const { avg, open } = demoHourAverage(location, start, location.hours || []);
        if (!open) continue;
        pattern.push({
          dayOfWeek: day,
          dayName: DAY_NAMES[day],
          hour,
          hourLabel: fakeHourLabel(hour),
          avgQueueLength: avg,
          samples: day === 0 || day === 6 ? 9 : 24
        });
      }
    }
    return { pattern };
  }

  function buildDemoData() {
    const now = new Date();
    const out = {};
    (CFG.locations || []).forEach((loc) => {
      out[loc.id] = {
        status: buildDemoStatus(loc, now),
        snapshots: buildDemoSnapshots(loc, now),
        projection: buildDemoProjection(loc, now),
        peak: buildDemoPeak(loc, now)
      };
    });
    return out;
  }

  // ---------------------------------------------------------------
  // Hours: regular schedule + an optional dated "special hours" override
  // (e.g. a holiday break), plus support for several windows per day
  // (breakfast / lunch / dinner).
  // ---------------------------------------------------------------

  function dateKey(date) {
    return (
      date.getFullYear() +
      "-" +
      String(date.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(date.getDate()).padStart(2, "0")
    );
  }

  function isWithinDateRange(date, startDate, endDate) {
    if (!startDate || !endDate) return false;
    const key = dateKey(date);
    return key >= startDate && key <= endDate;
  }

  function formatDateShort(iso) {
    if (typeof iso !== "string") return "";
    const parts = iso.split("-").map(Number);
    if (parts.length !== 3) return iso;
    return MONTH_SHORT[parts[1] - 1] + " " + parts[2];
  }

  // The schedule in effect for `date`: the location's specialHours.hours
  // while `date` falls in that override's date range, otherwise its regular
  // hours. Returns { hours, special } where `special` is the override object
  // (for showing a notice) or null.
  function activeHoursFor(location, date) {
    const sh = location.specialHours;
    if (sh && isWithinDateRange(date, sh.startDate, sh.endDate)) {
      return { hours: sh.hours || [], special: sh };
    }
    return { hours: location.hours || [], special: null };
  }

  function toMinutes(hhmm) {
    if (typeof hhmm !== "string") return null;
    const parts = hhmm.split(":");
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1] || "0", 10);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  }

  function formatHHMM(hhmm) {
    const mins = toMinutes(hhmm);
    if (mins === null) return hhmm || "";
    const h24 = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    const suffix = h24 < 12 ? "AM" : "PM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return m === 0 ? h12 + " " + suffix : h12 + ":" + (m < 10 ? "0" + m : m) + " " + suffix;
  }

  // All windows (there may be several per day, e.g. meal periods) that
  // include `day`, sorted by opening time. close <= open means the window
  // crosses midnight; closeAt is then pushed past 1440 to represent that.
  function windowsForDay(hoursArr, day) {
    return (Array.isArray(hoursArr) ? hoursArr : [])
      .filter((rule) => Array.isArray(rule.days) && rule.days.indexOf(day) !== -1)
      .map((rule) => {
        const openAt = toMinutes(rule.open);
        let closeAt = toMinutes(rule.close);
        if (openAt === null || closeAt === null) return null;
        if (closeAt <= openAt) closeAt += MINUTES_PER_DAY;
        return { openAt, closeAt, open: rule.open, close: rule.close, label: rule.label };
      })
      .filter(Boolean)
      .sort((a, b) => a.openAt - b.openAt);
  }

  // Returns { open: boolean, text: "Open · until 8 PM" }
  function openState(location, now) {
    const { hours } = activeHoursFor(location, now);
    const day = now.getDay();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    // Still inside yesterday's window if it ran past midnight.
    const prevWindows = windowsForDay(hours, (day + 6) % 7);
    for (const w of prevWindows) {
      if (w.closeAt > MINUTES_PER_DAY) {
        const closeToday = w.closeAt - MINUTES_PER_DAY;
        if (nowMin < closeToday) return describeOpen(closeToday - nowMin, w.close);
      }
    }

    const todayWindows = windowsForDay(hours, day);
    if (todayWindows.length === 0) return { open: false, text: "Closed today" };

    for (const w of todayWindows) {
      if (nowMin >= w.openAt && nowMin < w.closeAt) return describeOpen(w.closeAt - nowMin, w.close);
    }

    const next = todayWindows.find((w) => nowMin < w.openAt);
    if (next) return { open: false, text: "Opens " + formatHHMM(next.open) };
    return { open: false, text: "Closed for today" };
  }

  function describeOpen(minutesLeft, closeHHMM) {
    if (minutesLeft <= 30) return { open: true, text: "Closing soon · " + formatHHMM(closeHHMM) };
    return { open: true, text: "Open · until " + formatHHMM(closeHHMM) };
  }

  // True if any part of the hour starting at `slotDate` falls inside opening
  // hours (using whichever schedule, regular or special, applies on that
  // calendar date).
  function isOpenDuringHour(location, slotDate) {
    const { hours } = activeHoursFor(location, slotDate);
    const day = slotDate.getDay();
    const hour = slotDate.getHours();
    const start = hour * 60;
    const end = start + 60;

    const prevWindows = windowsForDay(hours, (day + 6) % 7);
    for (const w of prevWindows) {
      if (w.closeAt > MINUTES_PER_DAY && start < w.closeAt - MINUTES_PER_DAY) return true;
    }

    const todayWindows = windowsForDay(hours, day);
    return todayWindows.some((w) => end > w.openAt && start < w.closeAt);
  }

  // Midnight of the Monday on or before `now`'s calendar date.
  function mondayOfWeek(now) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  // Groups consecutive days that share the same set of windows, for the
  // hours list. Each row's `windows` is a list of display strings, one per
  // meal period (or a single "Closed").
  //
  // Each day of the displayed week is resolved against ITS OWN calendar
  // date, not a single schedule reused for the whole week — a dated
  // override (e.g. "Tue–Sun only") must not make an unaffected Monday in
  // that same week show as closed too.
  function hoursRows(location, now) {
    const monday = mondayOfWeek(now);
    const rows = [];
    let current = null;
    WEEK_ORDER.forEach((day) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + ((day + 6) % 7));
      const { hours } = activeHoursFor(location, date);
      const wins = windowsForDay(hours, day);
      const key = wins.map((w) => w.open + "-" + w.close + "-" + (w.label || "")).join("|");
      if (current && current.key === key) {
        current.days.push(day);
      } else {
        current = { key, days: [day], wins };
        rows.push(current);
      }
    });
    return rows.map((row) => {
      const first = DAY_SHORT[row.days[0]];
      const last = DAY_SHORT[row.days[row.days.length - 1]];
      const daysLabel = row.days.length === 1 ? first : first + " – " + last;
      const windows =
        row.wins.length === 0
          ? ["Closed"]
          : row.wins.map(
              (w) => (w.label ? w.label + " " : "") + formatHHMM(w.open) + " – " + formatHHMM(w.close)
            );
      return { daysLabel, windows, closed: row.wins.length === 0, days: row.days };
    });
  }

  // ---------------------------------------------------------------
  // Hero chrome
  // ---------------------------------------------------------------

  function renderBrandLogo() {
    const box = el("brand-logo");
    clear(box);
    if (CFG.logoSrc) {
      const img = document.createElement("img");
      img.src = CFG.logoSrc;
      img.alt = "";
      img.addEventListener("error", () => {
        clear(box);
        box.classList.add("brand__logo--text");
        box.textContent = "R";
      });
      box.appendChild(img);
    } else {
      box.classList.add("brand__logo--text");
      box.textContent = "R";
    }
  }

  function fillLiveName() {
    const live = liveLocation();
    const name = live ? live.name : "the dining hall";
    document.querySelectorAll("[data-live-name]").forEach((node) => {
      node.textContent = name;
    });
  }

  function setConnectionBanner(reachable) {
    const banner = el("connection-banner");
    if (reachable) {
      banner.hidden = true;
    } else {
      banner.hidden = false;
      banner.textContent =
        "Can't reach the kiosk server right now. Showing the last known data.";
    }
  }

  function updateLastUpdatedLabel() {
    const label = el("last-updated-label");
    label.textContent = state.lastStatusAt
      ? "Last updated " + formatClockTime(state.lastStatusAt)
      : "Waiting for first update…";
  }

  // ---------------------------------------------------------------
  // Venue cards
  // ---------------------------------------------------------------

  function buildMeter(statusKey) {
    const meter = make("div", "meter");
    meter.setAttribute("aria-hidden", "true");
    const fill = statusInfo(statusKey).fill;
    for (let i = 0; i < 4; i++) {
      meter.appendChild(make("span", "meter__seg" + (i < fill ? " meter__seg--on" : "")));
    }
    return meter;
  }

  // The tinted block: eyebrow, big word, italic hint, then meter + wait.
  function buildStatusBlock(opts) {
    const block = make(
      "div",
      "venue__status" + (opts.off ? " venue__status--off" : " is-" + opts.statusKey)
    );
    block.appendChild(make("span", "venue__eyebrow", "Right now"));
    block.appendChild(make("span", "venue__word", opts.word));
    if (opts.hint) block.appendChild(make("p", "venue__hint", opts.hint));

    const foot = make("div", "venue__status-foot");
    foot.appendChild(buildMeter(opts.statusKey));
    if (opts.countText) {
      const count = make("span", "venue__wait");
      count.appendChild(svgIcon(ICON_PEOPLE, 15));
      count.appendChild(document.createTextNode(opts.countText));
      foot.appendChild(count);
    }
    block.appendChild(foot);
    return block;
  }

  function buildStatusForLocation(location, now) {
    if (!location.live && !state.demoMode) {
      return buildStatusBlock({
        off: true,
        statusKey: "unknown",
        word: "No sensor yet",
        hint: "Live occupancy data for this location is on the way."
      });
    }

    const open = openState(location, now);
    if (!open.open) {
      return buildStatusBlock({
        off: true,
        statusKey: "unknown",
        word: "Closed",
        hint: open.text + ".",
        countText: occupancyPhrase(0, location)
      });
    }

    let status;
    if (state.demoMode) {
      const d = demoFor(location);
      status = d ? d.status : null;
    } else {
      status = state.status;
    }
    if (!status) {
      if (!state.demoMode && !state.statusAttempted) return make("div", "skeleton skeleton--status");
      return buildStatusBlock({
        off: true,
        statusKey: "unknown",
        word: state.serverReachable ? "Waiting…" : "Unavailable",
        hint: state.serverReachable
          ? "Waiting for the first reading from the kiosk."
          : "Can't reach the kiosk server right now."
      });
    }

    const key = statusKeyFor(status.queueLength, location);
    const info = statusInfo(key);
    return buildStatusBlock({
      off: false,
      statusKey: key,
      word: info.label,
      hint: info.hint,
      countText: occupancyPhrase(status.queueLength, location)
    });
  }

  function buildDetails(location, now) {
    const aside = make("aside", "venue__details");
    aside.setAttribute("aria-label", location.name + " hours and details");

    const { special } = activeHoursFor(location, now);
    if (special) {
      const notice = make(
        "div",
        "special-notice",
        "Modified hours through " +
          formatDateShort(special.endDate) +
          (special.label ? " (" + special.label + ")" : "")
      );
      aside.appendChild(notice);
    }

    if (location.description) aside.appendChild(make("p", "venue__desc", location.description));


    const st = openState(location, now);
    aside.appendChild(make("span", "venue__open" + (st.open ? " venue__open--open" : ""), st.text));

    // The full weekly schedule is behind a dropdown by default — the line
    // above already answers "is it open right now", which is what most
    // visitors need without expanding a card-sized hours table.
    const isOpenNow = !!state.hoursOpen[location.id];
    const panelId = "hours-" + location.id;

    const toggle = make("button", "hours-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", isOpenNow ? "true" : "false");
    toggle.setAttribute("aria-controls", panelId);
    const icon = svgIcon("M6 9l6 6 6-6", 14);
    icon.classList.add("hours-toggle__icon");
    toggle.appendChild(icon);
    toggle.appendChild(document.createTextNode(isOpenNow ? "Hide full hours" : "See full hours"));
    aside.appendChild(toggle);

    const panel = make("div", "hours-panel" + (isOpenNow ? " hours-panel--open" : ""));
    panel.id = panelId;
    const clip = make("div", "hours-panel__clip");
    const list = make("ul", "hours");
    const today = now.getDay();
    hoursRows(location, now).forEach((row) => {
      const li = make("li", row.days.indexOf(today) !== -1 ? "is-today" : "");
      li.appendChild(make("span", "hours__days", row.daysLabel));
      const windowsCol = make(
        "span",
        "hours__windows" + (row.closed ? " hours__windows--closed" : "")
      );
      row.windows.forEach((w) => windowsCol.appendChild(make("span", "hours__window", w)));
      li.appendChild(windowsCol);
      list.appendChild(li);
    });
    clip.appendChild(list);
    panel.appendChild(clip);
    aside.appendChild(panel);

    toggle.addEventListener("click", () => {
      const nowOpen = !state.hoursOpen[location.id];
      state.hoursOpen[location.id] = nowOpen;
      panel.classList.toggle("hours-panel--open", nowOpen);
      toggle.setAttribute("aria-expanded", nowOpen ? "true" : "false");
      clear(toggle);
      const ic = svgIcon("M6 9l6 6 6-6", 14);
      ic.classList.add("hours-toggle__icon");
      toggle.appendChild(ic);
      toggle.appendChild(document.createTextNode(nowOpen ? "Hide full hours" : "See full hours"));
    });

    return aside;
  }

  function buildVenueCard(location, now) {
    const card = make("article", "venue");
    card.setAttribute("aria-label", location.name);

    const inner = make("div", "venue__inner");
    card.appendChild(inner);
    const main = make("div", "venue__main");

    const head = make("div", "venue__head");
    const title = make("div", "venue__title");
    title.appendChild(make("h3", "venue__name", location.name));
    if (location.building) {
      const place = make("p", "venue__place");
      place.appendChild(svgIcon(ICON_PIN, 15));
      place.appendChild(document.createTextNode(location.building));
      title.appendChild(place);
    }
    head.appendChild(title);
    head.appendChild(
      make(
        "span",
        "live-badge" + (location.live || state.demoMode ? " live-badge--on" : ""),
        state.demoMode ? "Demo" : location.live ? "Live" : "Soon"
      )
    );
    main.appendChild(head);
    main.appendChild(buildStatusForLocation(location, now));
    inner.appendChild(main);

    inner.appendChild(buildDetails(location, now));
    return card;
  }

  function renderVenueCards() {
    const container = el("location-cards");
    clear(container);
    const locations = CFG.locations || [];
    if (locations.length === 0) {
      container.appendChild(make("p", "empty", "No locations are configured yet."));
      return;
    }
    const now = new Date();
    locations.forEach((loc) => container.appendChild(buildVenueCard(loc, now)));
  }

  // ---------------------------------------------------------------
  // Recent wait trend
  // ---------------------------------------------------------------

  function showChartMessage(canvas, message, text) {
    canvas.hidden = true;
    message.hidden = false;
    clear(message);
    message.textContent = text;
  }

  function showChartSkeleton(canvas, message) {
    canvas.hidden = true;
    message.hidden = false;
    clear(message);
    message.appendChild(make("div", "skeleton skeleton--fill"));
  }

  function renderTrendChart() {
    const canvas = el("wait-chart");
    const message = el("chart-message");
    const snapshots = effectiveSnapshots();

    if (!state.demoMode && !state.statusAttempted && snapshots === null) {
      showChartSkeleton(canvas, message);
      return;
    }

    if (!Array.isArray(snapshots) || snapshots.length === 0) {
      showChartMessage(
        canvas,
        message,
        state.serverReachable ? "No recent readings yet." : "Trend data isn't available right now."
      );
      return;
    }

    const live = liveLocation();
    const points = snapshots
      .map((row) => ({
        date: parseServerTimestamp(row.timestamp),
        percent: percentFull(row.queueLength, live)
      }))
      .filter((p) => p.date && isNum(p.percent))
      .sort((a, b) => a.date - b.date)
      .map((p) => ({ label: formatClockTime(p.date), percent: p.percent }));

    if (points.length === 0) {
      showChartMessage(canvas, message, "No recent readings yet.");
      return;
    }

    canvas.hidden = false;
    message.hidden = true;
    const currentStatus = effectiveStatus();
    const key = currentStatus ? statusKeyFor(currentStatus.queueLength, live) : "unknown";
    WaitChart.renderTrend(canvas, points, statusInfo(key).line);
  }

  // ---------------------------------------------------------------
  // Next few hours
  // ---------------------------------------------------------------

  function renderProjection() {
    const container = el("projection-list");
    clear(container);

    const projection = effectiveProjection();
    const hours =
      projection && Array.isArray(projection.hours) ? projection.hours : null;

    if (!hours || hours.length === 0) {
      container.appendChild(
        make(
          "p",
          "empty",
          state.serverReachable ? "No projection data yet." : "Projection isn't available right now."
        )
      );
      return;
    }

    const live = liveLocation();
    const now = new Date();

    hours.forEach((hour, i) => {
      const row = make("div", "projection-row");
      row.appendChild(make("span", "projection-row__hour", hour.hourLabel || "—"));

      // The server returns these as consecutive hours starting from "now",
      // so the i-th entry's wall-clock start is "now" plus i hours. That
      // lets us check the exact calendar date against any dated hours
      // override, not just a bare day-of-week.
      const slotDate = new Date(now.getTime() + i * 3600000);
      const closed = live && !isOpenDuringHour(live, slotDate);

      if (closed) {
        row.appendChild(make("span", "projection-row__none", "Closed"));
      } else if (hour.hasData) {
        const key = statusKeyFor(hour.projectedQueueLength, live);
        const pctFull = percentFull(hour.projectedQueueLength, live);
        const bar = make("div", "projection-row__bar is-" + key);
        const approx = approxPercentText(pctFull);
        bar.title = approx === null ? "" : approx + " full";
        const fill = make("div", "projection-row__fill");
        const width = pctFull === null ? 6 : Math.min(100, Math.max(6, pctFull));
        fill.style.setProperty("--w", width + "%");
        bar.appendChild(fill);
        row.appendChild(bar);
        row.appendChild(
          make("span", "badge is-" + key, statusInfo(key).label + (approx === null ? "" : " · " + approx))
        );
      } else {
        row.appendChild(make("span", "projection-row__none", "Not enough data yet"));
      }
      container.appendChild(row);
    });
  }

  // ---------------------------------------------------------------
  // Weekly analytics (from /api/analytics/peak -> pattern)
  // ---------------------------------------------------------------

  function patternRows() {
    const peak = effectivePeak();
    const pattern = peak && Array.isArray(peak.pattern) ? peak.pattern : [];
    return pattern.filter(
      (r) =>
        isNum(r.dayOfWeek) &&
        isNum(r.hour) &&
        isNum(r.avgQueueLength) &&
        r.dayOfWeek >= 0 &&
        r.dayOfWeek <= 6
    );
  }

  // Sample-weighted average of `field` per day of week. Returns array
  // indexed 0..6 (null = no data).
  function averageFieldByDay(rows, field) {
    const sums = new Array(7).fill(0);
    const weights = new Array(7).fill(0);
    rows.forEach((r) => {
      if (!isNum(r[field])) return;
      const w = isNum(r.samples) && r.samples > 0 ? r.samples : 1;
      sums[r.dayOfWeek] += r[field] * w;
      weights[r.dayOfWeek] += w;
    });
    return sums.map((s, i) => (weights[i] > 0 ? s / weights[i] : null));
  }

  function slotLabel(row) {
    return (row.dayName || DAY_NAMES[row.dayOfWeek]) + " " + (row.hourLabel || "");
  }

  function buildInsight(label, value, statusKey, metaText) {
    const tile = make("div", "insight is-" + statusKey);
    tile.appendChild(make("span", "insight__label", label));
    tile.appendChild(make("span", "insight__value", value));
    const meta = make("div", "insight__meta");
    meta.appendChild(make("span", "badge is-" + statusKey, statusInfo(statusKey).label));
    if (metaText) meta.appendChild(make("span", null, metaText));
    tile.appendChild(meta);
    return tile;
  }

  // True if the regular schedule has the location open for all of that hour.
  function openWholeHour(location, day, hour) {
    if (!location) return true;
    const start = hour * 60;
    return windowsForDay(location.hours, day).some(
      (w) => w.openAt <= start && w.closeAt >= start + 60
    );
  }

  function dayPeakRow(rows, day) {
    let peak = null;
    rows.forEach((r) => {
      if (r.dayOfWeek !== day) return;
      if (!peak || r.avgQueueLength > peak.avgQueueLength) peak = r;
    });
    return peak;
  }

  function dayMeta(rows, day, avg, live) {
    const peak = dayPeakRow(rows, day);
    const peakPct = peak ? percentFull(peak.avgQueueLength, live) : null;
    const base = aboutOccupancyPhrase(avg, live);
    return peakPct === null
      ? base
      : base + ", peaks " + approxPercentText(peakPct) + " around " + (peak.hourLabel || "");
  }

  function renderInsights(rows) {
    const grid = el("insight-grid");
    clear(grid);

    if (!state.demoMode && !state.peakAttempted) {
      for (let i = 0; i < 4; i++) grid.appendChild(make("div", "skeleton skeleton--tile"));
      return;
    }

    if (rows.length === 0) {
      grid.appendChild(
        make(
          "p",
          "empty",
          state.serverReachable
            ? "Not enough history yet to spot weekly patterns. Check back after a few days of readings."
            : "Weekly patterns aren't available right now."
        )
      );
      return;
    }

    const live = liveLocation();
    const byOccupancy = [...rows].sort((a, b) => a.avgQueueLength - b.avgQueueLength);
    // Don't recommend an hour the location closes partway through: it's
    // only "quiet" because people are leaving.
    const fullHours = byOccupancy.filter((r) => openWholeHour(live, r.dayOfWeek, r.hour));
    const best = (fullHours.length ? fullHours : byOccupancy)[0];
    const worst = byOccupancy[byOccupancy.length - 1];

    const perDay = averageFieldByDay(rows, "avgQueueLength");
    let quietDay = null;
    let busyDay = null;
    perDay.forEach((v, day) => {
      if (v === null) return;
      if (quietDay === null || v < perDay[quietDay]) quietDay = day;
      if (busyDay === null || v > perDay[busyDay]) busyDay = day;
    });

    grid.appendChild(
      buildInsight(
        "Best time to go",
        slotLabel(best),
        statusKeyFor(best.avgQueueLength, live),
        aboutOccupancyPhrase(best.avgQueueLength, live)
      )
    );
    grid.appendChild(
      buildInsight(
        "Busiest time",
        slotLabel(worst),
        statusKeyFor(worst.avgQueueLength, live),
        aboutOccupancyPhrase(worst.avgQueueLength, live)
      )
    );
    if (quietDay !== null) {
      grid.appendChild(
        buildInsight(
          "Quietest day",
          DAY_NAMES[quietDay],
          statusKeyFor(perDay[quietDay], live),
          dayMeta(rows, quietDay, perDay[quietDay], live)
        )
      );
    }
    if (busyDay !== null) {
      grid.appendChild(
        buildInsight(
          "Busiest day",
          DAY_NAMES[busyDay],
          statusKeyFor(perDay[busyDay], live),
          dayMeta(rows, busyDay, perDay[busyDay], live)
        )
      );
    }
  }

  function hourShort(h) {
    if (h === 0) return "12a";
    if (h < 12) return h + "a";
    if (h === 12) return "12p";
    return h - 12 + "p";
  }

  function renderHeatmap(rows) {
    const root = el("heatmap");
    clear(root);

    if (!state.demoMode && !state.peakAttempted) {
      const sk = make("div", "skeleton");
      sk.style.height = "220px";
      root.appendChild(sk);
      return;
    }

    if (rows.length === 0) {
      root.appendChild(
        make(
          "p",
          "empty",
          state.serverReachable ? "No weekly history yet." : "Heatmap isn't available right now."
        )
      );
      return;
    }

    let minHour = 23;
    let maxHour = 0;
    let maxQueue = 0;
    const lookup = {};
    rows.forEach((r) => {
      minHour = Math.min(minHour, r.hour);
      maxHour = Math.max(maxHour, r.hour);
      maxQueue = Math.max(maxQueue, r.avgQueueLength);
      lookup[r.dayOfWeek * 24 + r.hour] = r;
    });
    const hourCount = maxHour - minHour + 1;
    const live = liveLocation();

    const grid = make("div", "heatmap__grid");
    grid.style.gridTemplateColumns = "40px repeat(" + hourCount + ", minmax(0, 1fr))";
    grid.setAttribute("role", "img");
    grid.setAttribute(
      "aria-label",
      "Heatmap of how packed it typically is by day of week and hour. Hover a cell for details."
    );

    grid.appendChild(make("span", "heatmap__corner"));
    for (let h = minHour; h <= maxHour; h++) {
      grid.appendChild(
        make(
          "span",
          "heatmap__hour" + ((h - minHour) % 2 === 1 ? " heatmap__hour--odd" : ""),
          hourShort(h)
        )
      );
    }

    WEEK_ORDER.forEach((day) => {
      grid.appendChild(make("span", "heatmap__day", DAY_SHORT[day]));
      for (let h = minHour; h <= maxHour; h++) {
        const row = lookup[day * 24 + h];
        const cell = make("span", "heatmap__cell");
        if (row) {
          const bin = maxQueue > 0 ? Math.max(1, Math.ceil((row.avgQueueLength / maxQueue) * 5)) : 1;
          cell.classList.add("heatmap__cell--data", "heatmap__cell--v" + bin);
          cell.dataset.title = slotLabel(row);
          const key = statusKeyFor(row.avgQueueLength, live);
          cell.dataset.body = statusInfo(key).label + " · " + aboutOccupancyPhrase(row.avgQueueLength, live);
          cell.setAttribute("tabindex", "0");
          cell.setAttribute("aria-label", cell.dataset.title + ": " + cell.dataset.body);
        }
        grid.appendChild(cell);
      }
    });
    root.appendChild(grid);

    const legend = make("div", "heatmap__legend");
    legend.appendChild(make("span", null, "Quieter"));
    for (let i = 1; i <= 5; i++) {
      const sw = make("span", "heatmap__legend-swatch");
      sw.style.background = "var(--ramp-" + i + ")";
      legend.appendChild(sw);
    }
    legend.appendChild(make("span", null, "Busier"));
    root.appendChild(legend);
  }

  function wireHeatmapTooltip() {
    const root = el("heatmap");
    const tip = el("heatmap-tip");
    const panel = root.parentElement;

    function show(cell) {
      clear(tip);
      tip.appendChild(make("strong", null, cell.dataset.title));
      tip.appendChild(document.createTextNode(cell.dataset.body));
      tip.hidden = false;
      const c = cell.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      tip.style.left = c.left - p.left + c.width / 2 + "px";
      tip.style.top = c.top - p.top + "px";
    }

    function hide() {
      tip.hidden = true;
    }

    root.addEventListener("mouseover", (e) => {
      const cell = e.target.closest(".heatmap__cell--data");
      if (cell) show(cell);
    });
    root.addEventListener("mouseout", (e) => {
      if (e.target.closest(".heatmap__cell--data")) hide();
    });
    root.addEventListener("focusin", (e) => {
      const cell = e.target.closest(".heatmap__cell--data");
      if (cell) show(cell);
    });
    root.addEventListener("focusout", hide);
  }

  function renderDayChart(rows) {
    const canvas = el("day-chart");
    const message = el("day-chart-message");

    if (!state.demoMode && !state.peakAttempted) {
      showChartSkeleton(canvas, message);
      return;
    }

    const perDay = averageFieldByDay(rows, "avgQueueLength");
    const hasAny = perDay.some((v) => v !== null);
    if (!hasAny) {
      showChartMessage(
        canvas,
        message,
        state.serverReachable ? "No weekly history yet." : "Chart isn't available right now."
      );
      return;
    }

    const today = new Date().getDay();
    const labels = WEEK_ORDER.map((d) => DAY_SHORT[d]);
    const live = liveLocation();
    const values = WEEK_ORDER.map((d) => (perDay[d] === null ? null : percentFull(perDay[d], live)));
    // Today's bar in gold, the rest in Rollins blue.
    const colors = WEEK_ORDER.map((d) => (d === today ? "#FAB20B" : "#27409B"));

    canvas.hidden = false;
    message.hidden = true;
    WaitChart.renderByDay(canvas, labels, values, colors);
  }

  function renderWeekly() {
    const rows = patternRows();
    renderInsights(rows);
    renderHeatmap(rows);
    renderDayChart(rows);
  }

  // ---------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------

  function markReachable(reachable) {
    state.serverReachable = reachable;
    setConnectionBanner(reachable);
  }

  async function refreshStatus() {
    try {
      state.status = await Api.getStatus();
      state.lastStatusAt = new Date();
      markReachable(true);
    } catch (e) {
      markReachable(false);
    }
    state.statusAttempted = true;
    // Keep the made-up preview in step with the clock (opening/closing).
    if (state.demoMode) state.demo = buildDemoData();
    renderVenueCards();
    renderTrendChart();
    updateLastUpdatedLabel();
  }

  async function refreshSnapshots() {
    try {
      state.snapshots = await Api.getRecentSnapshots();
      markReachable(true);
    } catch (e) {
      markReachable(false);
    }
    renderTrendChart();
  }

  async function refreshProjection() {
    try {
      state.projection = await Api.getProjection();
      markReachable(true);
    } catch (e) {
      markReachable(false);
    }
    renderProjection();
  }

  async function refreshPeakTimes() {
    try {
      state.peak = await Api.getPeakTimes();
      markReachable(true);
    } catch (e) {
      markReachable(false);
    }
    state.peakAttempted = true;
    renderWeekly();
  }

  function renderLoadingState() {
    renderVenueCards();
    renderTrendChart();

    const list = el("projection-list");
    clear(list);
    for (let i = 0; i < 6; i++) list.appendChild(make("div", "skeleton skeleton--row"));

    renderWeekly();
    updateLastUpdatedLabel();
  }

  // ---------------------------------------------------------------
  // Footer "Demo data" toggle — swaps in made-up sample data for a quick
  // preview. Purely client-side: no network call, no effect on the real
  // feed running underneath.
  // ---------------------------------------------------------------

  function setDemoToggleUi(checked) {
    el("demo-data-toggle").setAttribute("aria-checked", checked ? "true" : "false");
    el("demo-data-label").textContent = "Demo data: " + (checked ? "on" : "off");
    el("demo-data-hint").textContent = checked
      ? "Showing made-up sample data for a quick preview — not the real feed. Turn off to see the real status again."
      : "Preview the page with made-up sample data. Nothing is sent to the server.";
  }

  function wireDemoToggle() {
    const toggle = el("demo-data-toggle");
    if (!toggle) return;

    toggle.addEventListener("click", () => {
      state.demoMode = !state.demoMode;
      if (state.demoMode) state.demo = buildDemoData();
      setDemoToggleUi(state.demoMode);
      renderVenueCards();
      renderTrendChart();
      renderProjection();
      renderWeekly();
    });
  }

  function init() {
    renderBrandLogo();
    fillLiveName();
    wireHeatmapTooltip();
    wireDemoToggle();
    renderLoadingState();

    refreshStatus();
    refreshSnapshots();
    refreshProjection();
    refreshPeakTimes();

    // Status polling also re-renders the cards, which keeps the
    // open/closed text (and any special-hours override) in step with the
    // clock and the calendar.
    setInterval(refreshStatus, CFG.statusPollMs);
    setInterval(refreshSnapshots, CFG.statusPollMs);
    setInterval(refreshProjection, CFG.analyticsPollMs);
    setInterval(refreshPeakTimes, CFG.analyticsPollMs);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
