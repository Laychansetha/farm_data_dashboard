/* ============================================================
   charts.js  —  All Chart.js v4 chart definitions
   Clean, filter-reactive, mathematically verified renderers.
   ============================================================ */

var Charts = (function () {
  'use strict';

  var instances = {};

  // ── Global defaults ─────────────────────────────────────────
  function initDefaults() {
    Chart.defaults.color              = '#9BAAC5';
    Chart.defaults.borderColor        = 'rgba(255,255,255,0.06)';
    Chart.defaults.font.family        = "'Inter', system-ui, sans-serif";
    Chart.defaults.font.size          = 11.5;
    Chart.defaults.plugins.legend.labels.boxWidth  = 10;
    Chart.defaults.plugins.legend.labels.boxHeight = 10;
    Chart.defaults.plugins.legend.labels.padding   = 14;
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.pointStyle = 'circle';
    Chart.defaults.plugins.tooltip.backgroundColor = '#1C2640';
    Chart.defaults.plugins.tooltip.borderColor     = 'rgba(255,255,255,0.12)';
    Chart.defaults.plugins.tooltip.borderWidth     = 1;
    Chart.defaults.plugins.tooltip.padding         = 10;
    Chart.defaults.plugins.tooltip.titleFont       = { size: 12, weight: '600' };
    Chart.defaults.plugins.tooltip.bodyFont        = { size: 11.5 };
    Chart.defaults.animation.duration              = 450;
    Chart.defaults.animation.easing                = 'easeOutQuart';
  }

  // ── Instance registry ────────────────────────────────────────
  function destroy(id) {
    if (instances[id]) { instances[id].destroy(); delete instances[id]; }
  }

  function create(id, config) {
    destroy(id);
    var el = document.getElementById(id);
    if (!el) return null;
    instances[id] = new Chart(el.getContext('2d'), config);
    return instances[id];
  }

  // ── Colour palettes ──────────────────────────────────────────
  var SITE_COLORS = {
    'Mondolkiri':   '#F59E0B',
    'Preah Vihear': '#10B981',
    'Prey Lang':    '#818CF8',
    'Ratanakiri':   '#F87171',
    'Siem Pang':    '#38BDF8',
    'Unknown':      '#6B7280',
  };

  var CERT_COLORS = {
    'Organic':      '#00D4A8',
    'New Organic':  '#4ADE80',
    'Ibis I':       '#60A5FA',
    'Ibis II':      '#93C5FD',
    'WF':           '#A78BFA',
    'Adhoc':        '#F59E0B',
    'Unknown':      '#6B7280',
  };

  var GRADE_COLORS = {
    'A1': '#00D4A8', 'A2': '#34D399', 'A': '#6EE7B7',
    'B1': '#60A5FA', 'B2': '#93C5FD', 'B': '#F59E0B',
    'Ungraded': '#6B7280', 'Unknown': '#6B7280',
  };

  var COLOR_PALETTE_GRAIN = {
    'Good': '#00D4A8',
    'Medium': '#F59E0B',
    'Slightly Dull': '#A78BFA',
    'Dark': '#F87171',
    'Not Recorded': '#6B7280',
  };

  var YEAR_PALETTE = ['#00D4A8', '#38BDF8', '#F59E0B', '#A78BFA', '#F87171', '#4ADE80', '#FB923C', '#EC4899'];

  function alpha(hex, a) {
    var h = (hex || '#6B7280').replace('#', '');
    if (h.length !== 6) return 'rgba(107,114,128,' + a + ')';
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  var gridOpts = {
    color: 'rgba(255,255,255,0.05)',
    drawBorder: false,
  };

  function yAxis(title, right) {
    return {
      position: right ? 'right' : 'left',
      grid: right ? { drawOnChartArea: false } : gridOpts,
      ticks: { color: '#9BAAC5', font: { size: 11 } },
      title: title ? { display: true, text: title, color: '#5A6882', font: { size: 10.5 } } : undefined,
    };
  }

  var xAxis = {
    grid: gridOpts,
    ticks: { color: '#9BAAC5', font: { size: 11 } },
  };

  function doughnutPctTooltip() {
    return {
      callbacks: {
        label: function (ctx) {
          var total = ctx.dataset.data.reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
          var pct = total ? (ctx.parsed / total * 100).toFixed(1) : '0.0';
          return ' ' + ctx.label + ': ' + ctx.parsed.toLocaleString() + ' (' + pct + '%)';
        }
      }
    };
  }

  // ── 1. Farmer Growth (stacked bar: new / rejoin / existing) ──
  function renderFarmerGrowth(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'New',      data: trend.map(function (d) { return d.new || 0; }),      backgroundColor: '#4ADE80', stack: 's' },
          { label: 'Rejoin',   data: trend.map(function (d) { return d.rejoin || 0; }),   backgroundColor: '#F59E0B', stack: 's' },
          { label: 'Existing', data: trend.map(function (d) { return d.existing || 0; }), backgroundColor: '#00D4A8', stack: 's' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Farmers'), { stacked: true, beginAtZero: true }) },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return ['Active Farmers: ' + (d.unique_farmers || (d.new + d.existing + d.rejoin)).toLocaleString()];
              }
            }
          }
        },
      },
    });
  }

  // ── 2. Production Trend (bar + line yield) ───────────────────
  function renderProductionTrend(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            type: 'bar', label: 'Production (MT)',
            data: trend.map(function (d) { return Math.round((d.prod_kg || 0) / 1000); }),
            backgroundColor: alpha('#00D4A8', 0.5), borderColor: '#00D4A8',
            borderWidth: 1.5, borderRadius: 4, yAxisID: 'y',
          },
          {
            type: 'line', label: 'Avg Yield (Kg/Ha)',
            data: trend.map(function (d) { return d.avg_yield || 0; }),
            borderColor: '#F59E0B', backgroundColor: alpha('#F59E0B', 0.1),
            borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#F59E0B',
            tension: 0.35, fill: true, yAxisID: 'y2',
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y:  Object.assign({}, yAxis('Production (MT)', false), { beginAtZero: true }),
          y2: Object.assign({}, yAxis('Avg Yield (Kg/Ha)', true), { beginAtZero: true }),
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return ['Planted Area: ' + (d.planted_area_ha || 0).toLocaleString() + ' Ha'];
              }
            }
          }
        },
      },
    });
  }

  // ── 3. Purchase Trend (bar + line revenue) ───────────────────
  function renderPurchaseTrend(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            type: 'bar', label: 'Volume (MT)',
            data: trend.map(function (d) { return Math.round((d.purch_kg || 0) / 1000); }),
            backgroundColor: alpha('#60A5FA', 0.5), borderColor: '#60A5FA',
            borderWidth: 1.5, borderRadius: 4, yAxisID: 'y',
          },
          {
            type: 'line', label: 'Net Revenue ($M)',
            data: trend.map(function (d) { return Math.round((d.purch_riel || 0) / 4e9 * 100) / 100; }),
            borderColor: '#A78BFA', backgroundColor: alpha('#A78BFA', 0.1),
            borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#A78BFA',
            tension: 0.35, fill: true, yAxisID: 'y2',
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y:  Object.assign({}, yAxis('Volume (MT)', false), { beginAtZero: true }),
          y2: Object.assign({}, yAxis('Net Revenue ($M)', true), { beginAtZero: true }),
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return ['Market Capture: ' + (d.capture_rate || 0).toFixed(1) + '% of production'];
              }
            }
          }
        },
      },
    });
  }

  // ── 4. Cert Doughnut ─────────────────────────────────────────
  function renderCertDoughnut(id, certCounts) {
    var labels = Object.keys(certCounts || {}).filter(function (k) { return k !== 'Unknown' && certCounts[k] > 0; });
    var data   = labels.map(function (k) { return certCounts[k]; });
    var colors = labels.map(function (k) { return CERT_COLORS[k] || '#6B7280'; });
    return create(id, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['No Data'],
        datasets: [{
          data: data.length ? data : [0],
          backgroundColor: colors.length ? colors : ['#374151'],
          borderColor: '#1C2640', borderWidth: 2, hoverOffset: 6
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11 } } },
          tooltip: doughnutPctTooltip(),
        },
      },
    });
  }

  // ── 5. Site Radar (5 differentiating axes + raw value tooltips) ─
  function renderSiteRadar(id, siteTotals) {
    var sites = Object.keys(siteTotals || {}).sort().slice(0, 6);
    if (!sites.length) {
      return create(id, {
        type: 'radar',
        data: { labels: ['Farmers', 'Production', 'Planted Area', 'Revenue', 'Avg Yield'], datasets: [] },
        options: { responsive: true, maintainAspectRatio: false }
      });
    }
    var maxFarm  = Math.max.apply(null, sites.map(function (s) { return siteTotals[s].farmers || 0; })) || 1;
    var maxProd  = Math.max.apply(null, sites.map(function (s) { return siteTotals[s].prod_kg || 0; })) || 1;
    var maxArea  = Math.max.apply(null, sites.map(function (s) { return siteTotals[s].planted_area_ha || 0; })) || 1;
    var maxRiel  = Math.max.apply(null, sites.map(function (s) { return siteTotals[s].purch_riel || 0; })) || 1;
    var maxYield = Math.max.apply(null, sites.map(function (s) { return siteTotals[s].avg_yield || 0; })) || 1;

    var datasets = sites.map(function (s, i) {
      var d = siteTotals[s];
      var c = SITE_COLORS[s] || YEAR_PALETTE[i % YEAR_PALETTE.length];
      return {
        label: s,
        data: [
          Math.round((d.farmers || 0) / maxFarm * 100),
          Math.round((d.prod_kg || 0) / maxProd * 100),
          Math.round((d.planted_area_ha || 0) / maxArea * 100),
          Math.round((d.purch_riel || 0) / maxRiel * 100),
          Math.round((d.avg_yield || 0) / maxYield * 100),
        ],
        _rawVals: [
          (d.farmers || 0).toLocaleString() + ' farmers',
          Data.kgFmt(d.prod_kg || 0),
          (d.planted_area_ha || 0).toLocaleString() + ' Ha planted',
          Data.rielFmt(d.purch_riel || 0),
          Data.numFmt(d.avg_yield || 0, 1) + ' Kg/Ha',
        ],
        borderColor: c, backgroundColor: alpha(c, 0.12),
        borderWidth: 2, pointBackgroundColor: c, pointRadius: 3,
      };
    });

    return create(id, {
      type: 'radar',
      data: { labels: ['Farmers', 'Production', 'Planted Area', 'Revenue', 'Avg Yield'], datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          r: {
            beginAtZero: true, max: 100,
            grid: { color: 'rgba(255,255,255,0.07)' },
            ticks: { display: false },
            angleLines: { color: 'rgba(255,255,255,0.07)' },
            pointLabels: { color: '#9BAAC5', font: { size: 10.5 } },
          }
        },
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 10 } } },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var rawVal = ctx.dataset._rawVals ? ctx.dataset._rawVals[ctx.dataIndex] : '';
                return ' ' + ctx.dataset.label + ': ' + rawVal + ' (' + ctx.parsed.r + '% of max)';
              }
            }
          }
        },
      },
    });
  }

  // ── 6. Farmer Status Stacked ─────────────────────────────────
  function renderFarmerStatus(id, trend) {
    return renderFarmerGrowth(id, trend);
  }

  // ── 7. Farmers by Site (grouped) ─────────────────────────────
  function renderFarmersBySite(id, siteYearData, years) {
    var sites = Object.keys(siteYearData || {}).sort();
    var datasets = years.map(function (y, i) {
      return {
        label: y,
        data: sites.map(function (s) { return (siteYearData[s][y] || {}).unique_farmers || 0; }),
        backgroundColor: alpha(YEAR_PALETTE[i % YEAR_PALETTE.length], 0.7),
        borderColor: YEAR_PALETTE[i % YEAR_PALETTE.length],
        borderWidth: 1.5, borderRadius: 3,
      };
    });
    return create(id, {
      type: 'bar',
      data: { labels: sites, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Active Farmers'), { beginAtZero: true }) },
        plugins: { legend: { position: 'top' } },
      },
    });
  }

  // ── 8. Top 15 Villages by Farmer Count (FIXED sort before slice) ──
  function renderTopVillagesFarmers(id, villageStats) {
    var top = (villageStats || []).slice()
      .sort(function (a, b) { return b.total_farmers - a.total_farmers; })
      .slice(0, 15);
    return create(id, {
      type: 'bar',
      data: {
        labels: top.map(function (v) { return v.village; }),
        datasets: [{
          label: 'Unique Farmers',
          data: top.map(function (v) { return v.total_farmers; }),
          backgroundColor: top.map(function (v) { return alpha(SITE_COLORS[v.site] || '#6B7280', 0.72); }),
          borderColor: top.map(function (v) { return SITE_COLORS[v.site] || '#6B7280'; }),
          borderWidth: 1.5, borderRadius: 3,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: Object.assign({}, xAxis, { beginAtZero: true, title: { display: true, text: 'Unique Farmers', color: '#5A6882' } }),
          y: { grid: { display: false }, ticks: { color: '#9BAAC5', font: { size: 11 } } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterLabel: function (ctx) {
                var v = top[ctx.dataIndex];
                if (!v) return '';
                return '  Site: ' + v.site + ' | Prod: ' + Data.kgFmt(v.prod_kg);
              }
            }
          }
        },
      },
    });
  }

  // ── 9. Gender doughnut (recorded Female vs Male + coverage info) ──
  function renderGender(id, farmerRecords) {
    var counts = { Female: 0, Male: 0, Unknown: 0 };
    (farmerRecords || []).forEach(function (f) {
      var g = (f.gender || 'Unknown').trim();
      if (g === 'Female' || g === 'Male') counts[g]++;
      else counts.Unknown++;
    });

    var recorded = counts.Female + counts.Male;
    var labels = recorded > 0 ? ['Female', 'Male'] : ['Not Recorded'];
    var values = recorded > 0 ? [counts.Female, counts.Male] : [counts.Unknown || 0];
    var colors = recorded > 0 ? ['#F472B6', '#60A5FA'] : ['#6B7280'];

    return create(id, {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: '#1C2640', borderWidth: 2, hoverOffset: 6,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '60%',
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var total = ctx.dataset.data.reduce(function (a, b) { return a + b; }, 0);
                var pct = total ? (ctx.parsed / total * 100).toFixed(1) : '0.0';
                return ' ' + ctx.label + ': ' + ctx.parsed.toLocaleString() + ' (' + pct + '% of recorded)';
              },
              afterBody: function () {
                if (counts.Unknown > 0 && recorded > 0) {
                  return ['Not recorded: ' + counts.Unknown.toLocaleString() + ' farmers'];
                }
                return [];
              }
            }
          }
        },
      },
    });
  }

  // ── 10. Production vs Planted Area (dual axis) ───────────────
  function renderProdArea(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            type: 'bar', label: 'Production (MT)',
            data: trend.map(function (d) { return Math.round((d.prod_kg || 0) / 1000); }),
            backgroundColor: alpha('#00D4A8', 0.5), borderColor: '#00D4A8',
            borderWidth: 1.5, borderRadius: 4, yAxisID: 'y',
          },
          {
            type: 'line', label: 'Planted Area (Ha)',
            data: trend.map(function (d) { return Math.round(d.planted_area_ha || 0); }),
            borderColor: '#F59E0B', backgroundColor: alpha('#F59E0B', 0.08),
            borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#F59E0B',
            tension: 0.35, fill: true, yAxisID: 'y2',
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y:  Object.assign({}, yAxis('Production (MT)', false), { beginAtZero: true }),
          y2: Object.assign({}, yAxis('Planted Area (Ha)', true), { beginAtZero: true }),
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return [
                  'Total Area (incl. fallow/other): ' + (d.area_ha || 0).toLocaleString() + ' Ha',
                  'Avg Yield: ' + (d.avg_yield || 0).toLocaleString() + ' Kg/Ha'
                ];
              }
            }
          }
        },
      },
    });
  }

  // ── 11. Yield by Site (multi-line) ───────────────────────────
  function renderYieldBySite(id, siteYearData, years) {
    var sites = Object.keys(siteYearData || {}).sort();
    var datasets = sites.map(function (s, i) {
      var c = SITE_COLORS[s] || YEAR_PALETTE[i % YEAR_PALETTE.length];
      return {
        label: s,
        data: years.map(function (y) {
          var v = (siteYearData[s][y] || {}).avg_yield_kg_ha;
          return v > 0 ? v : null;
        }),
        borderColor: c, backgroundColor: alpha(c, 0.1),
        borderWidth: 2.5, pointRadius: 3.5, pointBackgroundColor: c,
        tension: 0.35, fill: false, spanGaps: true,
      };
    });
    return create(id, {
      type: 'line',
      data: { labels: years, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Yield (Kg/Ha)'), { beginAtZero: true }) },
        plugins: { legend: { position: 'top' } },
      },
    });
  }

  // ── 12. Production Disposition / Paddy Split (auto-detects duplicated sell==consume) ──
  function renderPaddySplit(id, trend, useVerifiedDisposition) {
    var labels = trend.map(function (d) { return d.year; });
    var datasets;

    if (useVerifiedDisposition) {
      datasets = [
        {
          label: 'Program Purchased (MT)',
          data: trend.map(function (d) { return Math.round((d.purch_kg || 0) / 1000); }),
          backgroundColor: '#00D4A8', stack: 's'
        },
        {
          label: 'Seeds Kept (MT)',
          data: trend.map(function (d) { return Math.round((d.seed_kg || 0) / 1000); }),
          backgroundColor: '#F59E0B', stack: 's'
        },
        {
          label: 'Household & Other Retained (MT)',
          data: trend.map(function (d) {
            var rem = Math.max(0, (d.prod_kg || 0) - (d.purch_kg || 0) - (d.seed_kg || 0));
            return Math.round(rem / 1000);
          }),
          backgroundColor: '#60A5FA', stack: 's'
        },
      ];
    } else {
      datasets = [
        { label: 'Prepared for Sale (MT)', data: trend.map(function (d) { return Math.round((d.sell_kg || 0) / 1000); }),    backgroundColor: '#00D4A8', stack: 's' },
        { label: 'Kept for Consumption (MT)', data: trend.map(function (d) { return Math.round((d.consume_kg || 0) / 1000); }), backgroundColor: '#60A5FA', stack: 's' },
        { label: 'Seeds Kept (MT)', data: trend.map(function (d) { return Math.round((d.seed_kg || 0) / 1000); }),    backgroundColor: '#F59E0B', stack: 's' },
      ];
    }

    return create(id, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Paddy (Metric Tons)'), { stacked: true, beginAtZero: true }) },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return [
                  'Total Production: ' + Data.kgFmt(d.prod_kg || 0),
                  'Program Capture Rate: ' + (d.capture_rate || 0).toFixed(1) + '%'
                ];
              }
            }
          }
        },
      },
    });
  }

  // ── 13. Threshing Method By Year (Stacked Bar — matches "By Year" badge!) ──
  function renderThreshingMethod(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'Machine',      data: trend.map(function (d) { return d.thr_machine || 0; }), backgroundColor: '#00D4A8', stack: 's' },
          { label: 'Hand',         data: trend.map(function (d) { return d.thr_hand || 0; }),    backgroundColor: '#F59E0B', stack: 's' },
          { label: 'Not Recorded', data: trend.map(function (d) { return d.thr_unknown || 0; }), backgroundColor: '#4B5563', stack: 's' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y: Object.assign({}, yAxis('Records'), { stacked: true, beginAtZero: true }),
        },
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 10.5 } } },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                var known = (d.thr_machine || 0) + (d.thr_hand || 0);
                if (!known) return [];
                return ['Machine share (of recorded): ' + ((d.thr_machine || 0) / known * 100).toFixed(1) + '%'];
              }
            }
          }
        },
      },
    });
  }

  // ── 14. Top 20 Villages by Production ────────────────────────
  function renderTopVillagesProd(id, villageStats) {
    var top = (villageStats || []).slice()
      .sort(function (a, b) { return b.prod_kg - a.prod_kg; })
      .slice(0, 20);
    return create(id, {
      type: 'bar',
      data: {
        labels: top.map(function (v) { return v.village; }),
        datasets: [{
          label: 'Production (MT)',
          data: top.map(function (v) { return Math.round((v.prod_kg || 0) / 1000 * 10) / 10; }),
          backgroundColor: top.map(function (v) { return alpha(SITE_COLORS[v.site] || '#6B7280', 0.72); }),
          borderColor: top.map(function (v) { return SITE_COLORS[v.site] || '#6B7280'; }),
          borderWidth: 1.5, borderRadius: 3,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: Object.assign({}, xAxis, { beginAtZero: true, title: { display: true, text: 'Production (MT)', color: '#5A6882' } }),
          y: { grid: { display: false }, ticks: { color: '#9BAAC5', font: { size: 10.5 } } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterLabel: function (ctx) {
                var v = top[ctx.dataIndex];
                if (!v) return '';
                return '  Site: ' + v.site + ' | Yield: ' + v.avg_yield_kg_ha + ' Kg/Ha | Farmers: ' + v.total_farmers;
              }
            }
          }
        },
      },
    });
  }

  // ── 15. Market Trend (bar + line) ────────────────────────────
  function renderMarketTrend(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            type: 'bar', label: 'Volume (MT)',
            data: trend.map(function (d) { return Math.round((d.purch_kg || 0) / 1000); }),
            backgroundColor: alpha('#00D4A8', 0.5), borderColor: '#00D4A8',
            borderWidth: 1.5, borderRadius: 4, yAxisID: 'y',
          },
          {
            type: 'line', label: 'Net Revenue ($M)',
            data: trend.map(function (d) { return Math.round((d.purch_riel || 0) / 4e9 * 100) / 100; }),
            borderColor: '#F59E0B', backgroundColor: alpha('#F59E0B', 0.1),
            borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#F59E0B',
            tension: 0.35, fill: true, yAxisID: 'y2',
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y:  Object.assign({}, yAxis('Volume (MT)', false), { beginAtZero: true }),
          y2: Object.assign({}, yAxis('Net Revenue ($M)', true), { beginAtZero: true }),
        },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var d = trend[items[0].dataIndex];
                if (!d) return [];
                return [
                  'Gross Value: ' + Data.rielFmt(d.purch_amount_riel || 0),
                  'Net Payout: ' + Data.rielFmt(d.purch_riel || 0)
                ];
              }
            }
          }
        },
      },
    });
  }

  // ── 16. Price Trend (line) ───────────────────────────────────
  function renderPriceTrend(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Avg Gross Price (KHR/Kg)',
          data: trend.map(function (d) { return d.avg_price || null; }),
          borderColor: '#F59E0B', backgroundColor: alpha('#F59E0B', 0.1),
          borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: '#F59E0B',
          tension: 0.35, fill: true, spanGaps: true,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: yAxis('Price (KHR / Kg)') },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var khr = ctx.parsed.y || 0;
                return ' ' + khr.toLocaleString() + ' KHR/Kg ($' + (khr / 4000).toFixed(2) + '/Kg)';
              }
            }
          },
        },
      },
    });
  }

  // ── 17. Revenue by Site (grouped bar) ────────────────────────
  function renderRevenueBySite(id, siteYearData, years) {
    var sites = Object.keys(siteYearData || {}).sort();
    var datasets = years.map(function (y, i) {
      return {
        label: y,
        data: sites.map(function (s) {
          return Math.round(((siteYearData[s][y] || {}).purch_riel || 0) / 4e9 * 100) / 100;
        }),
        backgroundColor: alpha(YEAR_PALETTE[i % YEAR_PALETTE.length], 0.7),
        borderColor: YEAR_PALETTE[i % YEAR_PALETTE.length],
        borderWidth: 1.5, borderRadius: 3,
      };
    });
    return create(id, {
      type: 'bar',
      data: { labels: sites, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Net Revenue ($M)'), { beginAtZero: true }) },
        plugins: { legend: { position: 'top' } },
      },
    });
  }

  // ── 18. Variety Volume (stacked) ─────────────────────────────
  function renderVarietyVolume(id, varietyYear, years) {
    var varTotals = {};
    Object.keys(varietyYear || {}).forEach(function (v) {
      varTotals[v] = Object.values(varietyYear[v]).reduce(function (a, d) { return a + (d.kg || 0); }, 0);
    });
    var topVars = Object.keys(varTotals)
      .filter(function (v) { return varTotals[v] > 0; })
      .sort(function (a, b) { return varTotals[b] - varTotals[a]; })
      .slice(0, 6);
    var palette = ['#00D4A8', '#60A5FA', '#F59E0B', '#A78BFA', '#F87171', '#4ADE80'];

    var datasets = topVars.map(function (v, i) {
      return {
        label: v,
        data: years.map(function (y) {
          return Math.round((((varietyYear[v] || {})[y] || {}).kg || 0) / 1000);
        }),
        backgroundColor: alpha(palette[i], 0.72),
        borderColor: palette[i], borderWidth: 1, borderRadius: 2, stack: 's',
      };
    });

    return create(id, {
      type: 'bar',
      data: { labels: years, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Volume (MT)'), { stacked: true, beginAtZero: true }) },
        plugins: { legend: { position: 'top', labels: { font: { size: 10 } } } },
      },
    });
  }

  // ── 19. Grade Distribution (TRUE Stacked 100% — matches badge!) ──
  function renderGradeDist(id, qualityByYear) {
    var years = Object.keys(qualityByYear || {}).sort();
    var allGrades = ['A1', 'A2', 'A', 'B1', 'B2', 'B', 'Unknown'];
    var yearTotals = years.map(function (y) {
      var g = qualityByYear[y].grades || {};
      return allGrades.reduce(function (acc, k) { return acc + (g[k] || 0); }, 0);
    });

    var activeGrades = allGrades.filter(function (g) {
      return years.some(function (y) { return ((qualityByYear[y].grades || {})[g] || 0) > 0; });
    });

    var datasets = activeGrades.map(function (g) {
      return {
        label: g === 'Unknown' ? 'Ungraded' : g,
        _rawCounts: years.map(function (y) { return (qualityByYear[y].grades || {})[g] || 0; }),
        data: years.map(function (y, idx) {
          var cnt = (qualityByYear[y].grades || {})[g] || 0;
          return yearTotals[idx] ? Math.round(cnt / yearTotals[idx] * 1000) / 10 : 0;
        }),
        backgroundColor: GRADE_COLORS[g] || '#6B7280',
        stack: 's',
      };
    });

    return create(id, {
      type: 'bar',
      data: { labels: years, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y: Object.assign({}, yAxis('Share (%)'), { stacked: true, beginAtZero: true, max: 100 }),
        },
        plugins: {
          legend: { position: 'top', labels: { font: { size: 10 } } },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var cnt = ctx.dataset._rawCounts ? ctx.dataset._rawCounts[ctx.dataIndex] : 0;
                return ' ' + ctx.dataset.label + ': ' + ctx.parsed.y.toFixed(1) + '% (' + cnt.toLocaleString() + ' records)';
              }
            }
          }
        },
      },
    });
  }

  // ── 20. Quality Trend (record-weighted Good / Broken / Impurity %) ──
  function renderQualityTrend(id, qualityByYear) {
    var years = Object.keys(qualityByYear || {}).sort();
    return create(id, {
      type: 'line',
      data: {
        labels: years,
        datasets: [
          {
            label: 'Good Grain %',
            data: years.map(function (y) { return qualityByYear[y].avg_good_grain; }),
            borderColor: '#00D4A8', backgroundColor: alpha('#00D4A8', 0.08),
            borderWidth: 2.5, pointRadius: 4, tension: 0.35, fill: true, spanGaps: true,
          },
          {
            label: 'Broken Grain %',
            data: years.map(function (y) { return qualityByYear[y].avg_broken_grain; }),
            borderColor: '#F87171', backgroundColor: alpha('#F87171', 0.08),
            borderWidth: 2.5, pointRadius: 4, tension: 0.35, fill: true, spanGaps: true,
          },
          {
            label: 'Impurity %',
            data: years.map(function (y) { return qualityByYear[y].avg_impurity; }),
            borderColor: '#F59E0B', backgroundColor: 'transparent',
            borderWidth: 2, borderDash: [4, 3], pointRadius: 3, tension: 0.35, spanGaps: true,
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Percentage (%)'), { beginAtZero: true, max: 100 }) },
        plugins: { legend: { position: 'top' } },
      },
    });
  }

  // ── 21. Moisture Trend ────────────────────────────────────────
  function renderMoisture(id, qualityByYear) {
    var years = Object.keys(qualityByYear || {}).sort();
    return create(id, {
      type: 'line',
      data: {
        labels: years,
        datasets: [{
          label: 'Avg Moisture %',
          data: years.map(function (y) { return qualityByYear[y].avg_moisture; }),
          borderColor: '#38BDF8', backgroundColor: alpha('#38BDF8', 0.1),
          borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: '#38BDF8',
          tension: 0.35, fill: true, spanGaps: true,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Moisture (%)'), { suggestedMin: 10, suggestedMax: 16 }) },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) { return ' Avg Moisture: ' + (ctx.parsed.y != null ? ctx.parsed.y.toFixed(2) : '—') + '%'; },
              afterLabel: function (ctx) {
                if (ctx.parsed.y == null) return '';
                return ctx.parsed.y <= 14 ? '  Status: Within target (<= 14.0%)' : '  Status: Above 14.0% target';
              }
            }
          }
        }
      },
    });
  }

  // ── 22. Color Doughnut (normalized — zero mojibake!) ─────────
  function renderColorDist(id, qualityByYear) {
    var colorCounts = {};
    Object.values(qualityByYear || {}).forEach(function (d) {
      Object.keys(d.colors || {}).forEach(function (c) {
        var key = c || 'Not Recorded';
        colorCounts[key] = (colorCounts[key] || 0) + d.colors[c];
      });
    });
    var order = ['Good', 'Medium', 'Slightly Dull', 'Dark', 'Not Recorded'];
    var labels = Object.keys(colorCounts)
      .filter(function (k) { return colorCounts[k] > 0; })
      .sort(function (a, b) {
        var ia = order.indexOf(a), ib = order.indexOf(b);
        if (ia === -1) ia = 99;
        if (ib === -1) ib = 99;
        return ia - ib || colorCounts[b] - colorCounts[a];
      });
    var fallbackPalette = ['#00D4A8', '#F59E0B', '#A78BFA', '#F87171', '#6B7280', '#38BDF8'];
    return create(id, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['No Data'],
        datasets: [{
          data: labels.length ? labels.map(function (k) { return colorCounts[k]; }) : [0],
          backgroundColor: labels.length ? labels.map(function (k, i) { return COLOR_PALETTE_GRAIN[k] || fallbackPalette[i % fallbackPalette.length]; }) : ['#374151'],
          borderColor: '#1C2640', borderWidth: 2, hoverOffset: 6,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '60%',
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11 } } },
          tooltip: doughnutPctTooltip(),
        },
      },
    });
  }

  // ── 23. Price by Grade (exact record-weighted, logically ordered, excludes ungraded seeds) ──
  function renderPriceByGrade(id, qualityByYear) {
    var gradeAcc = {}; // grade -> [sum, n]
    Object.values(qualityByYear || {}).forEach(function (d) {
      if (d._acc && d._acc.price_grade) {
        Object.keys(d._acc.price_grade).forEach(function (g) {
          if (g === 'Unknown') return;
          var pair = d._acc.price_grade[g];
          if (!gradeAcc[g]) gradeAcc[g] = [0, 0];
          gradeAcc[g][0] += pair[0];
          gradeAcc[g][1] += pair[1];
        });
      } else if (d.avg_price_by_grade) {
        Object.keys(d.avg_price_by_grade).forEach(function (g) {
          if (g === 'Unknown') return;
          if (!gradeAcc[g]) gradeAcc[g] = [0, 0];
          gradeAcc[g][0] += d.avg_price_by_grade[g];
          gradeAcc[g][1] += 1;
        });
      }
    });

    var gradeOrder = ['A1', 'A2', 'A', 'B1', 'B2', 'B'];
    var grades = Object.keys(gradeAcc)
      .filter(function (g) { return gradeAcc[g][1] > 0; })
      .sort(function (a, b) {
        var ia = gradeOrder.indexOf(a), ib = gradeOrder.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
    var avgs = grades.map(function (g) { return Math.round(gradeAcc[g][0] / gradeAcc[g][1]); });
    var counts = grades.map(function (g) { return gradeAcc[g][1]; });

    return create(id, {
      type: 'bar',
      data: {
        labels: grades,
        datasets: [{
          label: 'Avg Price (KHR/Kg)',
          data: avgs,
          _counts: counts,
          backgroundColor: grades.map(function (g) { return alpha(GRADE_COLORS[g] || '#6B7280', 0.72); }),
          borderColor: grades.map(function (g) { return GRADE_COLORS[g] || '#6B7280'; }),
          borderWidth: 1.5, borderRadius: 4,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: Object.assign({}, xAxis, { grid: { display: false } }),
          y: yAxis('Price (KHR / Kg)'),
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var n = ctx.dataset._counts ? ctx.dataset._counts[ctx.dataIndex] : 0;
                return ' ' + (ctx.parsed.y || 0).toLocaleString() + ' KHR/Kg (' + n.toLocaleString() + ' lots)';
              }
            }
          }
        },
      },
    });
  }

  // ── 24. Area Trend (stacked bar) ─────────────────────────────
  function renderAreaTrend(id, trend) {
    var labels = trend.map(function (d) { return d.year; });
    return create(id, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'Planted Area (Ha)', data: trend.map(function (d) { return Math.round(d.planted_area_ha || 0); }), backgroundColor: '#00D4A8', stack: 's' },
          { label: 'Fallow Area (Ha)',  data: trend.map(function (d) { return Math.round(d.fallow_area_ha || 0); }),  backgroundColor: '#F59E0B', stack: 's' },
          { label: 'Other Area (Ha)',   data: trend.map(function (d) { return Math.round(d.other_area_ha || 0); }),   backgroundColor: '#A78BFA', stack: 's' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y: Object.assign({}, yAxis('Hectares (Ha)'), { stacked: true, beginAtZero: true }),
        },
        plugins: { legend: { position: 'top' } },
      },
    });
  }

  // ── 25. Cert Trend (stacked area — respects active cert filter!) ──
  function renderCertTrend(id, trend, selectedCerts) {
    var labels = trend.map(function (d) { return d.year; });
    var defaultOrder = ['Organic', 'New Organic', 'Ibis I', 'Ibis II', 'WF'];
    var certs = defaultOrder.filter(function (c) {
      return !selectedCerts || selectedCerts.has(c);
    });
    // Also include any custom certs present in uploaded CSVs
    trend.forEach(function (d) {
      Object.keys(d.cert || {}).forEach(function (k) {
        if (k !== 'Unknown' && certs.indexOf(k) === -1 && (!selectedCerts || selectedCerts.has(k))) {
          certs.push(k);
        }
      });
    });

    var datasets = certs.map(function (c) {
      return {
        label: c,
        data: trend.map(function (d) { return (d.cert || {})[c] || 0; }),
        backgroundColor: alpha(CERT_COLORS[c] || '#6B7280', 0.6),
        borderColor: CERT_COLORS[c] || '#6B7280',
        borderWidth: 1.5, fill: true, stack: 's',
      };
    });
    return create(id, {
      type: 'line',
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { x: xAxis, y: Object.assign({}, yAxis('Inspection Plots'), { stacked: true, beginAtZero: true }) },
        plugins: { legend: { position: 'top', labels: { font: { size: 10 } } } },
      },
    });
  }

  // ── 26. Land Situation (recorded topography only + unrecorded noted) ──
  function renderLandSit(id, trend) {
    var counts = {};
    var unrecorded = 0;
    trend.forEach(function (d) {
      Object.keys(d.land_sit || {}).forEach(function (k) {
        if (k === 'Not Recorded' || k === 'Unknown' || !k) {
          unrecorded += d.land_sit[k];
        } else {
          counts[k] = (counts[k] || 0) + d.land_sit[k];
        }
      });
    });
    var labels = Object.keys(counts).filter(function (k) { return counts[k] > 0; })
      .sort(function (a, b) { return counts[b] - counts[a]; });
    var hasRecorded = labels.length > 0;
    return create(id, {
      type: 'doughnut',
      data: {
        labels: hasRecorded ? labels : ['Not Recorded'],
        datasets: [{
          data: hasRecorded ? labels.map(function (k) { return counts[k]; }) : [unrecorded],
          backgroundColor: hasRecorded ? ['#00D4A8', '#F59E0B', '#60A5FA', '#A78BFA'] : ['#6B7280'],
          borderColor: '#1C2640', borderWidth: 2, hoverOffset: 6,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '60%',
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var total = ctx.dataset.data.reduce(function (a, b) { return a + b; }, 0);
                var pct = total ? (ctx.parsed / total * 100).toFixed(1) : '0.0';
                return ' ' + ctx.label + ': ' + ctx.parsed.toLocaleString() + ' (' + pct + '%)';
              },
              afterBody: function () {
                return (hasRecorded && unrecorded > 0)
                  ? ['Not recorded (2019–2021): ' + unrecorded.toLocaleString() + ' plots']
                  : [];
              }
            }
          }
        },
      },
    });
  }

  // ── 27. Land Ownership (normalized categories!) ──────────────
  function renderLandOwn(id, trend) {
    var counts = {};
    trend.forEach(function (d) {
      Object.keys(d.land_own || {}).forEach(function (k) {
        var label = (k || 'Not Recorded').trim();
        counts[label] = (counts[label] || 0) + d.land_own[k];
      });
    });
    var labels = Object.keys(counts)
      .filter(function (k) { return counts[k] > 0; })
      .sort(function (a, b) { return counts[b] - counts[a]; })
      .slice(0, 6);
    var palette = ['#00D4A8', '#60A5FA', '#F59E0B', '#A78BFA', '#F87171', '#6B7280'];
    return create(id, {
      type: 'doughnut',
      data: {
        labels: labels.length ? labels : ['No Data'],
        datasets: [{
          data: labels.length ? labels.map(function (k) { return counts[k]; }) : [0],
          backgroundColor: palette,
          borderColor: '#1C2640', borderWidth: 2, hoverOffset: 6,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '60%',
        plugins: {
          legend: { position: 'bottom', labels: { font: { size: 11 } } },
          tooltip: doughnutPctTooltip(),
        },
      },
    });
  }

  // ── 28. Irrigation System Usage (clean Rain-fed vs Irrigated vs Not Recorded) ──
  function renderIrrigation(id, trend) {
    var counts = {};
    trend.forEach(function (d) {
      Object.keys(d.irrigation || {}).forEach(function (k) {
        var label = (k || 'Not Recorded').trim();
        counts[label] = (counts[label] || 0) + d.irrigation[k];
      });
    });
    var sorted = Object.keys(counts)
      .filter(function (k) { return counts[k] > 0; })
      .sort(function (a, b) { return counts[b] - counts[a]; })
      .slice(0, 6);
    var colorMap = {
      'Irrigated (Yes)': '#00D4A8',
      'Rain-fed (No)': '#60A5FA',
      'Not Recorded': '#6B7280',
    };
    var palette = ['#00D4A8', '#60A5FA', '#6B7280', '#F59E0B', '#A78BFA', '#F87171'];
    var total = sorted.reduce(function (a, k) { return a + counts[k]; }, 0);

    return create(id, {
      type: 'bar',
      data: {
        labels: sorted,
        datasets: [{
          label: 'Inspection Plots',
          data: sorted.map(function (k) { return counts[k]; }),
          backgroundColor: sorted.map(function (k, i) { return alpha(colorMap[k] || palette[i % palette.length], 0.72); }),
          borderColor: sorted.map(function (k, i) { return colorMap[k] || palette[i % palette.length]; }),
          borderWidth: 1.5, borderRadius: 3,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: Object.assign({}, xAxis, { beginAtZero: true, title: { display: true, text: 'Plot Count', color: '#5A6882' } }),
          y: { grid: { display: false }, ticks: { color: '#9BAAC5', font: { size: 10.5 } } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                var pct = total ? (ctx.parsed.x / total * 100).toFixed(1) : '0.0';
                return ' ' + ctx.parsed.x.toLocaleString() + ' plots (' + pct + '%)';
              }
            }
          }
        },
      },
    });
  }

  // ── 29. Site Comparison (Active Farmers + Avg Yield Kg/Ha — meaningful across all sites!) ──
  function renderSiteComparison(id, siteTotals) {
    var sites = Object.keys(siteTotals || {}).sort();
    return create(id, {
      type: 'bar',
      data: {
        labels: sites,
        datasets: [
          {
            label: 'Unique Farmers',
            data: sites.map(function (s) { return siteTotals[s].farmers || 0; }),
            backgroundColor: sites.map(function (s) { return alpha(SITE_COLORS[s] || '#6B7280', 0.72); }),
            borderColor: sites.map(function (s) { return SITE_COLORS[s] || '#6B7280'; }),
            borderWidth: 1.5, borderRadius: 3, yAxisID: 'y',
          },
          {
            type: 'line',
            label: 'Avg Yield (Kg/Ha)',
            data: sites.map(function (s) { return siteTotals[s].avg_yield || 0; }),
            borderColor: '#F59E0B', backgroundColor: 'transparent',
            borderWidth: 2.5, pointRadius: 5, pointBackgroundColor: '#F59E0B',
            tension: 0.3, yAxisID: 'y2',
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: Object.assign({}, xAxis, { grid: { display: false } }),
          y:  Object.assign({}, yAxis('Unique Farmers', false), { beginAtZero: true }),
          y2: Object.assign({}, yAxis('Avg Yield (Kg/Ha)', true), { beginAtZero: true }),
        },
        plugins: {
          legend: {
            position: 'top',
            labels: {
              generateLabels: function (chart) {
                var items = Chart.defaults.plugins.legend.labels.generateLabels(chart);
                if (items[0]) {
                  items[0].fillStyle = '#00D4A8';
                  items[0].strokeStyle = '#00D4A8';
                }
                return items;
              }
            }
          },
          tooltip: {
            callbacks: {
              afterBody: function (items) {
                if (!items.length) return [];
                var s = sites[items[0].dataIndex];
                var d = siteTotals[s];
                if (!d) return [];
                return [
                  'Production: ' + Data.kgFmt(d.prod_kg || 0),
                  'Net Revenue: ' + Data.rielFmt(d.purch_riel || 0),
                  'Organic Share: ' + Data.pctFmt(d.organic_rate || 0)
                ];
              }
            }
          }
        },
      },
    });
  }

  // ── 30. Mini Site Farmer Trend (respects active filters!) ────
  function renderMiniSiteTrend(id, name, siteYears) {
    var yrs = Object.keys(siteYears || {}).sort();
    var data = yrs.map(function (y) { return (siteYears[y] && siteYears[y].unique_farmers) || 0; });
    var color = SITE_COLORS[name] || '#6B7280';
    return create(id, {
      type: 'line',
      data: {
        labels: yrs,
        datasets: [{
          label: 'Active Farmers',
          data: data,
          borderColor: color,
          backgroundColor: alpha(color, 0.12),
          borderWidth: 2,
          pointRadius: 3,
          tension: 0.3,
          fill: true,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: xAxis,
          y: { beginAtZero: true, grid: gridOpts, ticks: { color: '#9BAAC5', font: { size: 10 }, precision: 0 } }
        },
        plugins: { legend: { display: false }, tooltip: { enabled: true } },
      }
    });
  }

  return {
    initDefaults: initDefaults,
    destroy: destroy,
    SITE_COLORS: SITE_COLORS,
    CERT_COLORS: CERT_COLORS,
    renderFarmerGrowth: renderFarmerGrowth,
    renderProductionTrend: renderProductionTrend,
    renderPurchaseTrend: renderPurchaseTrend,
    renderCertDoughnut: renderCertDoughnut,
    renderSiteRadar: renderSiteRadar,
    renderFarmerStatus: renderFarmerStatus,
    renderFarmersBySite: renderFarmersBySite,
    renderTopVillagesFarmers: renderTopVillagesFarmers,
    renderGender: renderGender,
    renderProdArea: renderProdArea,
    renderYieldBySite: renderYieldBySite,
    renderPaddySplit: renderPaddySplit,
    renderThreshingMethod: renderThreshingMethod,
    renderTopVillagesProd: renderTopVillagesProd,
    renderMarketTrend: renderMarketTrend,
    renderPriceTrend: renderPriceTrend,
    renderRevenueBySite: renderRevenueBySite,
    renderVarietyVolume: renderVarietyVolume,
    renderGradeDist: renderGradeDist,
    renderQualityTrend: renderQualityTrend,
    renderMoisture: renderMoisture,
    renderColorDist: renderColorDist,
    renderPriceByGrade: renderPriceByGrade,
    renderAreaTrend: renderAreaTrend,
    renderCertTrend: renderCertTrend,
    renderLandSit: renderLandSit,
    renderLandOwn: renderLandOwn,
    renderIrrigation: renderIrrigation,
    renderSiteComparison: renderSiteComparison,
    renderMiniSiteTrend: renderMiniSiteTrend,
  };
})();
