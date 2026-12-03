// Thin fetch wrapper around the kiosk server's read-only (GET) endpoints.
// This file never calls a POST endpoint on purpose.
const Api = (() => {
  async function getJson(path) {
    const base = window.APP_CONFIG.apiBaseUrl.replace(/\/$/, "");
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      window.APP_CONFIG.requestTimeoutMs
    );

    try {
      const res = await fetch(base + path, {
        method: "GET",
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error("Server responded with HTTP " + res.status);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getStatus: () => getJson("/api/status"),
    getRecentSnapshots: () => getJson("/api/snapshots/recent"),
    getProjection: () => getJson("/api/analytics/projection"),
    getPeakTimes: () => getJson("/api/analytics/peak")
  };
})();
