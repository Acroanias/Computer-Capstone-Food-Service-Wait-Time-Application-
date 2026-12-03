(function () {
  const CFG = window.APP_CONFIG;

  // The four words shown on the page, keyed by an internal status key.
  // The server reports light / moderate / heavy; statusKeyFor() maps those
  // (plus queue length) onto these.
  const STATUS = {
    quiet: {
      label: "Quiet",
      hint: "Walk right in. Plenty of room.",
      fill: 1,
      line: "#5C7FD6"
    },
    moderate: {
      label: "Moderate",
      hint: "Filling up, but there's room.",
      fill: 2,
      line: "#27409B"
    },
    busy: {
      label: "Busy",
      hint: "Crowded. Expect a line.",
      fill: 3,
      line: "#E0960A"
    },
    "very-busy": {
      label: "Very Busy",
      hint: "Very crowded. Consider another spot or a later time.",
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
    // these fields instead of the real ones. Real polling keeps running
    // underneath untouched, so turning demo mode off instantly shows
    // whatever the real feed most recently reported.
    demoMode: false,
    demoStatus: null,
    demoSnapshots: null,
    demoProjection: null,
    demoPeak: null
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

  // Server tier + queue length -> one of the five status keys.
  function statusKeyFor(level, queueLength) {
    if (level === "light") return "quiet";
    if (level === "moderate") return "moderate";
    if (level === "heavy") {
      return isNum(queueLength) && queueLength >= CFG.veryBusyQueueMin
        ? "very-busy"
        : "busy";
    }
    return "unknown";
  }

  function statusInfo(key) {
    return STATUS[key] || STATUS.unknown;
  }

  function queuePhrase(queueLength) {
    if (!isNum(queueLength) || queueLength < 0) return null;
    if (queueLength === 0) return "No one in line";
    if (queueLength === 1) return "1 person in line";
    return Math.round(queueLength) + " people in line";
  }

  function aboutQueuePhrase(queueLength) {
    if (!isNum(queueLength)) return "";
    if (queueLength < 0.5) return "usually no line";
    const rounded = Math.round(queueLength);
    return "about " + rounded + (rounded === 1 ? " person" : " people") + " in line on average";
  }

  function liveLocation() {
    const list = CFG.locations || [];
    return list.find((l) => l.live) || null;
  }

  function effectiveStatus() {
    return state.demoMode ? state.demoStatus : state.status;
  }

  function effectiveSnapshots() {
    return state.demoMode ? state.demoSnapshots : state.snapshots;
  }

  function effectiveProjection() {
    return state.demoMode ? state.demoProjection : state.projection;
  }

  function effectivePeak() {
    return state.demoMode ? state.demoPeak : state.peak;
  }

  // ---------------------------------------------------------------
  // Made-up demo data. Shapes match the server's real responses, but every
  // number here is invented client-side — nothing here ever touches the
  // network.
  // ---------------------------------------------------------------

  function fakeHourLabel(hour) {
    if (hour === 0) return "12 AM";
    if (hour < 12) return hour + " AM";
    if (hour === 12) return "12 PM";
    return hour - 12 + " PM";
  }

  function fakeLevel(queueLength) {
    return queueLength <= 3 ? "light" : queueLength <= 8 ? "moderate" : "heavy";
  }

  function buildFakeStatus() {
    const queueLength = 9; // a representative "moderate/busy" preview value
    const avgServiceSeconds = 38;
    const waitSeconds = queueLength * avgServiceSeconds;
    return {
      queueLength,
      waitSeconds,
      waitMinutes: Math.round((waitSeconds / 60) * 10) / 10,
      avgServiceSeconds,
      capacityLevel: fakeLevel(queueLength)
    };
  }

  function buildFakeSnapshots() {
    const now = new Date();
    const rows = [];
    for (let i = 0; i < 20; i++) {
      const queueLength = Math.max(0, Math.round(5 + Math.sin(i / 2) * 4));
      const ts = new Date(now.getTime() - i * 6 * 60000);
      rows.push({
        id: 100 - i,
        queueLength,
        avgServiceSeconds: 42,
        waitSeconds: queueLength * 42,
        capacityLevel: fakeLevel(queueLength),
        dayOfWeek: ts.getDay(),
        hour: ts.getHours(),
        timestamp: dateKey(ts) + " " + String(ts.getHours()).padStart(2, "0") + ":" + String(ts.getMinutes()).padStart(2, "0") + ":00"
      });
    }
    return rows;
  }

  function fakeQueueForHour(hour, dayFactor) {
    let q = 1.5;
    q += 7 * Math.exp(-Math.pow(hour - 12.3, 2) / 1.6); // lunch bump
    q += 5 * Math.exp(-Math.pow(hour - 18, 2) / 1.8); // dinner bump
    return Math.round(q * (dayFactor || 1) * 10) / 10;
  }

  function buildFakeProjection() {
    const now = new Date();
    const hours = [];
    for (let i = 0; i < 6; i++) {
      const slot = new Date(now.getTime() + i * 3600000);
      const hour = slot.getHours();
      const queueLength = fakeQueueForHour(hour);
      hours.push({
        dayOfWeek: slot.getDay(),
        dayName: DAY_NAMES[slot.getDay()],
        hour,
        hourLabel: fakeHourLabel(hour),
        hasData: true,
        projectedQueueLength: queueLength,
        projectedWaitMinutes: Math.round(((queueLength * 42) / 60) * 10) / 10,
        capacityLevel: fakeLevel(Math.round(queueLength)),
        samples: 24
      });
    }
    return { basedOn: "made-up demo data", hours };
  }

  function buildFakePeak() {
    const pattern = [];
    for (let day = 0; day < 7; day++) {
      const weekend = day === 0 || day === 6;
      const dayFactor = (weekend ? 0.55 : 1) * (day === 2 || day === 3 ? 1.25 : 1);
      const startHour = weekend ? 10 : 7;
      const endHour = weekend ? 19 : 20;
      for (let hour = startHour; hour <= endHour; hour++) {
        const avgQueueLength = fakeQueueForHour(hour, dayFactor);
        pattern.push({
          dayOfWeek: day,
          dayName: DAY_NAMES[day],
          hour,
          hourLabel: fakeHourLabel(hour),
          avgQueueLength,
          avgWaitMinutes: Math.round(((avgQueueLength * 42) / 60) * 10) / 10,
          capacityLevel: fakeLevel(Math.round(avgQueueLength)),
          samples: weekend ? 9 : 24
        });
      }
    }
    return { pattern };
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

  function buildStatusForLocation(location) {
    if (!location.live) {
      return buildStatusBlock({
        off: true,
        statusKey: "unknown",
        word: "No sensor yet",
        hint: "Live crowd data for this location is on the way."
      });
    }

    const status = effectiveStatus();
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

    const key = statusKeyFor(status.capacityLevel, status.queueLength);
    const info = statusInfo(key);
    return buildStatusBlock({
      off: false,
      statusKey: key,
      word: info.label,
      hint: info.hint,
      countText: queuePhrase(status.queueLength)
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

    if (Array.isArray(location.features) && location.features.length) {
      const chips = make("div", "chips");
      location.features.forEach((f) => chips.appendChild(make("span", "chip", f)));
      aside.appendChild(chips);
    }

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

    const main = make("div", "venue__main");

    const head = make("div", "venue__head");
    const title = make("div");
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
        "live-badge" + (location.live ? " live-badge--on" : ""),
        location.live ? "Live" : "Soon"
      )
    );
    main.appendChild(head);
    main.appendChild(buildStatusForLocation(location));
    card.appendChild(main);

    card.appendChild(buildDetails(location, now));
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

    const points = snapshots
      .map((row) => ({
        date: parseServerTimestamp(row.timestamp),
        count: isNum(row.queueLength) ? row.queueLength : null
      }))
      .filter((p) => p.date && isNum(p.count))
      .sort((a, b) => a.date - b.date)
      .map((p) => ({ label: formatClockTime(p.date), count: p.count }));

    if (points.length === 0) {
      showChartMessage(canvas, message, "No recent readings yet.");
      return;
    }

    canvas.hidden = false;
    message.hidden = true;
    const currentStatus = effectiveStatus();
    const key = currentStatus
      ? statusKeyFor(currentStatus.capacityLevel, currentStatus.queueLength)
      : "unknown";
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

    const maxQueue = hours.reduce(
      (m, h) => (h.hasData && isNum(h.projectedQueueLength) ? Math.max(m, h.projectedQueueLength) : m),
      0
    );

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
        const key = statusKeyFor(hour.capacityLevel, hour.projectedQueueLength);
        const bar = make("div", "projection-row__bar is-" + key);
        const fill = make("div", "projection-row__fill");
        const pct =
          maxQueue > 0 && isNum(hour.projectedQueueLength)
            ? Math.max(6, Math.round((hour.projectedQueueLength / maxQueue) * 100))
            : 6;
        fill.style.setProperty("--w", pct + "%");
        bar.appendChild(fill);
        row.appendChild(bar);
        row.appendChild(make("span", "badge is-" + key, statusInfo(key).label));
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

  // The status word for a whole day = the status of its most-crowded hour.
  function dayStatusKey(rows, day) {
    let peak = null;
    rows.forEach((r) => {
      if (r.dayOfWeek !== day) return;
      if (!peak || r.avgQueueLength > peak.avgQueueLength) peak = r;
    });
    return peak ? statusKeyFor(peak.capacityLevel, peak.avgQueueLength) : "unknown";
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

    const byCrowd = [...rows].sort((a, b) => a.avgQueueLength - b.avgQueueLength);
    const best = byCrowd[0];
    const worst = byCrowd[byCrowd.length - 1];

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
        statusKeyFor(best.capacityLevel, best.avgQueueLength),
        aboutQueuePhrase(best.avgQueueLength)
      )
    );
    grid.appendChild(
      buildInsight(
        "Worst time to go",
        slotLabel(worst),
        statusKeyFor(worst.capacityLevel, worst.avgQueueLength),
        aboutQueuePhrase(worst.avgQueueLength)
      )
    );
    if (quietDay !== null) {
      grid.appendChild(
        buildInsight(
          "Quietest day",
          DAY_NAMES[quietDay],
          dayStatusKey(rows, quietDay),
          aboutQueuePhrase(perDay[quietDay])
        )
      );
    }
    if (busyDay !== null) {
      grid.appendChild(
        buildInsight(
          "Busiest day",
          DAY_NAMES[busyDay],
          dayStatusKey(rows, busyDay),
          aboutQueuePhrase(perDay[busyDay])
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
          const key = statusKeyFor(row.capacityLevel, row.avgQueueLength);
          cell.dataset.body =
            statusInfo(key).label + " · " + Math.round(row.avgQueueLength) + " people on average";
          cell.setAttribute("tabindex", "0");
          cell.setAttribute("aria-label", cell.dataset.title + ": " + cell.dataset.body);
        }
        grid.appendChild(cell);
      }
    });
    root.appendChild(grid);

    const legend = make("div", "heatmap__legend");
    legend.appendChild(make("span", null, "Less crowded"));
    for (let i = 1; i <= 5; i++) {
      const sw = make("span", "heatmap__legend-swatch");
      sw.style.background = "var(--ramp-" + i + ")";
      legend.appendChild(sw);
    }
    legend.appendChild(make("span", null, "More crowded"));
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
    const values = WEEK_ORDER.map((d) =>
      perDay[d] === null ? null : Math.round(perDay[d] * 10) / 10
    );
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
      if (state.demoMode) {
        state.demoStatus = buildFakeStatus();
        state.demoSnapshots = buildFakeSnapshots();
        state.demoProjection = buildFakeProjection();
        state.demoPeak = buildFakePeak();
      }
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
