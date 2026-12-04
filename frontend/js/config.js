// Everything a non-developer might want to change lives in this file.
window.APP_CONFIG = {
  // Where the kiosk server is running. Change the host if the page is served
  // from a different machine than the server.
<<<<<<< HEAD
  apiBaseUrl: "http://localhost:7070",
=======
  apiBaseUrl: "https://thesaurus-palace-grass-chat.trycloudflare.com",
>>>>>>> c766090674befd7a1211922672d56912892a1add

  // How often to refresh (milliseconds).
  statusPollMs: 60000,
  analyticsPollMs: 5 * 60000,
  requestTimeoutMs: 8000,

  // Logo shown at the left of the hero (the Rollins "R" anchor mark).
  // Swap the file in assets/ or point this somewhere else. Set to null to
  // show a text-only "R" instead.
  logoSrc: "assets/rollins-logo.png",

  // The sensor counts people entering and leaving, so the server's count is
  // how many people are INSIDE right now (there is no line). The page turns
  // that into "% full" using each location's `capacity` (seats), and picks
  // the status word from these fractions of capacity:
  //   below moderate -> Quiet, moderate..busy -> Moderate,
  //   busy..veryBusy -> Busy, veryBusy and up -> Very Busy.
  // The server's own light/moderate/heavy level is ignored.
  occupancyThresholds: { moderate: 0.35, busy: 0.6, veryBusy: 0.85 },

  // Dining locations, in display order. The FIRST location with `live: true`
  // is the one the kiosk sensor reports on; everything else shows hours only
  // until it gets a sensor (the footer "Demo data" switch previews all four).
  //
  // capacity: number of seats, used for "% full". Only The Marketplace's
  // (495) is confirmed; the three cafés' numbers are estimates — replace
  // them with real seat counts when known.
  //
  // hours: a list of windows. days uses 0 = Sunday ... 6 = Saturday. A day
  // can appear in more than one window (e.g. Breakfast/Lunch/Dinner) — each
  // window may carry an optional `label` for that meal period. Omit a day
  // from every window to mark it closed.
  //
  // specialHours (optional): a temporary override for a date range, e.g.
  // holiday/break hours. `startDate`/`endDate` are inclusive "YYYY-MM-DD"
  // local dates. While today falls in that range, its `hours` (same shape as
  // above; an empty array means closed every day) replaces the location's
  // regular hours everywhere on the page, and a small notice names the
  // override by `label`. The override is checked against "today" on every
  // render, so the page automatically reverts to the regular schedule the
  // day after `endDate` with no further edits needed.
  //
  // Source: rollins.edu dining hours page, updated 2026-11-16.
  locations: [
    {
      id: "marketplace",
      name: "The Marketplace",
      building: "Skillman Dining Hall",
      description:
        "The main dining hall, known as the CC: all-you-can-eat stations for pizza and pasta, international cuisine, vegan fare, and allergen-friendly options, with views of Lake Virginia.",
      live: true,
      capacity: 495,
      hours: [
        { days: [1, 2, 3, 4], open: "07:15", close: "10:00", label: "Breakfast" },
        { days: [1, 2, 3, 4], open: "11:30", close: "14:00", label: "Lunch" },
        { days: [1, 2, 3, 4], open: "17:30", close: "21:30", label: "Dinner" },
        { days: [5], open: "07:15", close: "10:00", label: "Breakfast" },
        { days: [5], open: "11:30", close: "14:00", label: "Lunch" },
        { days: [5], open: "17:30", close: "19:30", label: "Dinner" },
        { days: [6], open: "09:00", close: "14:00", label: "Brunch" },
        { days: [6], open: "17:30", close: "19:30", label: "Dinner" },
        { days: [0], open: "09:00", close: "14:00", label: "Brunch" },
        { days: [0], open: "17:30", close: "20:30", label: "Dinner" }
      ],
      specialHours: {
        startDate: "2026-11-24",
        endDate: "2026-11-29",
        label: "Thanksgiving Break",
        hours: [
          { days: [2], open: "07:15", close: "10:00", label: "Breakfast" },
          { days: [2], open: "11:30", close: "14:00", label: "Lunch" },
          { days: [2], open: "17:30", close: "20:30", label: "Dinner" },
          { days: [3, 4, 5, 6], open: "10:00", close: "13:00", label: "Brunch" },
          { days: [3, 4, 5, 6], open: "17:00", close: "18:30", label: "Dinner" },
          { days: [0], open: "10:00", close: "13:00", label: "Brunch" },
          { days: [0], open: "17:30", close: "20:30", label: "Dinner" }
        ]
      }
    },
    {
      id: "grind-cafe",
      name: "The Grind Café",
      building: "Olin Library, 1st floor",
      description:
        "A cafe and eatery that makes it easy to grab a quick bite or drink between classes: custom coffee, boba tea, lemonade, and smoothies, plus grab-and-go sandwiches and bakery items.",
      live: false,
      capacity: 40,
      hours: [
        { days: [1, 2, 3, 4], open: "09:00", close: "20:00" },
        { days: [5], open: "09:00", close: "17:00" }
      ],
      specialHours: {
        startDate: "2026-11-23",
        endDate: "2026-11-27",
        label: "Thanksgiving Break",
        hours: []
      }
    },
    {
      id: "bush-cafe",
      name: "Bush Café",
      building: "Bush Science Center atrium",
      description:
        "A full espresso bar serving coffee, tea, smoothies, and other drinks, with to-go sandwiches and salads for between classes.",
      live: false,
      capacity: 30,
      hours: [
        { days: [1, 2, 3, 4], open: "07:30", close: "18:00" },
        { days: [5], open: "07:30", close: "14:00" }
      ],
      specialHours: {
        startDate: "2026-11-23",
        endDate: "2026-11-29",
        label: "Thanksgiving Break",
        hours: []
      }
    },
    {
      id: "tarpotle",
      name: "Tarpotle",
      building: "East End Neighborhood",
      description:
        "Student-favorite café with Mexican-inspired fare: made-to-order tacos, burritos, bowls, quesadillas, and nachos, plus empanadas and quesitos.",
      live: false,
      capacity: 50,
      hours: [{ days: [1, 2, 3, 4, 5], open: "07:30", close: "21:00" }],
      specialHours: {
        startDate: "2026-11-23",
        endDate: "2026-11-27",
        label: "Thanksgiving Break",
        hours: []
      }
    }
  ]
};
