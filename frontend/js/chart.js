// Small wrapper so app.js never has to touch the Chart.js API directly.
// Two charts live here: the recent crowd-size trend (line) and average
// crowd by day (bars) — both about how packed it is, not estimated minutes.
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

  // points: [{ label: "2:15 PM", count: 5 }, ...] — count is people in line.
  function renderTrend(canvas, points, lineColorHex) {
    const labels = points.map((p) => p.label);
    const data = points.map((p) => p.count);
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
            label: "People in line",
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
              label: (ctx) =>
                Math.round(ctx.parsed.y) + (ctx.parsed.y === 1 ? " person in line" : " people in line")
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
            border: { display: false },
            grid: { color: GRID_COLOR },
            ticks: { maxTicksLimit: 4, color: TICK_COLOR, font: FONT }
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
            label: "Average crowd (people in line)",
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
                ctx.parsed.y === null ? "No data" : ctx.parsed.y.toFixed(1) + " people on average"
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
            border: { display: false },
            grid: { color: GRID_COLOR },
            ticks: { maxTicksLimit: 4, color: TICK_COLOR, font: FONT }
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
