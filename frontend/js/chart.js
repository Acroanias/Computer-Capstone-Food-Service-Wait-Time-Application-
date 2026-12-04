// Small wrapper so app.js never has to touch the Chart.js API directly.
// Two charts live here: recent occupancy (line) and average occupancy by
// day (bars), both as percent of seats filled.
const WaitChart = (() => {
  const instances = {};
  const FONT = { family: "'Metropolis', 'Montserrat', sans-serif", size: 11 };
  const TICK_COLOR = "#5B6072";
  const GRID_COLOR = "#E7EBF5";
  const TOOLTIP_BG = "#16255e";

  function hexToRgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function prefersReducedMotion() {
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function animationMs() {
    return prefersReducedMotion() ? 0 : 350;
  }

  function tooltipBase() {
    return {
      cornerRadius: 10,
      padding: 10,
      displayColors: false,
      backgroundColor: TOOLTIP_BG,
      titleFont: { family: FONT.family, size: 11 },
      bodyFont: { family: FONT.family, size: 12, weight: "600" }
    };
  }

  // Top-to-bottom gradient from a tint of the line color to transparent.
  function buildGradientFill(lineColorHex) {
    return (context) => {
      const { ctx, chartArea } = context.chart;
      if (!chartArea) return hexToRgba(lineColorHex, 0.18);
      const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
      gradient.addColorStop(0, hexToRgba(lineColorHex, 0.28));
      gradient.addColorStop(1, hexToRgba(lineColorHex, 0));
      return gradient;
    };
  }

  function percentTick(value) {
    return value + "%";
  }

  // Same rounding as the rest of the page: nearest 5, shown with "~".
  function approx(value) {
    if (value <= 0) return "0%";
    const r = Math.round(value / 5) * 5;
    return r === 0 ? "under 5%" : "~" + Math.min(100, r) + "%";
  }

  // points: [{ label: "2:15 PM", percent: 42 }, ...] — percent of seats filled.
  function renderTrend(canvas, points, lineColorHex) {
    const labels = points.map((p) => p.label);
    const data = points.map((p) => p.percent);
    const fillColor = buildGradientFill(lineColorHex);
    const key = canvas.id;

    if (instances[key]) {
      const chart = instances[key];
      chart.data.labels = labels;
      chart.data.datasets[0].data = data;
      chart.data.datasets[0].borderColor = lineColorHex;
      chart.data.datasets[0].pointHoverBackgroundColor = lineColorHex;
      chart.data.datasets[0].backgroundColor = fillColor;
      chart.options.animation.duration = animationMs();
      chart.update();
      return;
    }

    instances[key] = new Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Percent full",
            data,
            fill: true,
            tension: 0.4,
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBorderWidth: 2,
            pointHoverBorderColor: "#ffffff",
            pointHoverBackgroundColor: lineColorHex,
            borderColor: lineColorHex,
            backgroundColor: fillColor
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: animationMs() },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: Object.assign(tooltipBase(), {
            callbacks: {
              label: (ctx) => approx(ctx.parsed.y) + " full"
            }
          })
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { autoSkip: true, maxTicksLimit: 6, color: TICK_COLOR, font: FONT }
          },
          y: {
            beginAtZero: true,
            suggestedMax: 100,
            border: { display: false },
            grid: { color: GRID_COLOR },
            ticks: { maxTicksLimit: 5, color: TICK_COLOR, font: FONT, callback: percentTick }
          }
        }
      }
    });
  }

  // labels: ["Mon", ...]; values: [3.2, null, ...]; colors: one per bar
  function renderByDay(canvas, labels, values, colors) {
    const key = canvas.id;

    if (instances[key]) {
      const chart = instances[key];
      chart.data.labels = labels;
      chart.data.datasets[0].data = values;
      chart.data.datasets[0].backgroundColor = colors;
      chart.options.animation.duration = animationMs();
      chart.update();
      return;
    }

    instances[key] = new Chart(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Average percent full",
            data: values,
            backgroundColor: colors,
            maxBarThickness: 24,
            borderRadius: { topLeft: 4, topRight: 4 },
            borderSkipped: "bottom"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: animationMs() },
        plugins: {
          legend: { display: false },
          tooltip: Object.assign(tooltipBase(), {
            callbacks: {
              label: (ctx) =>
                ctx.parsed.y === null ? "No data" : approx(ctx.parsed.y) + " full on average"
            }
          })
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: TICK_COLOR, font: FONT }
          },
          y: {
            beginAtZero: true,
            suggestedMax: 100,
            border: { display: false },
            grid: { color: GRID_COLOR },
            ticks: { maxTicksLimit: 5, color: TICK_COLOR, font: FONT, callback: percentTick }
          }
        }
      }
    });
  }

  function destroy(canvas) {
    const key = canvas.id;
    if (instances[key]) {
      instances[key].destroy();
      delete instances[key];
    }
  }

  return { renderTrend, renderByDay, destroy };
})();
