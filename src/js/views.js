/* ============================================================
   views.js  —  Tab-specific KPI, chart, insight, and matrix views
   ============================================================ */

var Views = (function () {
  'use strict';

  function formatPeriodRange(state) {
    var yrs = Array.from(state.years || []).sort();
    if (!yrs.length) return 'No Years';
    return yrs.length === 1 ? yrs[0] : (yrs[0] + '–' + yrs[yrs.length - 1]);
  }

  function setCardHeader(canvasId, newTitle, newBadge) {
    var el = document.getElementById(canvasId);
    if (!el) return;
    var card = el.closest('.chart-card');
    if (!card) return;
    if (newTitle) {
      var h3 = card.querySelector('.chart-header h3');
      if (h3) h3.textContent = newTitle;
    }
    if (newBadge) {
      var badge = card.querySelector('.chart-header .chart-badge');
      if (badge) badge.textContent = newBadge;
    }
  }

  function renderKPICards(targetEl, items) {
    if (!targetEl) return;
    targetEl.innerHTML = '';

    items.forEach(function (it) {
      var card = document.createElement('div');
      card.className = 'kpi-card ' + (it.cls || 'green');

      var chgHtml = '';
      if (it.chg !== null && it.chg !== undefined) {
        var sign = it.chg >= 0 ? '+' : '';
        var suffix = it.isPoints ? ' pp' : '%';
        var isUp = it.chg >= 0;
        chgHtml = '<span class="kpi-change ' + (isUp ? 'up' : 'down') + '">' +
          (isUp ? '▲' : '▼') + ' ' + sign + it.chg + suffix + '</span>';
      } else if (it.badgeText) {
        chgHtml = '<span class="kpi-change flat">' + it.badgeText + '</span>';
      } else {
        chgHtml = '<span class="kpi-change flat">YoY —</span>';
      }

      card.innerHTML =
        '<div class="kpi-label">' + it.label + '</div>' +
        '<div class="kpi-value">' + it.fmt(it.val) + '</div>' +
        '<div class="kpi-footer">' + chgHtml + '<span class="kpi-sub">' + (it.sub || '') + '</span></div>';

      targetEl.appendChild(card);
    });
  }

  // ── Executive Overview Tab ───────────────────────────────────
  function updateOverview(state) {
    var kpis = Data.getKPIs(state);
    var trend = Data.getAggYearly(state);
    var certCounts = Data.getCertDist(state);
    var siteTotals = Data.getSiteTotals(state);
    var dq = Data.getDataQuality();
    var subLbl = kpis.prev_year ? (kpis.year + ' vs ' + kpis.prev_year) : ('Year ' + kpis.year);

    var fourthMetric = dq.has_non_compliant
      ? {
          val: kpis.compliance ? kpis.compliance.val : 0,
          chg: kpis.compliance ? kpis.compliance.chg : null,
          isPoints: true,
          label: 'Compliance Rate',
          fmt: Data.pctFmt,
          cls: 'blue',
          sub: subLbl,
        }
      : {
          val: kpis.organic_rate ? kpis.organic_rate.val : 0,
          chg: kpis.organic_rate ? kpis.organic_rate.chg : null,
          isPoints: true,
          label: 'Full Organic Share',
          fmt: Data.pctFmt,
          cls: 'blue',
          sub: subLbl,
        };

    renderKPICards(document.getElementById('kpi-overview'), [
      { val: kpis.farmers.val,    chg: kpis.farmers.chg,    label: 'Active Farmers',    fmt: Data.numFmt,  cls: 'green', sub: subLbl },
      { val: kpis.prod_kg.val,    chg: kpis.prod_kg.chg,    label: 'Paddy Production',  fmt: Data.kgFmt,   cls: 'teal',  sub: subLbl },
      { val: kpis.purch_riel.val, chg: kpis.purch_riel.chg, label: 'Net Farmer Payout', fmt: Data.rielFmt, cls: 'gold',  sub: subLbl },
      fourthMetric,
    ]);

    setCardHeader('chart-cert-doughnut', null, kpis.year && kpis.year !== '—' ? ('Year ' + kpis.year) : 'Latest Year');

    Charts.renderFarmerGrowth('chart-farmer-growth', trend);
    Charts.renderProductionTrend('chart-production-trend', trend);
    Charts.renderPurchaseTrend('chart-purchase-trend', trend);
    Charts.renderCertDoughnut('chart-cert-doughnut', certCounts);
    Charts.renderSiteRadar('chart-site-radar', siteTotals);

    // Dynamic Insights Panel
    var insights = Data.generateInsights(state);
    var ip = document.getElementById('insights-overview');
    if (ip) {
      ip.innerHTML = '';
      if (!insights.length) {
        ip.innerHTML = '<div class="insight-item"><div class="insight-text"><div class="insight-title">No Data Selected</div><div class="insight-body">Select at least one year, site, and certification to view program insights.</div></div></div>';
      } else {
        insights.forEach(function (ins) {
          var item = document.createElement('div');
          item.className = 'insight-item';
          item.innerHTML =
            '<div class="insight-icon">' + ins.icon + '</div>' +
            '<div class="insight-text">' +
            '<div class="insight-title">' + ins.title + '</div>' +
            '<div class="insight-body">' + ins.body + '</div>' +
            '</div>';
          ip.appendChild(item);
        });
      }
    }
  }

  // ── Farmers Tab ──────────────────────────────────────────────
  function updateFarmers(state) {
    var kpis = Data.getKPIs(state);
    var trend = Data.getAggYearly(state);
    var siteYearData = Data.getSiteYearData(state);
    var vills = Data.getVillageStats(state);
    var records = Data.getFarmerRecords(state, '', '', '', '');
    var overallKpis = Data.getOverallKPIs(state);
    var periodLbl = formatPeriodRange(state);
    var subLbl = kpis.prev_year ? (kpis.year + ' vs ' + kpis.prev_year) : ('Year ' + kpis.year);

    var totalNew = trend.reduce(function (a, b) { return a + (b.new || 0); }, 0);
    var femaleCnt = 0, maleCnt = 0;
    records.forEach(function (f) {
      if (f.gender === 'Female') femaleCnt++;
      else if (f.gender === 'Male') maleCnt++;
    });
    var recordedGender = femaleCnt + maleCnt;
    var femalePct = recordedGender ? (femaleCnt / recordedGender * 100) : null;

    renderKPICards(document.getElementById('kpi-farmers'), [
      { val: kpis.farmers.val, chg: kpis.farmers.chg, label: 'Active Farmers (' + kpis.year + ')', fmt: Data.numFmt, cls: 'green', sub: subLbl },
      { val: totalNew, chg: null, badgeText: periodLbl, label: 'New Registrations', fmt: Data.numFmt, cls: 'teal', sub: 'Across selected years' },
      { val: overallKpis.total_farmers, chg: null, badgeText: periodLbl, label: 'Unique Farmers', fmt: Data.numFmt, cls: 'blue', sub: 'Deduplicated total' },
      {
        val: femalePct,
        chg: null,
        badgeText: recordedGender ? (recordedGender.toLocaleString() + ' recorded') : 'Unrecorded',
        label: 'Female Share (Recorded)',
        fmt: Data.pctFmt,
        cls: 'purple',
        sub: recordedGender ? (femaleCnt.toLocaleString() + ' F / ' + maleCnt.toLocaleString() + ' M') : 'No gender data in selection'
      },
    ]);

    setCardHeader('chart-top-villages-farmers', null, periodLbl);
    setCardHeader(
      'chart-gender',
      null,
      recordedGender ? (recordedGender.toLocaleString() + ' / ' + records.length.toLocaleString() + ' Recorded') : 'Unrecorded'
    );

    Charts.renderFarmerStatus('chart-farmer-status', trend);
    Charts.renderFarmersBySite('chart-farmers-by-site', siteYearData, Array.from(state.years).sort());
    Charts.renderTopVillagesFarmers('chart-top-villages-farmers', vills);
    Charts.renderGender('chart-gender', records);

    renderCohortMatrix(state);
  }

  function renderCohortMatrix(state) {
    var wrapper = document.getElementById('cohort-table-wrap');
    if (!wrapper) return;
    wrapper.innerHTML = '';

    var cohort = Data.getCohortData(state);
    var joinYears = Object.keys(cohort).sort();
    var activeYears = Array.from(state.years).sort();

    if (!joinYears.length || !activeYears.length) {
      wrapper.innerHTML = '<div class="empty-state" style="padding:40px; text-align:center; color:var(--text-2);">No cohort retention data available for current filter selection.</div>';
      return;
    }

    var table = document.createElement('table');
    table.className = 'cohort-table';

    var thead = '<thead><tr><th class="row-header">Cohort (Join Year)</th><th>Cohort Size</th>';
    activeYears.forEach(function (y) {
      thead += '<th>' + y + '</th>';
    });
    thead += '</tr></thead>';
    table.innerHTML = thead;

    var tbody = document.createElement('tbody');
    var rowCount = 0;
    joinYears.forEach(function (jy) {
      var sizes = cohort[jy] || {};
      var size = sizes[jy] || 0;
      if (!size) return;
      rowCount++;

      var tr = document.createElement('tr');
      tr.innerHTML = '<td class="row-header fw-600">Cohort ' + jy + '</td><td class="fw-700">' + size.toLocaleString() + '</td>';

      activeYears.forEach(function (ay) {
        if (ay < jy) {
          tr.innerHTML += '<td class="text-muted">—</td>';
        } else {
          var count = sizes[ay] || 0;
          var pctVal = size ? Math.round(count / size * 100) : 0;
          var clamped = Math.min(100, pctVal);
          var heat = 'rgba(0, 212, 168, ' + (clamped / 100 * 0.82 + 0.14) + ')';
          var textCol = clamped > 45 ? '#07091A' : '#E8EDF5';
          tr.innerHTML += '<td><span class="retention-cell" style="background:' + heat + ';color:' + textCol + '">' + count.toLocaleString() + ' (' + pctVal + '%)</span></td>';
        }
      });
      tbody.appendChild(tr);
    });

    if (!rowCount) {
      wrapper.innerHTML = '<div class="empty-state" style="padding:40px; text-align:center; color:var(--text-2);">No cohort retention data available for current filter selection.</div>';
      return;
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
  }

  // ── Production & Yield Tab ───────────────────────────────────
  function updateProduction(state) {
    var kpis = Data.getKPIs(state);
    var trend = Data.getAggYearly(state);
    var siteYearData = Data.getSiteYearData(state);
    var vills = Data.getVillageStats(state);
    var dq = Data.getDataQuality();
    var subLbl = kpis.prev_year ? (kpis.year + ' vs ' + kpis.prev_year) : ('Year ' + kpis.year);
    var periodLbl = formatPeriodRange(state);

    renderKPICards(document.getElementById('kpi-production'), [
      { val: kpis.prod_kg.val, chg: kpis.prod_kg.chg, label: 'Paddy Production (' + kpis.year + ')', fmt: Data.kgFmt, cls: 'teal', sub: subLbl },
      { val: kpis.avg_yield.val, chg: kpis.avg_yield.chg, label: 'Avg Yield / Planted Ha', fmt: function (n) { return Data.numFmt(n, 1) + ' Kg/Ha'; }, cls: 'green', sub: subLbl },
      { val: kpis.planted_area_ha.val, chg: kpis.planted_area_ha.chg, label: 'Planted Farmland', fmt: function (n) { return Data.numFmt(n, 1) + ' Ha'; }, cls: 'blue', sub: subLbl },
      { val: kpis.capture_rate.val, chg: kpis.capture_rate.chg, isPoints: true, label: 'Program Capture Rate', fmt: Data.pctFmt, cls: 'gold', sub: 'Purchased / Produced' },
    ]);

    setCardHeader('chart-prod-area', 'Total Production vs. Planted Area', 'Dual Axis');
    if (dq.sell_consume_duplicated) {
      setCardHeader('chart-paddy-split', 'Production Disposition: Purchased vs Seed vs Retained', 'Verified');
    } else {
      setCardHeader('chart-paddy-split', 'Paddy Allocation: Sell vs Consume vs Seed', 'Stacked');
    }
    setCardHeader('chart-top-villages-prod', 'Top 20 Villages by Total Production (MT)', periodLbl);

    Charts.renderProdArea('chart-prod-area', trend);
    Charts.renderYieldBySite('chart-yield-site', siteYearData, Array.from(state.years).sort());
    Charts.renderPaddySplit('chart-paddy-split', trend, !!dq.sell_consume_duplicated);
    Charts.renderThreshingMethod('chart-threshing-method', trend);
    Charts.renderTopVillagesProd('chart-top-villages-prod', vills);
  }

  // ── Market Tab ───────────────────────────────────────────────
  function updateMarket(state) {
    var kpis = Data.getKPIs(state);
    var trend = Data.getAggYearly(state);
    var siteYearData = Data.getSiteYearData(state);
    var varYear = Data.getVarietyYear(state);
    var subLbl = kpis.prev_year ? (kpis.year + ' vs ' + kpis.prev_year) : ('Year ' + kpis.year);

    renderKPICards(document.getElementById('kpi-market'), [
      { val: kpis.purch_riel.val, chg: kpis.purch_riel.chg, label: 'Net Farmer Payout (' + kpis.year + ')', fmt: Data.rielFmt, cls: 'gold', sub: subLbl },
      { val: kpis.purch_kg.val,   chg: kpis.purch_kg.chg,   label: 'Volume Purchased', fmt: Data.kgFmt, cls: 'green', sub: subLbl },
      { val: kpis.avg_price.val,  chg: kpis.avg_price.chg,  label: 'Avg Gross Unit Price', fmt: function (n) { return Data.numFmt(n) + ' KHR/Kg'; }, cls: 'teal', sub: subLbl },
      { val: kpis.capture_rate.val, chg: kpis.capture_rate.chg, isPoints: true, label: 'Market Capture Rate', fmt: Data.pctFmt, cls: 'blue', sub: 'Purchased / Produced' },
    ]);

    Charts.renderMarketTrend('chart-market-trend', trend);
    Charts.renderPriceTrend('chart-price-trend', trend);
    Charts.renderRevenueBySite('chart-revenue-site', siteYearData, Array.from(state.years).sort());
    Charts.renderVarietyVolume('chart-variety-volume', varYear, Array.from(state.years).sort());
  }

  // ── Quality Tab ──────────────────────────────────────────────
  function updateQuality(state) {
    var qData = Data.getQualityByYear(state);
    var periodLbl = formatPeriodRange(state);

    // Exact record-weighted aggregation across selected years
    var moistSum = 0, moistN = 0, goodSum = 0, goodN = 0;
    var gradeACnt = 0, gradedTotal = 0, records = 0;

    Object.values(qData).forEach(function (d) {
      records += d.total_records || 0;
      if (d._acc) {
        moistSum += d._acc.moist_sum || 0; moistN += d._acc.moist_n || 0;
        goodSum  += d._acc.good_sum || 0;  goodN  += d._acc.good_n || 0;
      } else {
        if (d.avg_moisture != null) { moistSum += d.avg_moisture; moistN++; }
        if (d.avg_good_grain != null) { goodSum += d.avg_good_grain; goodN++; }
      }
      var g = d.grades || {};
      Object.keys(g).forEach(function (k) {
        if (k === 'Unknown' || k === 'Ungraded') return;
        gradedTotal += g[k];
        if (k === 'A1' || k === 'A2' || k === 'A') gradeACnt += g[k];
      });
    });

    var avgGood  = goodN  ? (goodSum / goodN)   : null;
    var avgMoist = moistN ? (moistSum / moistN) : null;
    var gradeAPct = gradedTotal ? (gradeACnt / gradedTotal * 100) : null;

    renderKPICards(document.getElementById('kpi-quality'), [
      { val: avgGood,   chg: null, badgeText: 'Weighted', label: 'Average Good Grain %',    fmt: Data.pctFmt, cls: 'green', sub: goodN.toLocaleString() + ' measured lots' },
      { val: avgMoist,  chg: null, badgeText: 'Target ≤14%', label: 'Average Moisture',     fmt: Data.pctFmt, cls: 'blue',  sub: moistN.toLocaleString() + ' tested lots' },
      { val: gradeAPct, chg: null, badgeText: 'A1 + A2 + A', label: 'Grade A Share',        fmt: Data.pctFmt, cls: 'gold',  sub: gradedTotal.toLocaleString() + ' graded lots' },
      { val: records,   chg: null, badgeText: periodLbl,     label: 'Grading Records',      fmt: Data.numFmt, cls: 'teal',  sub: 'Across active selection' },
    ]);

    setCardHeader('chart-color-dist', null, periodLbl);

    Charts.renderGradeDist('chart-grade-dist', qData);
    Charts.renderQualityTrend('chart-quality-trend', qData);
    Charts.renderMoisture('chart-moisture', qData);
    Charts.renderColorDist('chart-color-dist', qData);
    Charts.renderPriceByGrade('chart-price-grade', qData);
  }

  // ── Land Tab ─────────────────────────────────────────────────
  function updateLand(state) {
    var kpis = Data.getKPIs(state);
    var trend = Data.getAggYearly(state);
    var subLbl = kpis.prev_year ? (kpis.year + ' vs ' + kpis.prev_year) : ('Year ' + kpis.year);
    var dq = Data.getDataQuality();

    renderKPICards(document.getElementById('kpi-land'), [
      { val: kpis.area_ha.val,         chg: kpis.area_ha.chg,         label: 'Total Farmland (' + kpis.year + ')', fmt: function (n) { return Data.numFmt(n, 1) + ' Ha'; }, cls: 'green',  sub: subLbl },
      { val: kpis.planted_area_ha.val, chg: kpis.planted_area_ha.chg, label: 'Planted Area',   fmt: function (n) { return Data.numFmt(n, 1) + ' Ha'; }, cls: 'blue',   sub: subLbl },
      { val: kpis.fallow_area_ha.val,  chg: kpis.fallow_area_ha.chg,  label: 'Fallow Area',    fmt: function (n) { return Data.numFmt(n, 1) + ' Ha'; }, cls: 'gold',   sub: subLbl },
      { val: kpis.other_area_ha.val,   chg: kpis.other_area_ha.chg,   label: 'Other Area',     fmt: function (n) { return Data.numFmt(n, 1) + ' Ha'; }, cls: 'purple', sub: subLbl },
      { val: kpis.farmers.val,         chg: kpis.farmers.chg,         label: 'Inspected Farmers', fmt: Data.numFmt, cls: 'teal', sub: subLbl },
    ]);

    setCardHeader('chart-land-sit', null, dq.land_survey_start_year ? ('Surveyed ' + dq.land_survey_start_year + '+') : 'Recorded');

    Charts.renderAreaTrend('chart-area-trend', trend);
    Charts.renderCertTrend('chart-cert-trend', trend, state.certs);
    Charts.renderLandSit('chart-land-sit', trend);
    Charts.renderLandOwn('chart-land-own', trend);
    Charts.renderIrrigation('chart-irrigation', trend);
  }

  // ── Public Update Dispatcher ─────────────────────────────────
  function update(tabId, state) {
    if (!Data.ready()) return;
    switch (tabId) {
      case 'overview':   updateOverview(state); break;
      case 'farmers':    updateFarmers(state); break;
      case 'production': updateProduction(state); break;
      case 'market':     updateMarket(state); break;
      case 'quality':    updateQuality(state); break;
      case 'land':       updateLand(state); break;
    }
  }

  return {
    update: update,
  };
})();
