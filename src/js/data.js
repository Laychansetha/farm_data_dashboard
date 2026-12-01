/* ============================================================
   data.js  —  Data access & reactive aggregation layer
   Reads any compiled DashboardData contract (preloaded JS,
   browser-uploaded CSVs via CsvEngine, or future DB API).
   ============================================================ */

var Data = (function () {
  'use strict';

  var _raw = null;
  var _cachedAllSites = null;
  var _cachedAllCerts = null;
  var _cachedAllYears = null;

  // ── Initialise / Hot-Swap Dataset ───────────────────────────
  function init(rawData) {
    _raw = rawData || null;
    _cachedAllSites = null;
    _cachedAllCerts = null;
    _cachedAllYears = null;
  }

  function ready() { return _raw !== null; }

  // ── Formatters ──────────────────────────────────────────────
  function numFmt(n, decimals) {
    if (n == null || isNaN(n)) return '—';
    if (typeof decimals === 'number') {
      return Number(n).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    return Number(n).toLocaleString();
  }

  function kgFmt(n) {
    if (n == null || isNaN(n)) return '—';
    if (n >= 1000) {
      var mt = n / 1000;
      return mt.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' MT';
    }
    return Math.round(n).toLocaleString() + ' Kg';
  }

  function rielFmt(n) {
    if (n == null || isNaN(n)) return '—';
    if (n >= 4000) {
      var usd = n / 4000;
      if (usd >= 1e6) return '$' + (usd / 1e6).toFixed(2) + 'M';
      return '$' + Math.round(usd).toLocaleString();
    }
    return Math.round(n).toLocaleString() + ' KHR';
  }

  function pctFmt(n) {
    if (n == null || isNaN(n)) return '—';
    return Number(n).toFixed(1) + '%';
  }

  function pct(a, b) {
    return b ? Math.round((a / b * 100) * 10) / 10 : 0;
  }

  function mergeCounts(target, src) {
    if (!src) return;
    Object.keys(src).forEach(function (k) {
      target[k] = (target[k] || 0) + src[k];
    });
  }

  // ── Dimensional Lists & Filter Predicates ───────────────────
  function getMeta() {
    return (_raw && _raw.meta) ? _raw.meta : { generated_at: new Date().toISOString(), years: [], latest_year: '', source: 'none' };
  }

  function getDataQuality() {
    var m = getMeta();
    return m.data_quality || {
      sell_consume_duplicated: false,
      has_non_compliant: true,
      warnings: [],
    };
  }

  function getAllYears() {
    if (_cachedAllYears) return _cachedAllYears.slice();
    var yrs = (_raw && _raw.meta && _raw.meta.years) ? _raw.meta.years.slice().sort() : [];
    _cachedAllYears = yrs;
    return yrs.slice();
  }

  function getAllSites() {
    if (_cachedAllSites) return _cachedAllSites.slice();
    var sites = [];
    if (_raw && _raw.dimensions && _raw.dimensions.sites && _raw.dimensions.sites.length) {
      sites = _raw.dimensions.sites.map(function (s) { return String(s.site_name || '').trim(); }).filter(Boolean);
    } else if (_raw && _raw.site_year) {
      sites = Object.keys(_raw.site_year).filter(function (s) { return s && s !== 'Unknown'; });
    }
    sites = Array.from(new Set(sites)).sort();
    _cachedAllSites = sites;
    return sites.slice();
  }

  function getAllCerts() {
    if (_cachedAllCerts) return _cachedAllCerts.slice();
    var s = new Set();
    if (_raw && _raw.yearly_trend) {
      _raw.yearly_trend.forEach(function (d) {
        if (d.cert) {
          Object.keys(d.cert).forEach(function (k) {
            if (k && k !== 'Unknown') s.add(k);
          });
        }
      });
    }
    if (!s.size) {
      ['Organic', 'New Organic', 'Ibis I', 'Ibis II', 'WF'].forEach(function (c) { s.add(c); });
    }
    var arr = Array.from(s).sort();
    _cachedAllCerts = arr;
    return arr.slice();
  }

  function isAllCertsSelected(state) {
    if (!state || !state.certs) return true;
    var all = getAllCerts();
    return all.length > 0 && state.certs.size >= all.length;
  }

  function isAllYearsSelected(state) {
    if (!state || !state.years) return true;
    var all = getAllYears();
    return all.length > 0 && state.years.size >= all.length;
  }

  function historyMatchesCerts(h, state) {
    if (!h) return false;
    if (isAllCertsSelected(state)) return true;
    if (!state.certs || state.certs.size === 0) return false;
    if (h.certs && h.certs.length) {
      return h.certs.some(function (c) { return state.certs.has(c); });
    }
    return h.cert ? state.certs.has(h.cert) : false;
  }

  // ── Exact deduplicated unique farmer counts by (site, year) when cert-filtered ──
  function computeUniqueFarmersBySiteYear(state) {
    var counts = {}; // site -> year -> count
    if (!_raw || !_raw.farmer_records) return counts;
    var allCerts = isAllCertsSelected(state);
    _raw.farmer_records.forEach(function (f) {
      if (!state.sites.has(f.site)) return;
      var hist = f.history || {};
      Object.keys(hist).forEach(function (y) {
        if (!state.years.has(y)) return;
        var h = hist[y];
        if (!allCerts && !historyMatchesCerts(h, state)) return;
        if (!h.insp && !h.prod_kg && !h.purch_riel) return;
        // Count farmers who had an inspection in that year/cert (matches inspection-based active farmers)
        if (h.insp > 0) {
          if (!counts[f.site]) counts[f.site] = {};
          counts[f.site][y] = (counts[f.site][y] || 0) + 1;
        }
      });
    });
    return counts;
  }

  // ── Site × Year (fully reactive to Year + Site + Certification) ──
  function getSiteYearData(state) {
    var out = {};
    if (!_raw || !state || !state.years.size || !state.sites.size) return out;
    if (state.certs && state.certs.size === 0) return out;

    var allCerts = isAllCertsSelected(state);

    // Fast path: all certs selected -> read pre-aggregated site_year directly
    if (allCerts && _raw.site_year) {
      Object.keys(_raw.site_year).forEach(function (sn) {
        if (!state.sites.has(sn)) return;
        out[sn] = {};
        Object.keys(_raw.site_year[sn]).forEach(function (y) {
          if (state.years.has(y)) out[sn][y] = _raw.site_year[sn][y];
        });
      });
      return out;
    }

    // Filtered certification path: aggregate from site_year_cert + deduplicated farmer counts
    var syc = _raw.site_year_cert || {};
    var dedupFarmers = computeUniqueFarmersBySiteYear(state);

    Object.keys(syc).forEach(function (sn) {
      if (!state.sites.has(sn)) return;
      out[sn] = {};
      Array.from(state.years).sort().forEach(function (y) {
        var certMap = syc[sn][y];
        if (!certMap) return;
        var agg = {
          unique_farmers: (dedupFarmers[sn] && dedupFarmers[sn][y]) || 0,
          new: 0, existing: 0, rejoin: 0,
          inspection_count: 0, compliant_count: 0, organic_count: 0,
          total_area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
          prod_kg: 0, sell_kg: 0, consume_kg: 0, seed_kg: 0,
          thr_machine: 0, thr_hand: 0, thr_unknown: 0,
          purch_kg: 0, purch_riel: 0, purch_amount_riel: 0, purch_n: 0,
          cert: {}, land_sit: {}, land_own: {}, irrigation: {}
        };
        var any = false;
        Object.keys(certMap).forEach(function (c) {
          if (!state.certs.has(c)) return;
          var d = certMap[c];
          if (!d) return;
          any = true;
          agg.new              += d.new || 0;
          agg.existing         += d.existing || 0;
          agg.rejoin           += d.rejoin || 0;
          agg.inspection_count += d.inspection_count || 0;
          agg.compliant_count  += d.compliant_count || 0;
          agg.organic_count    += d.organic_count || 0;
          agg.total_area_ha    += d.total_area_ha || 0;
          agg.planted_area_ha  += d.planted_area_ha || 0;
          agg.fallow_area_ha   += d.fallow_area_ha || 0;
          agg.other_area_ha    += d.other_area_ha || 0;
          agg.prod_kg          += d.prod_kg || 0;
          agg.sell_kg          += d.sell_kg || 0;
          agg.consume_kg       += d.consume_kg || 0;
          agg.seed_kg          += d.seed_kg || 0;
          agg.thr_machine      += d.thr_machine || 0;
          agg.thr_hand         += d.thr_hand || 0;
          agg.thr_unknown      += d.thr_unknown || 0;
          agg.purch_kg         += d.purch_kg || 0;
          agg.purch_riel       += d.purch_riel || 0;
          agg.purch_amount_riel += (d.purch_amount_riel !== undefined ? d.purch_amount_riel : d.purch_riel) || 0;
          agg.purch_n          += d.purch_n || 0;
          mergeCounts(agg.cert, d.cert);
          mergeCounts(agg.land_sit, d.land_sit);
          mergeCounts(agg.land_own, d.land_own);
          mergeCounts(agg.irrigation, d.irrigation);
        });
        if (!any) return;
        agg.total_area_ha   = Math.round(agg.total_area_ha * 10) / 10;
        agg.planted_area_ha = Math.round(agg.planted_area_ha * 10) / 10;
        agg.fallow_area_ha  = Math.round(agg.fallow_area_ha * 10) / 10;
        agg.other_area_ha   = Math.round(agg.other_area_ha * 10) / 10;
        agg.compliance_rate = pct(agg.compliant_count, agg.inspection_count);
        agg.organic_rate    = pct(agg.organic_count, agg.inspection_count);
        agg.avg_yield_kg_ha = agg.planted_area_ha ? Math.round(agg.prod_kg / agg.planted_area_ha * 10) / 10 : 0;
        agg.avg_price_riel_kg = agg.purch_kg ? Math.round(agg.purch_amount_riel / agg.purch_kg) : 0;
        out[sn][y] = agg;
      });
    });

    return out;
  }

  // ── Aggregated yearly totals across selected sites + certs ───
  function getAggYearly(state) {
    if (!_raw || !state || !state.years.size) return [];
    var syd = getSiteYearData(state);
    var years = Array.from(state.years).sort();

    return years.map(function (y) {
      var total = {
        year: y,
        unique_farmers: 0, new: 0, existing: 0, rejoin: 0,
        prod_kg: 0, sell_kg: 0, consume_kg: 0, seed_kg: 0,
        thr_machine: 0, thr_hand: 0, thr_unknown: 0,
        purch_kg: 0, purch_riel: 0, purch_amount_riel: 0, purch_n: 0,
        area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
        compliant_count: 0, organic_count: 0, inspection_count: 0,
        cert: {}, land_sit: {}, land_own: {}, irrigation: {}
      };

      Object.keys(syd).forEach(function (sn) {
        var d = syd[sn][y];
        if (!d) return;
        total.unique_farmers   += d.unique_farmers || 0;
        total.new              += d.new || 0;
        total.existing         += d.existing || 0;
        total.rejoin           += d.rejoin || 0;
        total.prod_kg          += d.prod_kg || 0;
        total.sell_kg          += d.sell_kg || 0;
        total.consume_kg       += d.consume_kg || 0;
        total.seed_kg          += d.seed_kg || 0;
        total.thr_machine      += d.thr_machine || 0;
        total.thr_hand         += d.thr_hand || 0;
        total.thr_unknown      += d.thr_unknown || 0;
        total.purch_kg         += d.purch_kg || 0;
        total.purch_riel       += d.purch_riel || 0;
        total.purch_amount_riel += (d.purch_amount_riel !== undefined ? d.purch_amount_riel : d.purch_riel) || 0;
        total.purch_n          += d.purch_n || 0;
        total.area_ha          += d.total_area_ha || 0;
        total.planted_area_ha  += d.planted_area_ha || 0;
        total.fallow_area_ha   += d.fallow_area_ha || 0;
        total.other_area_ha    += d.other_area_ha || 0;
        total.compliant_count  += d.compliant_count || 0;
        total.organic_count    += d.organic_count || 0;
        total.inspection_count += d.inspection_count || 0;

        mergeCounts(total.cert, d.cert);
        mergeCounts(total.land_sit, d.land_sit);
        mergeCounts(total.land_own, d.land_own);
        mergeCounts(total.irrigation, d.irrigation);
      });

      total.area_ha         = Math.round(total.area_ha * 10) / 10;
      total.planted_area_ha = Math.round(total.planted_area_ha * 10) / 10;
      total.fallow_area_ha  = Math.round(total.fallow_area_ha * 10) / 10;
      total.other_area_ha   = Math.round(total.other_area_ha * 10) / 10;
      total.compliance_rate = pct(total.compliant_count, total.inspection_count);
      total.organic_rate    = pct(total.organic_count, total.inspection_count);
      total.avg_yield       = total.planted_area_ha ? Math.round(total.prod_kg / total.planted_area_ha * 10) / 10 : 0;
      total.avg_price       = total.purch_kg ? Math.round(total.purch_amount_riel / total.purch_kg) : 0;
      total.capture_rate    = pct(total.purch_kg, total.prod_kg);
      return total;
    });
  }

  // ── KPIs for current filter selection (latest selected year + YoY) ──
  function getKPIs(state) {
    var trend = getAggYearly(state);
    if (!trend.length) {
      return {
        farmers: { val: 0, chg: null },
        prod_kg: { val: 0, chg: null },
        purch_riel: { val: 0, chg: null },
        compliance: { val: 0, chg: null, isPoints: true },
        organic_rate: { val: 0, chg: null, isPoints: true },
        capture_rate: { val: 0, chg: null, isPoints: true },
        area_ha: { val: 0, chg: null },
        planted_area_ha: { val: 0, chg: null },
        fallow_area_ha: { val: 0, chg: null },
        other_area_ha: { val: 0, chg: null },
        avg_yield: { val: 0, chg: null },
        avg_price: { val: 0, chg: null },
        purch_kg: { val: 0, chg: null },
        year: '—',
        prev_year: null,
      };
    }

    var latest = trend[trend.length - 1];
    var prev   = trend.length > 1 ? trend[trend.length - 2] : null;

    function change(key) {
      if (!prev || !prev[key]) return null;
      return Math.round((latest[key] - prev[key]) / prev[key] * 100);
    }

    function diffPts(key) {
      if (!prev) return null;
      return Math.round((latest[key] - prev[key]) * 10) / 10;
    }

    return {
      farmers:         { val: latest.unique_farmers, chg: change('unique_farmers') },
      prod_kg:         { val: latest.prod_kg,        chg: change('prod_kg') },
      purch_riel:      { val: latest.purch_riel,     chg: change('purch_riel') },
      compliance:      { val: latest.compliance_rate, chg: diffPts('compliance_rate'), isPoints: true },
      organic_rate:    { val: latest.organic_rate,    chg: diffPts('organic_rate'), isPoints: true },
      capture_rate:    { val: latest.capture_rate,    chg: diffPts('capture_rate'), isPoints: true },
      area_ha:         { val: latest.area_ha,         chg: change('area_ha') },
      planted_area_ha: { val: latest.planted_area_ha, chg: change('planted_area_ha') },
      fallow_area_ha:  { val: latest.fallow_area_ha,  chg: change('fallow_area_ha') },
      other_area_ha:   { val: latest.other_area_ha,   chg: change('other_area_ha') },
      avg_yield:       { val: latest.avg_yield,       chg: change('avg_yield') },
      avg_price:       { val: latest.avg_price,       chg: change('avg_price') },
      purch_kg:        { val: latest.purch_kg,        chg: change('purch_kg') },
      year:            latest.year,
      prev_year:       prev ? prev.year : null,
    };
  }

  // ── Overall (all selected periods) KPIs across site + cert filter ───
  function getOverallKPIs(state) {
    var trend = getAggYearly(state);
    var farmerSet = new Set();
    var allCerts = isAllCertsSelected(state);

    if (_raw && _raw.farmer_records && state.years.size && state.sites.size && (!state.certs || state.certs.size > 0)) {
      _raw.farmer_records.forEach(function (f) {
        if (!state.sites.has(f.site)) return;
        var hist = f.history || {};
        var matched = Object.keys(hist).some(function (y) {
          return state.years.has(y) && (allCerts || historyMatchesCerts(hist[y], state));
        });
        if (matched) farmerSet.add(f.uid);
      });
    }

    var totals = { prod: 0, riel: 0, amt_riel: 0, kg: 0, area: 0, planted: 0, fallow: 0, other: 0 };
    trend.forEach(function (d) {
      totals.prod     += d.prod_kg;
      totals.riel     += d.purch_riel;
      totals.amt_riel += (d.purch_amount_riel !== undefined ? d.purch_amount_riel : d.purch_riel) || 0;
      totals.kg       += d.purch_kg;
      totals.area     += d.area_ha;
      totals.planted  += d.planted_area_ha || 0;
      totals.fallow   += d.fallow_area_ha || 0;
      totals.other    += d.other_area_ha || 0;
    });

    return {
      total_farmers: farmerSet.size,
      total_prod_kg: Math.round(totals.prod),
      total_riel:    Math.round(totals.riel),
      total_kg:      Math.round(totals.kg),
      total_area_ha: Math.round(totals.area * 10) / 10,
      total_planted_area_ha: Math.round(totals.planted * 10) / 10,
      total_fallow_area_ha:  Math.round(totals.fallow * 10) / 10,
      total_other_area_ha:   Math.round(totals.other * 10) / 10,
      avg_yield:     totals.planted ? Math.round(totals.prod / totals.planted * 10) / 10 : 0,
      avg_price:     totals.kg ? Math.round(totals.amt_riel / totals.kg) : 0,
      capture_rate:  pct(totals.kg, totals.prod),
    };
  }

  // ── Cert status distribution (latest selected year, cert-filtered) ──
  function getCertDist(state) {
    var syd = getSiteYearData(state);
    var counts = {};
    var sortedYears = Array.from(state.years).sort();
    var targetYear = sortedYears.length ? sortedYears[sortedYears.length - 1] : null;
    var allCerts = isAllCertsSelected(state);

    Object.keys(syd).forEach(function (sn) {
      if (targetYear && syd[sn][targetYear] && syd[sn][targetYear].cert) {
        var certs = syd[sn][targetYear].cert;
        Object.keys(certs).forEach(function (k) {
          if (!allCerts && !state.certs.has(k)) return;
          counts[k] = (counts[k] || 0) + certs[k];
        });
      }
    });
    return counts;
  }

  // ── Site totals (for radar / site comparison / map) ─────────
  function getSiteTotals(state) {
    var syd = getSiteYearData(state);
    var out = {};
    var allCerts = isAllCertsSelected(state);

    var siteUniqueFarmers = {};
    if (_raw && _raw.farmer_records) {
      _raw.farmer_records.forEach(function (f) {
        if (!state.sites.has(f.site)) return;
        var hist = f.history || {};
        var active = Object.keys(hist).some(function (y) {
          return state.years.has(y) && hist[y].insp > 0 && (allCerts || historyMatchesCerts(hist[y], state));
        });
        if (active) {
          siteUniqueFarmers[f.site] = (siteUniqueFarmers[f.site] || 0) + 1;
        }
      });
    }

    Object.keys(syd).forEach(function (sn) {
      var t = {
        site: sn,
        farmers: siteUniqueFarmers[sn] || 0,
        prod_kg: 0, purch_kg: 0, purch_riel: 0,
        area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
        compliant_insp: 0, organic_insp: 0, total_insp: 0
      };

      Object.values(syd[sn]).forEach(function (d) {
        t.prod_kg         += d.prod_kg || 0;
        t.purch_kg        += d.purch_kg || 0;
        t.purch_riel      += d.purch_riel || 0;
        t.area_ha         += d.total_area_ha || 0;
        t.planted_area_ha += d.planted_area_ha || 0;
        t.fallow_area_ha  += d.fallow_area_ha || 0;
        t.other_area_ha   += d.other_area_ha || 0;
        t.compliant_insp  += d.compliant_count || 0;
        t.organic_insp    += d.organic_count || 0;
        t.total_insp      += d.inspection_count || 0;
      });

      t.area_ha         = Math.round(t.area_ha * 10) / 10;
      t.planted_area_ha = Math.round(t.planted_area_ha * 10) / 10;
      t.fallow_area_ha  = Math.round(t.fallow_area_ha * 10) / 10;
      t.other_area_ha   = Math.round(t.other_area_ha * 10) / 10;
      t.avg_yield       = t.planted_area_ha ? Math.round(t.prod_kg / t.planted_area_ha * 10) / 10 : 0;
      t.compliance      = pct(t.compliant_insp, t.total_insp);
      t.organic_rate    = pct(t.organic_insp, t.total_insp);
      t.capture_rate    = pct(t.purch_kg, t.prod_kg);
      out[sn] = t;
    });

    return out;
  }

  // ── Quality data (exact record-weighted across Year + Site + Cert) ──
  function getQualityByYear(state) {
    if (!_raw || !state || !state.years.size || !state.sites.size) return {};
    if (state.certs && state.certs.size === 0) return {};

    var cube = _raw.quality_cube;
    var allCerts = isAllCertsSelected(state);
    var years = Array.from(state.years).sort();

    if (cube) {
      var result = {};
      years.forEach(function (y) {
        var acc = {
          n: 0, grades: {}, colors: {},
          moist_sum: 0, moist_n: 0,
          good_sum: 0, good_n: 0,
          broken_sum: 0, broken_n: 0,
          imp_sum: 0, imp_n: 0,
          husk_sum: 0, husk_n: 0,
          price_grade: {},
        };
        Object.keys(cube).forEach(function (sn) {
          if (!state.sites.has(sn) || !cube[sn][y]) return;
          Object.keys(cube[sn][y]).forEach(function (c) {
            if (!allCerts && !state.certs.has(c)) return;
            var d = cube[sn][y][c];
            if (!d) return;
            acc.n += d.n || 0;
            mergeCounts(acc.grades, d.grades);
            mergeCounts(acc.colors, d.colors);
            acc.moist_sum  += d.moist_sum || 0;  acc.moist_n  += d.moist_n || 0;
            acc.good_sum   += d.good_sum || 0;   acc.good_n   += d.good_n || 0;
            acc.broken_sum += d.broken_sum || 0; acc.broken_n += d.broken_n || 0;
            acc.imp_sum    += d.imp_sum || 0;    acc.imp_n    += d.imp_n || 0;
            acc.husk_sum   += d.husk_sum || 0;   acc.husk_n   += d.husk_n || 0;
            if (d.price_grade) {
              Object.keys(d.price_grade).forEach(function (g) {
                var pair = d.price_grade[g];
                if (!acc.price_grade[g]) acc.price_grade[g] = [0, 0];
                acc.price_grade[g][0] += pair[0];
                acc.price_grade[g][1] += pair[1];
              });
            }
          });
        });

        if (acc.n === 0) return;

        var avgPriceByGrade = {};
        Object.keys(acc.price_grade).forEach(function (g) {
          var pair = acc.price_grade[g];
          if (pair[1]) avgPriceByGrade[g] = Math.round(pair[0] / pair[1]);
        });

        result[y] = {
          grades: acc.grades,
          colors: acc.colors,
          avg_moisture:     acc.moist_n  ? Math.round(acc.moist_sum / acc.moist_n * 100) / 100 : null,
          avg_good_grain:   acc.good_n   ? Math.round(acc.good_sum / acc.good_n * 10) / 10 : null,
          avg_broken_grain: acc.broken_n ? Math.round(acc.broken_sum / acc.broken_n * 10) / 10 : null,
          avg_impurity:     acc.imp_n    ? Math.round(acc.imp_sum / acc.imp_n * 100) / 100 : null,
          avg_husk:         acc.husk_n   ? Math.round(acc.husk_sum / acc.husk_n * 100) / 100 : null,
          avg_price_by_grade: avgPriceByGrade,
          total_records: acc.n,
          _acc: acc, // exposed for exact multi-year weighted KPIs & price-by-grade
        };
      });
      return result;
    }

    // Legacy fallback if older dashboard_data.js lacks quality_cube
    var out = {};
    if (_raw.quality_by_year) {
      years.forEach(function (y) {
        if (_raw.quality_by_year[y]) out[y] = _raw.quality_by_year[y];
      });
    }
    return out;
  }

  // ── Village stats (exact deduplicated farmers & planted-area yield for any Year × Site × Cert) ──
  function getVillageStats(state) {
    if (!_raw || !state || !state.years.size || !state.sites.size) return [];
    if (state.certs && state.certs.size === 0) return [];

    var allYears = isAllYearsSelected(state);
    var allCerts = isAllCertsSelected(state);

    if (allYears && allCerts && _raw.village_stats) {
      return _raw.village_stats.filter(function (v) { return state.sites.has(v.site); });
    }

    var map = {};
    (_raw.farmer_records || []).forEach(function (f) {
      if (!state.sites.has(f.site)) return;
      if (!f.village || f.village === 'Unknown') return;
      var hist = f.history || {};
      var matched = false;
      var prod = 0, area = 0, planted = 0, purchKg = 0, purchRiel = 0;

      Object.keys(hist).forEach(function (y) {
        if (!state.years.has(y)) return;
        var h = hist[y];
        if (!allCerts && !historyMatchesCerts(h, state)) return;
        matched = true;
        prod      += h.prod_kg || 0;
        area      += h.area_ha || 0;
        planted   += h.planted_ha || 0;
        purchKg   += h.purch_kg || 0;
        purchRiel += h.purch_riel || 0;
      });

      if (!matched) return;
      if (!map[f.village]) {
        map[f.village] = {
          village: f.village, site: f.site,
          farmers: 0, prod_kg: 0, area_ha: 0, planted_area_ha: 0,
          purch_kg: 0, purch_riel: 0
        };
      }
      var v = map[f.village];
      v.farmers++;
      v.prod_kg         += prod;
      v.area_ha         += area;
      v.planted_area_ha += planted;
      v.purch_kg        += purchKg;
      v.purch_riel      += purchRiel;
    });

    return Object.keys(map).map(function (vn) {
      var d = map[vn];
      return {
        village: d.village,
        site: d.site,
        total_farmers: d.farmers,
        prod_kg: Math.round(d.prod_kg),
        area_ha: Math.round(d.area_ha * 10) / 10,
        planted_area_ha: Math.round(d.planted_area_ha * 10) / 10,
        avg_yield_kg_ha: d.planted_area_ha ? Math.round(d.prod_kg / d.planted_area_ha * 10) / 10 : 0,
        purch_kg: Math.round(d.purch_kg),
        purch_riel: Math.round(d.purch_riel),
      };
    }).sort(function (a, b) { return b.prod_kg - a.prod_kg; });
  }

  // ── Variety × Year purchase data (Year + Site + Cert reactive) ──
  function getVarietyYear(state) {
    if (!_raw || !state || !state.years.size || !state.sites.size) return {};
    if (state.certs && state.certs.size === 0) return {};

    var allSites = getAllSites();
    var allCerts = isAllCertsSelected(state);

    if (allCerts && state.sites.size === allSites.length && _raw.variety_year) {
      var out = {};
      Object.keys(_raw.variety_year).forEach(function (v) {
        out[v] = {};
        Object.keys(_raw.variety_year[v]).forEach(function (y) {
          if (state.years.has(y)) out[v][y] = _raw.variety_year[v][y];
        });
      });
      return out;
    }

    var vc = _raw.variety_cube;
    if (vc) {
      var outCube = {};
      Object.keys(vc).forEach(function (v) {
        outCube[v] = {};
        Object.keys(vc[v]).forEach(function (sn) {
          if (!state.sites.has(sn)) return;
          Object.keys(vc[v][sn]).forEach(function (y) {
            if (!state.years.has(y)) return;
            Object.keys(vc[v][sn][y]).forEach(function (c) {
              if (!allCerts && !state.certs.has(c)) return;
              var d = vc[v][sn][y][c];
              if (!outCube[v][y]) outCube[v][y] = { kg: 0, riel: 0, n: 0 };
              outCube[v][y].kg   += d.kg || 0;
              outCube[v][y].riel += d.riel || 0;
              outCube[v][y].n    += d.n || 0;
            });
          });
        });
      });
      return outCube;
    }

    // Legacy fallback
    var outSite = {};
    var vsy = _raw.variety_site_year || {};
    Object.keys(vsy).forEach(function (v) {
      outSite[v] = {};
      Object.keys(vsy[v]).forEach(function (sn) {
        if (!state.sites.has(sn)) return;
        Object.keys(vsy[v][sn]).forEach(function (y) {
          if (!state.years.has(y)) return;
          if (!outSite[v][y]) outSite[v][y] = { kg: 0, riel: 0, n: 0 };
          var d = vsy[v][sn][y];
          outSite[v][y].kg   += d.kg || 0;
          outSite[v][y].riel += d.riel || 0;
          outSite[v][y].n    += d.n || 0;
        });
      });
    });
    return outSite;
  }

  // ── Farmer records (period-reactive + full profile history) ─
  function getFarmerRecords(state, search, filterSite, filterCert, filterGender) {
    if (!_raw || !_raw.farmer_records) return [];
    if (!state.years.size || !state.sites.size) return [];
    if (state.certs && state.certs.size === 0) return [];

    var lo = (search || '').toLowerCase().trim();
    var allYears = isAllYearsSelected(state);
    var allCerts = isAllCertsSelected(state);
    var out = [];

    _raw.farmer_records.forEach(function (f) {
      if (!state.sites.has(f.site)) return;
      if (filterSite && f.site !== filterSite) return;
      if (filterGender && f.gender !== filterGender) return;

      var hist = f.history || {};
      var matchedYears = [];
      var pInsp = 0, pComp = 0, pArea = 0, pPlanted = 0, pFallow = 0, pOther = 0, pProd = 0, pPurchKg = 0, pPurchRiel = 0;
      var pLatestCert = '';
      var pCertsSet = new Set();

      Object.keys(hist).sort().forEach(function (y) {
        if (!state.years.has(y)) return;
        var h = hist[y];
        if (!allCerts && !historyMatchesCerts(h, state)) return;
        matchedYears.push(y);
        pInsp      += h.insp || 0;
        pComp      += h.comp || 0;
        pArea      += h.area_ha || 0;
        pPlanted   += h.planted_ha || 0;
        pFallow    += h.fallow_ha || 0;
        pOther     += h.other_ha || 0;
        pProd      += h.prod_kg || 0;
        pPurchKg   += h.purch_kg || 0;
        pPurchRiel += h.purch_riel || 0;
        if (h.cert && h.cert !== 'Unknown') {
          pLatestCert = h.cert;
          pCertsSet.add(h.cert);
        }
        if (h.certs) h.certs.forEach(function (c) { if (c && c !== 'Unknown') pCertsSet.add(c); });
      });

      if (!matchedYears.length) return;

      var displayCert = pLatestCert || f.latest_cert || '';
      if (filterCert && displayCert !== filterCert && !pCertsSet.has(filterCert)) return;

      if (lo) {
        var haystack = [
          f.uid, f.family_id, f.village, f.site, displayCert, f.gender,
          (f.varieties || []).join(' ')
        ].join(' ').toLowerCase();
        if (haystack.indexOf(lo) === -1) return;
      }

      if (allYears && allCerts) {
        out.push(f);
      } else {
        out.push({
          uid:             f.uid,
          family_id:       f.family_id,
          site:            f.site,
          village:         f.village,
          gender:          f.gender,
          in_registry:     f.in_registry,
          first_year:      f.first_year,
          last_year:       matchedYears[matchedYears.length - 1],
          active:          f.active,
          insp_total:      pInsp,
          compliance:      pInsp ? pct(pComp, pInsp) : null,
          area_ha:         Math.round(pArea * 100) / 100,
          planted_area_ha: Math.round(pPlanted * 100) / 100,
          fallow_area_ha:  Math.round(pFallow * 100) / 100,
          other_area_ha:   Math.round(pOther * 100) / 100,
          prod_kg:         Math.round(pProd),
          purch_riel:      Math.round(pPurchRiel),
          purch_kg:        Math.round(pPurchKg),
          avg_yield:       pPlanted > 0 ? Math.round(pProd / pPlanted * 10) / 10 : null,
          varieties:       f.varieties,
          certs:           Array.from(pCertsSet).sort(),
          latest_cert:     displayCert,
          years:           matchedYears,
          years_count:     matchedYears.length,
          quality_n:       f.quality_n,
          history:         f.history,
          _isFilteredPeriod: true,
        });
      }
    });

    return out;
  }

  // ── Cohort retention matrix (reactive to Site + Certification) ──
  function getCohortData(state) {
    if (!_raw) return {};
    var allSites = getAllSites();
    var allCerts = isAllCertsSelected(state);

    if ((!state || (state.sites.size === allSites.length && allCerts)) && _raw.farmer_cohort) {
      return _raw.farmer_cohort;
    }

    var dynamicCohort = {};
    (_raw.farmer_records || []).forEach(function (f) {
      if (state && !state.sites.has(f.site)) return;
      var jy = f.first_year;
      if (!jy) return;
      var hist = f.history || {};
      if (!allCerts) {
        // Only include farmers who hold a selected cert in at least one year
        var hasCert = Object.keys(hist).some(function (y) { return historyMatchesCerts(hist[y], state); });
        if (!hasCert) return;
      }
      if (!dynamicCohort[jy]) dynamicCohort[jy] = {};
      Object.keys(hist).forEach(function (ay) {
        if (ay < jy) return;
        if (!allCerts && !historyMatchesCerts(hist[ay], state)) return;
        dynamicCohort[jy][ay] = (dynamicCohort[jy][ay] || 0) + 1;
      });
    });

    return dynamicCohort;
  }

  // ── Site summary (dynamic for Leaflet map & sidebar) ─────────
  function getSiteSummary(state) {
    if (!_raw) return {};
    var coords = _raw.site_coords || {};
    var siteTotals = getSiteTotals(state);
    var villStats = getVillageStats(state);
    var out = {};

    Object.keys(coords).forEach(function (sid) {
      var sc = coords[sid];
      var sn = sc.name;
      var st = siteTotals[sn] || {
        farmers: 0, prod_kg: 0, purch_kg: 0, purch_riel: 0,
        area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
        avg_yield: 0, compliance: 0, organic_rate: 0, capture_rate: 0
      };
      var villCount = villStats.filter(function (v) { return v.site === sn; }).length;
      out[sn] = {
        site_id: sid, site_name: sn, lat: sc.lat, lng: sc.lng,
        total_farmers: st.farmers,
        total_villages: villCount,
        prod_kg: st.prod_kg,
        purch_kg: st.purch_kg,
        purch_riel: st.purch_riel,
        area_ha: st.area_ha,
        planted_area_ha: st.planted_area_ha,
        fallow_area_ha: st.fallow_area_ha,
        other_area_ha: st.other_area_ha,
        avg_yield: st.avg_yield,
        compliance_rate: st.compliance,
        organic_rate: st.organic_rate,
        capture_rate: st.capture_rate,
      };
    });

    return out;
  }

  // ── Dynamic analytical insights (works for 1 year OR multi-year) ──
  function generateInsights(state) {
    var trend = getAggYearly(state);
    if (!trend.length) return [];

    var vills = getVillageStats(state);
    var topVill = vills[0] || {};
    var siteTotals = getSiteTotals(state);
    var sites = Object.values(siteTotals).filter(function (s) { return s.farmers > 0 || s.prod_kg > 0; });
    var topYield = sites.slice().sort(function (a, b) { return b.avg_yield - a.avg_yield; })[0] || {};
    var largestSite = sites.slice().sort(function (a, b) { return b.farmers - a.farmers; })[0] || {};
    var last = trend[trend.length - 1];

    if (trend.length === 1) {
      return [
        {
          icon: '📅',
          title: 'Season Snapshot (' + last.year + ')',
          body: last.unique_farmers.toLocaleString() + ' active farmers produced ' + kgFmt(last.prod_kg) + ' across ' + numFmt(last.planted_area_ha, 1) + ' Ha of planted paddy (' + numFmt(last.avg_yield, 1) + ' Kg/Ha).'
        },
        {
          icon: '💰',
          title: 'Market Capture (' + last.year + ')',
          body: 'Program purchased ' + kgFmt(last.purch_kg) + ' (' + pctFmt(last.capture_rate) + ' of production) at an average gross price of ' + numFmt(last.avg_price) + ' KHR/Kg, paying ' + rielFmt(last.purch_riel) + ' net.'
        },
        {
          icon: '🌱',
          title: 'Full Organic Share',
          body: pctFmt(last.organic_rate) + ' of inspected plots in ' + last.year + ' held full Organic certification.'
        },
        {
          icon: '🏆',
          title: 'Top Yield Site',
          body: (topYield.site || '—') + ' achieved the highest yield at ' + numFmt(topYield.avg_yield, 1) + ' Kg/Ha.'
        },
        {
          icon: '🗺️',
          title: 'Largest Site',
          body: (largestSite.site || '—') + ' led participation with ' + (largestSite.farmers || 0).toLocaleString() + ' active farmers.'
        },
        {
          icon: '🏡',
          title: 'Top Producing Village',
          body: (topVill.village || '—') + (topVill.site ? ' (' + topVill.site + ')' : '') + ' produced ' + kgFmt(topVill.prod_kg) + ' in ' + last.year + '.'
        },
      ];
    }

    var first = trend[0];
    var prev  = trend[trend.length - 2];
    var farmerGrowth = first.unique_farmers ? Math.round((last.unique_farmers - first.unique_farmers) / first.unique_farmers * 100) : 0;
    var prodGrowth   = first.prod_kg ? Math.round((last.prod_kg - first.prod_kg) / first.prod_kg * 100) : 0;
    var priceDiff    = prev.avg_price ? Math.round((last.avg_price - prev.avg_price) / prev.avg_price * 100) : 0;

    return [
      {
        icon: '📈',
        title: 'Program Growth (' + first.year + '–' + last.year + ')',
        body: 'Farmer participation ' + (farmerGrowth >= 0 ? 'grew' : 'changed') + ' by ' + (farmerGrowth >= 0 ? '+' : '') + farmerGrowth + '% — from ' + first.unique_farmers.toLocaleString() + ' to ' + last.unique_farmers.toLocaleString() + ' active farmers.'
      },
      {
        icon: '🌾',
        title: 'Production Expansion',
        body: 'Total rice production changed by ' + (prodGrowth >= 0 ? '+' : '') + prodGrowth + '%, rising from ' + kgFmt(first.prod_kg) + ' in ' + first.year + ' to ' + kgFmt(last.prod_kg) + ' in ' + last.year + '.'
      },
      {
        icon: '💰',
        title: 'Market Capture & Price (' + last.year + ')',
        body: 'Program purchased ' + pctFmt(last.capture_rate) + ' of production (' + kgFmt(last.purch_kg) + ') at ' + numFmt(last.avg_price) + ' KHR/Kg (' + (priceDiff >= 0 ? '+' : '') + priceDiff + '% vs ' + prev.year + ').'
      },
      {
        icon: '🏆',
        title: 'Top Yield Site',
        body: (topYield.site || '—') + ' achieves the highest average yield at ' + numFmt(topYield.avg_yield, 1) + ' Kg/Ha across planted farmland.'
      },
      {
        icon: '🗺️',
        title: 'Largest Site by Farmer Base',
        body: (largestSite.site || '—') + ' leads with ' + (largestSite.farmers || 0).toLocaleString() + ' unique active farmers across the selected timeframe.'
      },
      {
        icon: '🏡',
        title: 'Top Producing Village',
        body: (topVill.village || '—') + (topVill.site ? ' (' + topVill.site + ')' : '') + ' is the top-producing village with ' + kgFmt(topVill.prod_kg) + ' total paddy rice.'
      },
    ];
  }

  return {
    init: init,
    ready: ready,
    numFmt: numFmt,
    kgFmt: kgFmt,
    rielFmt: rielFmt,
    pctFmt: pctFmt,
    getSiteYearData: getSiteYearData,
    getAggYearly: getAggYearly,
    getKPIs: getKPIs,
    getOverallKPIs: getOverallKPIs,
    getCertDist: getCertDist,
    getSiteTotals: getSiteTotals,
    getQualityByYear: getQualityByYear,
    getVillageStats: getVillageStats,
    getVarietyYear: getVarietyYear,
    getFarmerRecords: getFarmerRecords,
    getCohortData: getCohortData,
    getSiteSummary: getSiteSummary,
    getMeta: getMeta,
    getDataQuality: getDataQuality,
    getAllYears: getAllYears,
    getAllSites: getAllSites,
    getAllCerts: getAllCerts,
    isAllYearsSelected: isAllYearsSelected,
    isAllCertsSelected: isAllCertsSelected,
    generateInsights: generateInsights,
    raw: function () { return _raw; },
  };
})();
