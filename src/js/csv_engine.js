/* ============================================================
   csv_engine.js  —  Client-side CSV Parser, Validator & Compiler
   Builds the unified DashboardData contract directly from
   uploaded CSV files (matching preprocess/build_data.py 1:1).
   ============================================================ */

var CsvEngine = (function () {
  'use strict';

  var DEFAULT_SITE_COORDS = {
    '1': { name: 'Preah Vihear', lat: 13.7960, lng: 104.9800 },
    '2': { name: 'Prey Lang',    lat: 12.9500, lng: 105.5000 },
    '3': { name: 'Siem Pang',    lat: 14.1200, lng: 106.3700 },
    '4': { name: 'Ratanakiri',   lat: 13.7350, lng: 106.9870 },
    '5': { name: 'Mondolkiri',   lat: 12.4535, lng: 107.1877 },
  };

  var CERTIFIED_STATUSES = {
    'Organic': true, 'New Organic': true, 'Ibis I': true, 'Ibis II': true, 'WF': true
  };

  var TABLE_SPECS = [
    {
      key: 'dim_site',
      label: 'Sites Dimension',
      filename: 'dim_site.csv',
      group: 'dimension',
      required: true,
      requiredCols: ['site_id', 'site_name'],
      optionalCols: ['lat', 'lng'],
      aliases: ['dim_site'],
    },
    {
      key: 'dim_village',
      label: 'Villages Dimension',
      filename: 'dim_village.csv',
      group: 'dimension',
      required: true,
      requiredCols: ['village_id', 'village_name', 'site_id'],
      optionalCols: ['irpg_id'],
      aliases: ['dim_village'],
    },
    {
      key: 'dim_farmer',
      label: 'Farmer Registry',
      filename: 'dim_farmer.csv',
      group: 'dimension',
      required: true,
      requiredCols: ['farmer_uid', 'village_id'],
      optionalCols: ['family_id', 'gender', 'farmer_name'],
      aliases: ['dim_farmer'],
    },
    {
      key: 'dim_irpg',
      label: 'Producer Groups (IRPG)',
      filename: 'dim_irpg.csv',
      group: 'dimension',
      required: false,
      requiredCols: ['irpg_id', 'irpg_name'],
      optionalCols: [],
      aliases: ['dim_irpg'],
    },
    {
      key: 'dim_crop_variety',
      label: 'Crop Varieties',
      filename: 'dim_crop_variety.csv',
      group: 'dimension',
      required: false,
      requiredCols: ['variety_id', 'variety_name'],
      optionalCols: ['category'],
      aliases: ['dim_crop_variety'],
    },
    {
      key: 'fact_plot_inspection',
      label: 'Plot Inspections',
      filename: 'fact_plot_inspection.csv',
      group: 'fact',
      required: true,
      requiredCols: ['farmer_uid', 'data_year', 'status_harvest', 'planted_area_ha'],
      optionalCols: ['fallow_area_ha', 'other_area_ha', 'compliant', 'farmer_status', 'land_situation', 'land_ownership', 'irrigation_system', 'variety'],
      aliases: ['fact_plot_inspection', 'fact_afl_inspection', 'plot_inspection', 'inspection'],
    },
    {
      key: 'fact_threshing',
      label: 'Threshing & Production',
      filename: 'fact_threshing.csv',
      group: 'fact',
      required: true,
      requiredCols: ['farmer_uid', 'data_year', 'actual_total_rice_production_kg'],
      optionalCols: ['paddy_prepare_for_sell_kg', 'paddy_keep_for_consumption_kg', 'paddy_keep_for_seeds_kg', 'threshing_method'],
      aliases: ['fact_threshing', 'fact_thr_threshing', 'threshing'],
    },
    {
      key: 'fact_purchase',
      label: 'Purchases & Payouts',
      filename: 'fact_purchase.csv',
      group: 'fact',
      required: true,
      requiredCols: ['farmer_uid', 'data_year', 'quantity_kg', 'total_payment_riel'],
      optionalCols: ['total_amount_riel', 'unit_price_riel', 'variety', 'status'],
      aliases: ['fact_purchase', 'fact_ppr_purchase', 'purchase'],
    },
    {
      key: 'fact_quality_spec',
      label: 'Grain Quality Specs',
      filename: 'fact_quality_spec.csv',
      group: 'fact',
      required: false,
      requiredCols: ['farmer_uid', 'data_year'],
      optionalCols: ['moisture', 'color', 'good_grain_pct', 'broken_grain_pct', 'rice_impurity', 'rice_husk', 'grade', 'price_riel', 'status'],
      aliases: ['fact_quality_spec', 'fact_ppr_spec_record', 'quality_spec', 'spec_record'],
    },
    {
      key: 'fact_farmer_annual_survey',
      label: 'Annual Household Survey',
      filename: 'fact_farmer_annual_survey.csv',
      group: 'fact',
      required: false,
      requiredCols: ['farmer_uid', 'data_year'],
      optionalCols: ['age', 'education', 'household_member', 'women', 'total_income_riel', 'spend_riel', 'cattle', 'buffalo'],
      aliases: ['fact_farmer_annual_survey', 'annual_survey', 'survey'],
    },
  ];

  // ── RFC-4180 CSV Parser ───────────────────────────────────────
  function parseCSV(text) {
    if (!text) return { headers: [], rows: [] };
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

    var rowsRaw = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var len = text.length;

    for (var i = 0; i < len; i++) {
      var ch = text.charCodeAt(i);
      if (inQuotes) {
        if (ch === 34) { // '"'
          if (i + 1 < len && text.charCodeAt(i + 1) === 34) {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += text.charAt(i);
        }
      } else {
        if (ch === 34) {
          inQuotes = true;
        } else if (ch === 44) { // ','
          row.push(field);
          field = '';
        } else if (ch === 13) { // '\r'
          if (i + 1 < len && text.charCodeAt(i + 1) === 10) i++;
          row.push(field);
          if (row.length > 1 || row[0] !== '') rowsRaw.push(row);
          row = [];
          field = '';
        } else if (ch === 10) { // '\n'
          row.push(field);
          if (row.length > 1 || row[0] !== '') rowsRaw.push(row);
          row = [];
          field = '';
        } else {
          field += text.charAt(i);
        }
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      if (row.length > 1 || row[0] !== '') rowsRaw.push(row);
    }

    if (!rowsRaw.length) return { headers: [], rows: [] };

    var headers = rowsRaw[0].map(function (h) { return h.trim(); });
    var hLen = headers.length;
    var objs = new Array(rowsRaw.length - 1);
    for (var r = 1; r < rowsRaw.length; r++) {
      var cells = rowsRaw[r];
      var obj = {};
      for (var c = 0; c < hLen; c++) {
        obj[headers[c]] = c < cells.length ? cells[c] : '';
      }
      objs[r - 1] = obj;
    }

    return { headers: headers, rows: objs };
  }

  // ── Smart Table Detection (filename + headers) ────────────────
  function detectTableKey(filename, headers) {
    var base = (filename || '').toLowerCase().replace(/\.csv$/i, '').replace(/[^a-z0-9_]/g, '_');
    var hSet = {};
    (headers || []).forEach(function (h) { hSet[h.toLowerCase().trim()] = true; });

    // 1. Exact or alias filename match
    for (var i = 0; i < TABLE_SPECS.length; i++) {
      var spec = TABLE_SPECS[i];
      for (var a = 0; a < spec.aliases.length; a++) {
        if (base === spec.aliases[a] || base.indexOf(spec.aliases[a]) !== -1) {
          return spec.key;
        }
      }
    }

    // 2. Header-signature match
    if (hSet['actual_total_rice_production_kg'] || hSet['threshing_method']) return 'fact_threshing';
    if (hSet['total_payment_riel'] && hSet['quantity_kg']) return 'fact_purchase';
    if (hSet['moisture'] || hSet['good_grain_pct'] || hSet['rice_impurity']) return 'fact_quality_spec';
    if (hSet['planted_area_ha'] || hSet['status_harvest'] || hSet['parcel_id']) return 'fact_plot_inspection';
    if (hSet['household_member'] || hSet['spend_riel'] || hSet['cattle']) return 'fact_farmer_annual_survey';
    if (hSet['farmer_uid'] && hSet['village_id'] && !hSet['data_year']) return 'dim_farmer';
    if (hSet['village_id'] && hSet['village_name'] && hSet['site_id']) return 'dim_village';
    if (hSet['site_id'] && hSet['site_name'] && !hSet['village_id']) return 'dim_site';
    if (hSet['irpg_id'] && hSet['irpg_name'] && !hSet['village_id']) return 'dim_irpg';
    if (hSet['variety_id'] && hSet['variety_name']) return 'dim_crop_variety';

    return null;
  }

  function validateTable(tableKey, headers, rows) {
    var spec = TABLE_SPECS.find(function (s) { return s.key === tableKey; });
    if (!spec) return { valid: false, missingCols: ['Unknown table type'], rowCount: rows.length };
    var hSet = {};
    (headers || []).forEach(function (h) { hSet[h.toLowerCase().trim()] = true; });
    var missing = spec.requiredCols.filter(function (col) { return !hSet[col]; });
    return {
      valid: missing.length === 0 && rows.length > 0,
      missingCols: missing,
      rowCount: rows.length,
    };
  }

  // ── Normalization Helpers (1:1 parity with build_data.py) ─────
  function safeFloat(val, def) {
    if (val === null || val === undefined) return def;
    var s = String(val).trim();
    if (!s) return def;
    var n = Number(s);
    return isNaN(n) || !isFinite(n) ? def : n;
  }

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function titleCase(s) {
    return String(s || '').replace(/\w\S*/g, function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    });
  }

  function normalizeCert(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === '0') return 'Unknown';
    if (v === 'organic' || v === 'orgainic') return 'Organic';
    if (v === 'new_organic' || v === 'new organic' || v === 'adhoc' || v === 'ad hoc') return 'New Organic';
    if (v === 'ibis 1' || v === 'ibis i' || v === 'ibis1') return 'Ibis I';
    if (v === 'ibis 2' || v === 'ibis ii' || v === 'ibis2') return 'Ibis II';
    if (v === 'wf' || v === 'wildlife friendly' || v === 'wildlife-friendly') return 'WF';
    return titleCase(v);
  }

  function normalizeLandSit(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === 'unknown' || v === '0' || v === 'none' || v === 'n/a') return 'Not Recorded';
    if (v === 'low land' || v === 'lowland') return 'Lowland';
    if (v === 'highland' || v === 'high land') return 'Highland';
    if (v === 'flooded land' || v === 'flooded') return 'Flooded land';
    return titleCase(v);
  }

  function normalizeLandOwn(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === 'unknown' || v === '0' || v === 'n/a') return 'Not Recorded';
    if (v === 'own') return 'Own';
    if (v.indexOf('give') !== -1 || v.indexOf('someone loan') !== -1) return 'Lent Out';
    if (v.indexOf('loan') !== -1 || v.indexOf('load') !== -1) return 'Land Loan';
    if (v.indexOf('purchase') !== -1) return 'Land Purchase';
    if (v.indexOf('lease') !== -1) return 'Land Lease';
    if (v.indexOf('transfer') !== -1) return 'Land Transfer';
    if (v.indexOf('sale') !== -1) return 'Land Sale';
    return titleCase(v);
  }

  function normalizeIrrigation(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === '0' || v === 'unknown' || v === 'n/a') return 'Not Recorded';
    if (v === 'yes' || v === 'true' || v === '1') return 'Irrigated (Yes)';
    if (v === 'no' || v === 'false') return 'Rain-fed (No)';
    return String(s || '').trim();
  }

  function normalizeFarmerStatus(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === '0') return 'Unknown';
    if (v.indexOf('new') !== -1) return 'New';
    if (v.indexOf('rejoin') !== -1) return 'Rejoin';
    if (v.indexOf('existing') !== -1) return 'Existing';
    return titleCase(v);
  }

  function normalizeThreshing(s) {
    var v = String(s || '').trim().toLowerCase();
    if (!v || v === '0') return 'Unknown';
    if (v.indexOf('machine') !== -1) return 'Machine';
    if (v.indexOf('hand') !== -1) return 'Hand';
    return 'Unknown';
  }

  function normalizeGrade(g) {
    var v = String(g || '').trim();
    if (!v || v === '0') return 'Unknown';
    var vl = v.toLowerCase();
    if (vl === '1') return 'A1';
    if (vl === '2') return 'A2';
    if (vl === '3') return 'B1';
    if (vl === '4' || vl === 'b2' || vl === 'b3' || vl === 'b4' || vl === 'b5') return 'B2';
    if (vl === 'a1' || vl === 'a' || vl === 'a2' || vl === 'b1' || vl === 'b') return v.toUpperCase();
    return v;
  }

  function normalizeColor(c) {
    var raw = String(c || '').trim();
    if (!raw || raw === '0') return 'Not Recorded';
    var low = raw.toLowerCase();
    // Matches clean English, clean Khmer, AND cp1252-mojibake Khmer
    if (low === 'good' || raw.indexOf('ល្អ') !== -1 || raw.indexOf('áž›') !== -1) return 'Good';
    if (low === 'medium' || low === 'mediem' || low === 'meduim') return 'Medium';
    if (raw.indexOf('ស្រអាប់') !== -1 || raw.indexOf('ážŸ') !== -1 || low.indexOf('dull') !== -1) return 'Slightly Dull';
    if (low === 'dark') return 'Dark';
    if (low === 'unknown') return 'Not Recorded';
    return raw;
  }

  function normalizeGender(g) {
    var v = String(g || '').trim().toLowerCase();
    if (v === 'f' || v === 'female') return 'Female';
    if (v === 'm' || v === 'male') return 'Male';
    return 'Unknown';
  }

  function cleanVariety(v) {
    var s = String(v || '').trim();
    if (!s || s === '0' || s.toLowerCase() === 'unknown') return '';
    return s;
  }

  function parseCompliance(r) {
    var c = String(r.compliant || '').trim().toLowerCase();
    if (c === 'yes' || c === 'true' || c === '1') return 'yes';
    if (c === 'no' || c === 'false') return 'no';
    return 'unrecorded';
  }

  function isPlotCompliant(r, certNorm) {
    var flag = parseCompliance(r);
    if (flag === 'yes') return true;
    if (flag === 'no') return false;
    return !!CERTIFIED_STATUSES[certNorm];
  }

  function roundTo(n, digits) {
    var f = Math.pow(10, digits);
    return Math.round(n * f) / f;
  }

  function pct(n, d, digits) {
    return d ? roundTo(n / d * 100, digits == null ? 1 : digits) : 0;
  }

  // ── Compile DashboardData from parsed CSV tables ──────────────
  function compile(tablesMap, fileMetaMap) {
    var sitesList     = (tablesMap.dim_site || []);
    var villagesList  = (tablesMap.dim_village || []);
    var irpgsList     = (tablesMap.dim_irpg || []);
    var varietiesList = (tablesMap.dim_crop_variety || []);
    var farmersList   = (tablesMap.dim_farmer || []);
    var inspections   = (tablesMap.fact_plot_inspection || []);
    var purchases     = (tablesMap.fact_purchase || []);
    var threshings    = (tablesMap.fact_threshing || []);
    var specRecords   = (tablesMap.fact_quality_spec || []);
    var surveys       = (tablesMap.fact_farmer_annual_survey || []);

    // 1. Dimensions & Site Coordinates
    var sitesRaw = {};
    sitesList.forEach(function (r) {
      var sid = String(r.site_id || '').trim();
      if (sid) sitesRaw[sid] = r;
    });

    var siteCoords = {};
    Object.keys(sitesRaw).forEach(function (sid) {
      var sr = sitesRaw[sid];
      var lat = safeFloat(sr.lat, null);
      var lng = safeFloat(sr.lng, null);
      var fb  = DEFAULT_SITE_COORDS[sid] || {};
      siteCoords[sid] = {
        name: String(sr.site_name || fb.name || ('Site ' + sid)).trim(),
        lat: lat !== null ? lat : (fb.lat || 13.5),
        lng: lng !== null ? lng : (fb.lng || 105.5),
      };
    });
    if (!Object.keys(siteCoords).length) {
      Object.keys(DEFAULT_SITE_COORDS).forEach(function (sid) {
        siteCoords[sid] = Object.assign({}, DEFAULT_SITE_COORDS[sid]);
        sitesRaw[sid] = { site_id: sid, site_name: DEFAULT_SITE_COORDS[sid].name, lat: DEFAULT_SITE_COORDS[sid].lat, lng: DEFAULT_SITE_COORDS[sid].lng };
      });
    }

    var villagesRaw = {};
    var villPrefixIndex = {};
    villagesList.forEach(function (r) {
      var vid = String(r.village_id || '').trim();
      if (!vid) return;
      var sid = String(r.site_id || '').trim();
      var copy = Object.assign({}, r);
      copy.site_name = (sitesRaw[sid] && sitesRaw[sid].site_name) ? String(sitesRaw[sid].site_name).trim() : 'Unknown';
      villagesRaw[vid] = copy;
      var nk = normKey(r.village_name);
      if (nk) villPrefixIndex[nk] = vid;
    });

    var irpgsRaw = {};
    irpgsList.forEach(function (r) {
      var id = String(r.irpg_id || '').trim();
      if (id) irpgsRaw[id] = r;
    });

    var varietiesRaw = {};
    varietiesList.forEach(function (r) {
      var id = String(r.variety_id || '').trim();
      if (id) varietiesRaw[id] = r;
    });

    var farmersMap = {};
    farmersList.forEach(function (r) {
      var uid = String(r.farmer_uid || '').trim();
      if (uid) farmersMap[uid] = r;
    });

    var orphanUids = new Set();
    var orphanResolved = new Set();
    var orphanUnresolved = new Set();

    function resolveVillageId(uid) {
      uid = String(uid || '').trim();
      if (!uid) return '';
      var fr = farmersMap[uid];
      if (fr && fr.village_id) return String(fr.village_id).trim();
      orphanUids.add(uid);
      var pipe = uid.indexOf('|');
      var prefix = pipe !== -1 ? uid.slice(0, pipe) : '';
      var vid = villPrefixIndex[normKey(prefix)] || '';
      if (vid) orphanResolved.add(uid);
      else orphanUnresolved.add(uid);
      return vid;
    }

    function resolveSiteId(uid, fallbackSid) {
      var vid = resolveVillageId(uid);
      if (vid && villagesRaw[vid] && villagesRaw[vid].site_id) {
        return String(villagesRaw[vid].site_id).trim();
      }
      return fallbackSid ? String(fallbackSid).trim() : '';
    }

    function getSiteName(sid) {
      return (sitesRaw[sid] && sitesRaw[sid].site_name) ? String(sitesRaw[sid].site_name).trim() : 'Unknown';
    }

    function getVillageName(vid) {
      return (villagesRaw[vid] && villagesRaw[vid].village_name) ? String(villagesRaw[vid].village_name).trim() : 'Unknown';
    }

    // 2. Discover years & farmer primary cert per year
    var yearSet = new Set();
    var farmerYears = {};
    var farmerYrCertCounts = {};

    function addFarmerYear(uid, y) {
      if (!uid || !y) return;
      if (!farmerYears[uid]) farmerYears[uid] = new Set();
      farmerYears[uid].add(y);
    }

    inspections.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (y) yearSet.add(y);
      addFarmerYear(uid, y);
      if (uid && y) {
        var c = normalizeCert(r.status_harvest);
        if (c !== 'Unknown') {
          var k = uid + '||' + y;
          if (!farmerYrCertCounts[k]) farmerYrCertCounts[k] = {};
          farmerYrCertCounts[k][c] = (farmerYrCertCounts[k][c] || 0) + 1;
        }
      }
    });
    purchases.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (y) yearSet.add(y);
      addFarmerYear(uid, y);
    });
    threshings.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (y) yearSet.add(y);
      addFarmerYear(uid, y);
    });

    var farmerYrPrimaryCert = {};
    Object.keys(farmerYrCertCounts).forEach(function (k) {
      var cnt = farmerYrCertCounts[k];
      var bestC = 'Unknown', bestN = -1;
      Object.keys(cnt).forEach(function (c) {
        if (cnt[c] > bestN) { bestN = cnt[c]; bestC = c; }
      });
      farmerYrPrimaryCert[k] = bestC;
    });

    var allYears = Array.from(yearSet).sort();
    var latestYear = allYears.length ? allYears[allYears.length - 1] : '';

    // 3. Cubes (yearly, site_year, site_year_cert)
    function newCube() {
      return {
        farmers: new Set(), insp: 0, compliant: 0, organic: 0,
        area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
        new: 0, existing: 0, rejoin: 0,
        cert: {}, land_sit: {}, land_own: {}, irrigation: {},
        prod_kg: 0, sell_kg: 0, consume_kg: 0, seed_kg: 0,
        thr_machine: 0, thr_hand: 0, thr_unknown: 0,
        purch_kg: 0, purch_riel: 0, purch_amount_riel: 0, purch_n: 0,
      };
    }

    var yrData = {}, syData = {}, sycData = {};
    function getYr(y) { return yrData[y] || (yrData[y] = newCube()); }
    function getSy(sn, y) {
      if (!syData[sn]) syData[sn] = {};
      return syData[sn][y] || (syData[sn][y] = newCube());
    }
    function getSyc(sn, y, c) {
      if (!sycData[sn]) sycData[sn] = {};
      if (!sycData[sn][y]) sycData[sn][y] = {};
      return sycData[sn][y][c] || (sycData[sn][y][c] = newCube());
    }

    var seenYrFs = new Set(), seenSyFs = new Set(), seenSycFs = new Set();
    var compYes = 0, compNo = 0, compUnrec = 0;
    var outlierPlots = 0, outlierThresh = 0;
    var sellConsDiff = 0, sellConsNonzero = 0;
    var qualityZeroExcluded = 0;
    var landSitRecordedYears = new Set();

    inspections.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (!y) return;
      var sn = getSiteName(resolveSiteId(uid, r.site_id));
      var cert = normalizeCert(r.status_harvest);
      var fs = normalizeFarmerStatus(r.farmer_status);
      var lsit = normalizeLandSit(r.land_situation);
      var lown = normalizeLandOwn(r.land_ownership);
      var irrg = normalizeIrrigation(r.irrigation_system);
      if (lsit !== 'Not Recorded') landSitRecordedYears.add(y);

      var cflag = parseCompliance(r);
      if (cflag === 'yes') compYes++;
      else if (cflag === 'no') compNo++;
      else compUnrec++;
      var comp = isPlotCompliant(r, cert);

      var p = safeFloat(r.planted_area_ha, 0);
      var f = safeFloat(r.fallow_area_ha, 0);
      var o = safeFloat(r.other_area_ha !== undefined ? r.other_area_ha : r['other_(ha)'], 0);
      var totA = p + f + o;
      if (totA > 50) outlierPlots++;

      var targets = [
        [getYr(y), seenYrFs, y + '|' + uid + '|' + fs],
        [getSy(sn, y), seenSyFs, sn + '|' + y + '|' + uid + '|' + fs],
        [getSyc(sn, y, cert), seenSycFs, sn + '|' + y + '|' + cert + '|' + uid + '|' + fs],
      ];
      for (var t = 0; t < 3; t++) {
        var b = targets[t][0], ss = targets[t][1], sk = targets[t][2];
        if (uid) b.farmers.add(uid);
        b.insp++;
        if (comp) b.compliant++;
        if (cert === 'Organic') b.organic++;
        b.planted_area_ha += p;
        b.fallow_area_ha += f;
        b.other_area_ha += o;
        b.area_ha += totA;
        if (uid && !ss.has(sk)) {
          ss.add(sk);
          if (fs === 'New') b.new++;
          else if (fs === 'Existing') b.existing++;
          else if (fs === 'Rejoin') b.rejoin++;
        }
        b.cert[cert] = (b.cert[cert] || 0) + 1;
        b.land_sit[lsit] = (b.land_sit[lsit] || 0) + 1;
        b.land_own[lown] = (b.land_own[lown] || 0) + 1;
        b.irrigation[irrg] = (b.irrigation[irrg] || 0) + 1;
      }
    });

    threshings.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (!y) return;
      var sn = getSiteName(resolveSiteId(uid, r.site_id));
      var cert = farmerYrPrimaryCert[uid + '||' + y] || 'Unknown';

      var prod = safeFloat(r.actual_total_rice_production_kg, 0);
      var sell = safeFloat(r.paddy_prepare_for_sell_kg, 0);
      var cons = safeFloat(r.paddy_keep_for_consumption_kg, 0);
      var seed = safeFloat(r.paddy_keep_for_seeds_kg, 0);
      if (prod > 50000) outlierThresh++;
      if (sell > 0 || cons > 0) {
        sellConsNonzero++;
        if (Math.abs(sell - cons) > 0.01) sellConsDiff++;
      }
      var m = normalizeThreshing(r.threshing_method);

      var buckets = [getYr(y), getSy(sn, y), getSyc(sn, y, cert)];
      for (var i = 0; i < 3; i++) {
        var b = buckets[i];
        b.prod_kg += prod;
        b.sell_kg += sell;
        b.consume_kg += cons;
        b.seed_kg += seed;
        if (m === 'Machine') b.thr_machine++;
        else if (m === 'Hand') b.thr_hand++;
        else b.thr_unknown++;
      }
    });

    purchases.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      var uid = String(r.farmer_uid || '').trim();
      if (!y) return;
      var sn = getSiteName(resolveSiteId(uid, r.site_id));
      var cert = normalizeCert(r.status);
      if (cert === 'Unknown') cert = farmerYrPrimaryCert[uid + '||' + y] || 'Unknown';

      var q = safeFloat(r.quantity_kg, 0);
      var riel = safeFloat(r.total_payment_riel, 0);
      var amt = safeFloat(r.total_amount_riel, 0);
      if (amt <= 0) amt = safeFloat(r.unit_price_riel, 0) * q;

      var buckets = [getYr(y), getSy(sn, y), getSyc(sn, y, cert)];
      for (var i = 0; i < 3; i++) {
        var b = buckets[i];
        b.purch_kg += q;
        b.purch_riel += riel;
        b.purch_amount_riel += amt;
        b.purch_n++;
      }
    });

    var sellConsumeDuplicated = (sellConsNonzero > 0 && sellConsDiff === 0);

    function serializeBucket(d, includeYear) {
      var fc = d.farmers.size;
      var yieldHa = d.planted_area_ha ? d.prod_kg / d.planted_area_ha : 0;
      var avgPrice = d.purch_kg ? d.purch_amount_riel / d.purch_kg : 0;
      var obj = {
        unique_farmers: fc,
        new: d.new, existing: d.existing, rejoin: d.rejoin,
        inspection_count: d.insp,
        compliant_count: d.compliant,
        organic_count: d.organic,
        compliance_rate: pct(d.compliant, d.insp, 1),
        organic_rate: pct(d.organic, d.insp, 1),
        total_area_ha: roundTo(d.area_ha, 1),
        planted_area_ha: roundTo(d.planted_area_ha, 1),
        fallow_area_ha: roundTo(d.fallow_area_ha, 1),
        other_area_ha: roundTo(d.other_area_ha, 1),
        prod_kg: Math.round(d.prod_kg),
        sell_kg: Math.round(d.sell_kg),
        consume_kg: Math.round(d.consume_kg),
        seed_kg: Math.round(d.seed_kg),
        avg_yield_kg_ha: roundTo(yieldHa, 1),
        thr_machine: d.thr_machine,
        thr_hand: d.thr_hand,
        thr_unknown: d.thr_unknown,
        purch_kg: Math.round(d.purch_kg),
        purch_riel: Math.round(d.purch_riel),
        purch_amount_riel: Math.round(d.purch_amount_riel),
        purch_n: d.purch_n,
        avg_price_riel_kg: Math.round(avgPrice),
        cert: d.cert,
        land_sit: d.land_sit,
        land_own: d.land_own,
        irrigation: d.irrigation,
      };
      if (includeYear) {
        obj.year = includeYear;
        obj.total_inspections = d.insp;
      }
      return obj;
    }

    var yearlyTrend = allYears.map(function (y) { return serializeBucket(getYr(y), y); });

    var siteYear = {};
    Object.keys(syData).sort().forEach(function (sn) {
      siteYear[sn] = {};
      Object.keys(syData[sn]).sort().forEach(function (y) {
        siteYear[sn][y] = serializeBucket(syData[sn][y]);
      });
    });

    var siteYearCert = {};
    Object.keys(sycData).sort().forEach(function (sn) {
      siteYearCert[sn] = {};
      Object.keys(sycData[sn]).sort().forEach(function (y) {
        siteYearCert[sn][y] = {};
        Object.keys(sycData[sn][y]).sort().forEach(function (c) {
          siteYearCert[sn][y][c] = serializeBucket(sycData[sn][y][c]);
        });
      });
    });

    // 4. Weighted Quality Cube
    function newQ() {
      return {
        n: 0, grades: {}, colors: {}, cert: {},
        moist_sum: 0, moist_n: 0,
        good_sum: 0, good_n: 0,
        broken_sum: 0, broken_n: 0,
        imp_sum: 0, imp_n: 0,
        husk_sum: 0, husk_n: 0,
        price_grade: {},
      };
    }
    var qy = {}, qsy = {}, qsyc = {};
    function getQy(y) { return qy[y] || (qy[y] = newQ()); }
    function getQsy(sn, y) {
      if (!qsy[sn]) qsy[sn] = {};
      return qsy[sn][y] || (qsy[sn][y] = newQ());
    }
    function getQsyc(sn, y, c) {
      if (!qsyc[sn]) qsyc[sn] = {};
      if (!qsyc[sn][y]) qsyc[sn][y] = {};
      return qsyc[sn][y][c] || (qsyc[sn][y][c] = newQ());
    }

    specRecords.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      if (!y) return;
      var uid = String(r.farmer_uid || '').trim();
      var sn = getSiteName(resolveSiteId(uid, r.site_id));
      var grade = normalizeGrade(r.grade);
      var color = normalizeColor(r.color);
      var cert = normalizeCert(r.status);
      if (cert === 'Unknown') cert = farmerYrPrimaryCert[uid + '||' + y] || 'Unknown';

      var m = safeFloat(r.moisture, null);
      var gg = safeFloat(r.good_grain_pct, null);
      var bg = safeFloat(r.broken_grain_pct, null);
      var imp = safeFloat(r.rice_impurity, null);
      var husk = safeFloat(r.rice_husk, null);
      var p = safeFloat(r.price_riel, 0);

      var unmeasuredGrain = (gg === 0 && (bg === null || bg === 0));
      if (unmeasuredGrain) qualityZeroExcluded++;

      var buckets = [getQy(y), getQsy(sn, y), getQsyc(sn, y, cert)];
      for (var i = 0; i < 3; i++) {
        var d = buckets[i];
        d.n++;
        d.grades[grade] = (d.grades[grade] || 0) + 1;
        d.colors[color] = (d.colors[color] || 0) + 1;
        d.cert[cert] = (d.cert[cert] || 0) + 1;
        if (m !== null && m > 0 && m < 30) { d.moist_sum += m; d.moist_n++; }
        if (!unmeasuredGrain) {
          if (gg !== null && gg > 0 && gg <= 100) { d.good_sum += gg; d.good_n++; }
          if (bg !== null && bg >= 0 && bg <= 100 && (gg === null || gg > 0 || bg > 0)) { d.broken_sum += bg; d.broken_n++; }
        }
        if (imp !== null && imp >= 0 && imp <= 100) { d.imp_sum += imp; d.imp_n++; }
        if (husk !== null && husk >= 0 && husk <= 100) { d.husk_sum += husk; d.husk_n++; }
        if (p > 0) {
          if (!d.price_grade[grade]) d.price_grade[grade] = [0, 0];
          d.price_grade[grade][0] += p;
          d.price_grade[grade][1] += 1;
        }
      }
    });

    function serQ(d) {
      var pg = {};
      Object.keys(d.price_grade).forEach(function (g) {
        if (d.price_grade[g][1]) pg[g] = Math.round(d.price_grade[g][0] / d.price_grade[g][1]);
      });
      return {
        total_records: d.n,
        grades: d.grades,
        colors: d.colors,
        cert: d.cert,
        avg_moisture: d.moist_n ? roundTo(d.moist_sum / d.moist_n, 2) : null,
        avg_good_grain: d.good_n ? roundTo(d.good_sum / d.good_n, 1) : null,
        avg_broken_grain: d.broken_n ? roundTo(d.broken_sum / d.broken_n, 1) : null,
        avg_impurity: d.imp_n ? roundTo(d.imp_sum / d.imp_n, 2) : null,
        avg_husk: d.husk_n ? roundTo(d.husk_sum / d.husk_n, 2) : null,
        avg_price_by_grade: pg,
      };
    }

    function serQRaw(d) {
      var pg = {};
      Object.keys(d.price_grade).forEach(function (g) {
        if (d.price_grade[g][1]) pg[g] = [Math.round(d.price_grade[g][0]), d.price_grade[g][1]];
      });
      return {
        n: d.n,
        grades: d.grades,
        colors: d.colors,
        moist_sum: roundTo(d.moist_sum, 2), moist_n: d.moist_n,
        good_sum: roundTo(d.good_sum, 2), good_n: d.good_n,
        broken_sum: roundTo(d.broken_sum, 2), broken_n: d.broken_n,
        imp_sum: roundTo(d.imp_sum, 2), imp_n: d.imp_n,
        husk_sum: roundTo(d.husk_sum, 2), husk_n: d.husk_n,
        price_grade: pg,
      };
    }

    var qualityByYear = {};
    Object.keys(qy).sort().forEach(function (y) { qualityByYear[y] = serQ(qy[y]); });
    var qualityBySiteYear = {};
    Object.keys(qsy).sort().forEach(function (sn) {
      qualityBySiteYear[sn] = {};
      Object.keys(qsy[sn]).sort().forEach(function (y) { qualityBySiteYear[sn][y] = serQ(qsy[sn][y]); });
    });
    var qualityCube = {};
    Object.keys(qsyc).sort().forEach(function (sn) {
      qualityCube[sn] = {};
      Object.keys(qsyc[sn]).sort().forEach(function (y) {
        qualityCube[sn][y] = {};
        Object.keys(qsyc[sn][y]).sort().forEach(function (c) {
          qualityCube[sn][y][c] = serQRaw(qsyc[sn][y][c]);
        });
      });
    });

    // 5. Variety Cube
    var varYr = {}, varSy = {}, varSyc = {};
    function touchVar(obj, k) { return obj[k] || (obj[k] = { kg: 0, riel: 0, amt: 0, n: 0 }); }

    purchases.forEach(function (r) {
      var y = String(r.data_year || '').trim();
      if (!y) return;
      var v = String(r.variety || 'Unknown').trim();
      var uid = String(r.farmer_uid || '').trim();
      var sn = getSiteName(resolveSiteId(uid, r.site_id));
      var cert = normalizeCert(r.status);
      if (cert === 'Unknown') cert = farmerYrPrimaryCert[uid + '||' + y] || 'Unknown';

      var kg = safeFloat(r.quantity_kg, 0);
      var rl = safeFloat(r.total_payment_riel, 0);
      var amt = safeFloat(r.total_amount_riel, 0);
      if (amt <= 0) amt = safeFloat(r.unit_price_riel, 0) * kg;

      if (!varYr[v]) varYr[v] = {};
      if (!varSy[v]) varSy[v] = {};
      if (!varSy[v][sn]) varSy[v][sn] = {};
      if (!varSyc[v]) varSyc[v] = {};
      if (!varSyc[v][sn]) varSyc[v][sn] = {};
      if (!varSyc[v][sn][y]) varSyc[v][sn][y] = {};

      [touchVar(varYr[v], y), touchVar(varSy[v][sn], y), touchVar(varSyc[v][sn][y], cert)].forEach(function (d) {
        d.kg += kg; d.riel += rl; d.amt += amt; d.n++;
      });
    });

    function serVar(d) {
      return { kg: Math.round(d.kg), riel: Math.round(d.riel), n: d.n, avg_price: d.kg ? Math.round(d.amt / d.kg) : 0 };
    }
    var varietyYear = {};
    Object.keys(varYr).sort().forEach(function (v) {
      varietyYear[v] = {};
      Object.keys(varYr[v]).sort().forEach(function (y) { varietyYear[v][y] = serVar(varYr[v][y]); });
    });
    var varietySiteYear = {};
    Object.keys(varSy).sort().forEach(function (v) {
      varietySiteYear[v] = {};
      Object.keys(varSy[v]).sort().forEach(function (sn) {
        varietySiteYear[v][sn] = {};
        Object.keys(varSy[v][sn]).sort().forEach(function (y) { varietySiteYear[v][sn][y] = serVar(varSy[v][sn][y]); });
      });
    });
    var varietyCube = {};
    Object.keys(varSyc).sort().forEach(function (v) {
      varietyCube[v] = {};
      Object.keys(varSyc[v]).sort().forEach(function (sn) {
        varietyCube[v][sn] = {};
        Object.keys(varSyc[v][sn]).sort().forEach(function (y) {
          varietyCube[v][sn][y] = {};
          Object.keys(varSyc[v][sn][y]).sort().forEach(function (c) {
            varietyCube[v][sn][y][c] = serVar(varSyc[v][sn][y][c]);
          });
        });
      });
    });

    // 6. Farmer Records + Per-Year History
    var fstats = {};
    function getFstat(uid) {
      if (!fstats[uid]) {
        fstats[uid] = {
          insp: 0, compliant: 0, area_ha: 0, planted_area_ha: 0, fallow_area_ha: 0, other_area_ha: 0,
          prod_kg: 0, purch_riel: 0, purch_kg: 0,
          years: new Set(), varieties: new Set(), certs: new Set(),
          latest_year: '', latest_cert: '', quality_n: 0, history: {}
        };
      }
      return fstats[uid];
    }
    function getFhist(d, y) {
      if (!d.history[y]) {
        d.history[y] = {
          cert: '', certs: new Set(), insp: 0, comp: 0,
          area_ha: 0, planted_ha: 0, fallow_ha: 0, other_ha: 0,
          prod_kg: 0, purch_kg: 0, purch_riel: 0
        };
      }
      return d.history[y];
    }

    inspections.forEach(function (r) {
      var uid = String(r.farmer_uid || '').trim();
      var y = String(r.data_year || '').trim();
      if (!uid || !y) return;
      var d = getFstat(uid);
      var cs = normalizeCert(r.status_harvest);
      var comp = isPlotCompliant(r, cs);
      d.insp++;
      if (comp) d.compliant++;
      var p = safeFloat(r.planted_area_ha, 0);
      var f = safeFloat(r.fallow_area_ha, 0);
      var o = safeFloat(r.other_area_ha !== undefined ? r.other_area_ha : r['other_(ha)'], 0);
      var totA = p + f + o;
      d.planted_area_ha += p;
      d.fallow_area_ha += f;
      d.other_area_ha += o;
      d.area_ha += totA;
      d.years.add(y);

      var v = cleanVariety(r.variety);
      if (v) d.varieties.add(v);
      if (cs !== 'Unknown') d.certs.add(cs);
      if (y >= d.latest_year) { d.latest_year = y; d.latest_cert = cs; }

      var h = getFhist(d, y);
      h.insp++;
      if (comp) h.comp++;
      if (cs !== 'Unknown') { h.certs.add(cs); h.cert = cs; }
      h.area_ha += totA;
      h.planted_ha += p;
      h.fallow_ha += f;
      h.other_ha += o;
    });

    threshings.forEach(function (r) {
      var uid = String(r.farmer_uid || '').trim();
      var y = String(r.data_year || '').trim();
      if (!uid) return;
      var d = getFstat(uid);
      var pkg = safeFloat(r.actual_total_rice_production_kg, 0);
      d.prod_kg += pkg;
      if (y) {
        d.years.add(y);
        getFhist(d, y).prod_kg += pkg;
      }
    });

    purchases.forEach(function (r) {
      var uid = String(r.farmer_uid || '').trim();
      var y = String(r.data_year || '').trim();
      if (!uid) return;
      var d = getFstat(uid);
      var rl = safeFloat(r.total_payment_riel, 0);
      var q = safeFloat(r.quantity_kg, 0);
      var cs = normalizeCert(r.status);
      d.purch_riel += rl;
      d.purch_kg += q;
      var v = cleanVariety(r.variety);
      if (v) d.varieties.add(v);
      if (y) {
        d.years.add(y);
        var h = getFhist(d, y);
        h.purch_riel += rl;
        h.purch_kg += q;
        if (cs !== 'Unknown') {
          h.certs.add(cs);
          if (!h.cert) h.cert = cs;
          d.certs.add(cs);
          if (y >= d.latest_year) { d.latest_year = y; d.latest_cert = cs; }
        }
      }
    });

    specRecords.forEach(function (r) {
      var uid = String(r.farmer_uid || '').trim();
      if (uid) getFstat(uid).quality_n++;
    });

    var allUids = Object.keys(farmersMap);
    var seenUidSet = new Set(allUids);
    Object.keys(fstats).sort().forEach(function (uid) {
      if (uid && !seenUidSet.has(uid)) {
        allUids.push(uid);
        seenUidSet.add(uid);
      }
    });

    var farmerRecords = [];
    var genderRecordedCount = 0;

    allUids.forEach(function (uid) {
      var r = farmersMap[uid];
      var inReg = !!r;
      var vid = resolveVillageId(uid);
      var v = villagesRaw[vid] || {};
      var sid = String(v.site_id || '').trim();
      var s = sitesRaw[sid] || {};
      var d = fstats[uid];

      var gender = normalizeGender(r ? r.gender : '');
      if (gender !== 'Unknown') genderRecordedCount++;

      var ti = d ? d.insp : 0;
      var ar = d ? d.area_ha : 0;
      var ap = d ? d.planted_area_ha : 0;
      var af = d ? d.fallow_area_ha : 0;
      var ao = d ? d.other_area_ha : 0;
      var pk = d ? d.prod_kg : 0;
      var yh = ap > 0 ? roundTo(pk / ap, 1) : null;
      var cr = (d && ti) ? pct(d.compliant, ti, 1) : null;
      var yrs = d ? Array.from(d.years).sort() : [];

      var fYrs = farmerYears[uid] ? Array.from(farmerYears[uid]).sort() : [];
      var firstYr = fYrs.length ? fYrs[0] : '';
      var lastYr = fYrs.length ? fYrs[fYrs.length - 1] : '';
      var isActive = (lastYr && lastYr >= latestYear) ? 'Yes' : 'No';

      var formattedHist = {};
      if (d) {
        Object.keys(d.history).sort().forEach(function (y) {
          var h = d.history[y];
          var hCerts = Array.from(h.certs).sort();
          if (!hCerts.length && h.cert) hCerts = [h.cert];
          formattedHist[y] = {
            cert: h.cert || (hCerts[0] || d.latest_cert || 'Unknown'),
            certs: hCerts,
            insp: h.insp,
            comp: h.comp,
            compliant: h.insp ? (h.comp === h.insp) : true,
            area_ha: roundTo(h.area_ha, 2),
            planted_ha: roundTo(h.planted_ha, 2),
            fallow_ha: roundTo(h.fallow_ha, 2),
            other_ha: roundTo(h.other_ha, 2),
            prod_kg: Math.round(h.prod_kg),
            purch_kg: Math.round(h.purch_kg),
            purch_riel: Math.round(h.purch_riel),
          };
        });
      }

      var pipe = uid.indexOf('|');
      var familyId = r && r.family_id ? String(r.family_id).trim() : (pipe !== -1 ? uid.slice(pipe + 1) : '');
      farmerRecords.push({
        uid: uid,
        family_id: familyId,
        site: (s.site_name || v.site_name || 'Unknown').trim(),
        village: (v.village_name || 'Unknown').trim(),
        gender: gender,
        in_registry: inReg,
        first_year: firstYr,
        last_year: lastYr,
        active: isActive,
        insp_total: ti,
        compliance: cr,
        area_ha: roundTo(ar, 2),
        planted_area_ha: roundTo(ap, 2),
        fallow_area_ha: roundTo(af, 2),
        other_area_ha: roundTo(ao, 2),
        prod_kg: Math.round(pk),
        purch_riel: d ? Math.round(d.purch_riel) : 0,
        purch_kg: d ? Math.round(d.purch_kg) : 0,
        avg_yield: yh,
        varieties: d ? Array.from(d.varieties).sort() : [],
        certs: d ? Array.from(d.certs).sort() : [],
        latest_cert: d ? d.latest_cert : '',
        years: yrs,
        years_count: yrs.length,
        quality_n: d ? d.quality_n : 0,
        history: formattedHist,
      });
    });

    farmerRecords.sort(function (a, b) { return b.prod_kg - a.prod_kg; });

    // 7. Village stats, Cohort & Site Summary
    var villAll = {}, villByYr = {};
    farmerRecords.forEach(function (fr) {
      var vn = fr.village;
      if (!vn || vn === 'Unknown') return;
      if (!villAll[vn]) {
        villAll[vn] = { farmers: new Set(), site: fr.site, prod_kg: 0, area_ha: 0, planted_area_ha: 0, purch_kg: 0, purch_riel: 0 };
      }
      var va = villAll[vn];
      va.site = fr.site;
      if (fr.years.length) va.farmers.add(fr.uid);
      va.prod_kg += fr.prod_kg;
      va.area_ha += fr.area_ha;
      va.planted_area_ha += fr.planted_area_ha;
      va.purch_kg += fr.purch_kg;
      va.purch_riel += fr.purch_riel;

      if (!villByYr[vn]) villByYr[vn] = {};
      Object.keys(fr.history).forEach(function (y) {
        var h = fr.history[y];
        if (!villByYr[vn][y]) {
          villByYr[vn][y] = { farmers: new Set(), prod_kg: 0, area_ha: 0, planted_area_ha: 0, purch_kg: 0, purch_riel: 0 };
        }
        var vy = villByYr[vn][y];
        vy.farmers.add(fr.uid);
        vy.prod_kg += h.prod_kg;
        vy.area_ha += h.area_ha;
        vy.planted_area_ha += h.planted_ha;
        vy.purch_kg += h.purch_kg;
        vy.purch_riel += h.purch_riel;
      });
    });

    var villageStats = Object.keys(villAll).map(function (vn) {
      var d = villAll[vn];
      return {
        village: vn, site: d.site, total_farmers: d.farmers.size,
        prod_kg: Math.round(d.prod_kg),
        area_ha: roundTo(d.area_ha, 1),
        planted_area_ha: roundTo(d.planted_area_ha, 1),
        avg_yield_kg_ha: d.planted_area_ha ? roundTo(d.prod_kg / d.planted_area_ha, 1) : 0,
        purch_kg: Math.round(d.purch_kg),
        purch_riel: Math.round(d.purch_riel),
      };
    }).sort(function (a, b) { return b.prod_kg - a.prod_kg; });

    var villageByYear = {};
    Object.keys(villByYr).sort().forEach(function (vn) {
      villageByYear[vn] = {};
      Object.keys(villByYr[vn]).sort().forEach(function (y) {
        var d = villByYr[vn][y];
        villageByYear[vn][y] = {
          farmers: d.farmers.size,
          prod_kg: Math.round(d.prod_kg),
          area_ha: roundTo(d.area_ha, 1),
          planted_area_ha: roundTo(d.planted_area_ha, 1),
          avg_yield_kg_ha: d.planted_area_ha ? roundTo(d.prod_kg / d.planted_area_ha, 1) : 0,
          purch_kg: Math.round(d.purch_kg),
          purch_riel: Math.round(d.purch_riel),
        };
      });
    });

    var cohortOut = {};
    farmerRecords.forEach(function (fr) {
      var jy = fr.first_year;
      if (!jy) return;
      if (!cohortOut[jy]) cohortOut[jy] = {};
      fr.years.forEach(function (ay) {
        if (ay >= jy) cohortOut[jy][ay] = (cohortOut[jy][ay] || 0) + 1;
      });
    });

    var siteSummary = {};
    Object.keys(siteCoords).forEach(function (sid) {
      var sc = siteCoords[sid];
      var sn = sc.name;
      var d = (siteYear[sn] && siteYear[sn][latestYear]) || {};
      var vcount = villageStats.filter(function (v) {
        return v.site === sn && villageByYear[v.village] && villageByYear[v.village][latestYear];
      }).length;
      siteSummary[sn] = {
        site_id: sid, site_name: sn, lat: sc.lat, lng: sc.lng,
        total_farmers: d.unique_farmers || 0,
        total_villages: vcount,
        prod_kg: d.prod_kg || 0,
        purch_riel: d.purch_riel || 0,
        purch_amount_riel: d.purch_amount_riel || 0,
        area_ha: d.total_area_ha || 0,
        planted_area_ha: d.planted_area_ha || 0,
        fallow_area_ha: d.fallow_area_ha || 0,
        other_area_ha: d.other_area_ha || 0,
        avg_yield: d.avg_yield_kg_ha || 0,
        compliance_rate: d.compliance_rate || 0,
        organic_rate: d.organic_rate || 0,
      };
    });

    // 8. Overall KPIs & Data Quality Diagnostics
    var allInspF = new Set();
    inspections.forEach(function (r) { var u = String(r.farmer_uid || '').trim(); if (u) allInspF.add(u); });
    var allP = 0, allR = 0, allAmt = 0, allQ = 0, allPlanted = 0, allFallow = 0, allOther = 0, allC = 0, allOrg = 0, allI = 0;
    yearlyTrend.forEach(function (d) {
      allP += d.prod_kg; allR += d.purch_riel; allAmt += d.purch_amount_riel; allQ += d.purch_kg;
      allPlanted += d.planted_area_ha; allFallow += d.fallow_area_ha; allOther += d.other_area_ha;
      allC += d.compliant_count; allOrg += d.organic_count; allI += d.inspection_count;
    });
    allPlanted = roundTo(allPlanted, 1);
    allFallow = roundTo(allFallow, 1);
    allOther = roundTo(allOther, 1);
    var allA = roundTo(allPlanted + allFallow + allOther, 1);

    var overallKpis = {
      total_farmers: allInspF.size,
      total_prod_kg: Math.round(allP),
      total_purch_riel: Math.round(allR),
      total_purch_amount_riel: Math.round(allAmt),
      total_purch_kg: Math.round(allQ),
      compliance_rate: pct(allC, allI, 1),
      organic_rate: pct(allOrg, allI, 1),
      total_area_ha: allA,
      total_planted_area_ha: allPlanted,
      total_fallow_area_ha: allFallow,
      total_other_area_ha: allOther,
      avg_yield_kg_ha: allPlanted ? roundTo(allP / allPlanted, 1) : 0,
      avg_price_riel_kg: allQ ? Math.round(allAmt / allQ) : 0,
      capture_rate: pct(allQ, allP, 1),
      total_inspections: allI,
      total_purchases: purchases.length,
      total_threshings: threshings.length,
      total_spec_records: specRecords.length,
    };

    var warnings = [];
    if (sellConsumeDuplicated) {
      warnings.push({
        severity: 'warn',
        table: 'fact_threshing',
        message: 'paddy_prepare_for_sell_kg and paddy_keep_for_consumption_kg are identical across all rows. Production Disposition chart automatically uses Verified Program Purchases vs. Seeds Kept vs. Household/Other Retained.'
      });
    }
    if (orphanUids.size > 0) {
      warnings.push({
        severity: orphanUnresolved.size ? 'warn' : 'info',
        table: 'dim_farmer',
        message: orphanUids.size + ' farmer_uids appear in fact tables but are missing in dim_farmer.csv (' + orphanResolved.size + ' auto-resolved via UID prefix, ' + orphanUnresolved.size + ' unresolved).'
      });
    }
    if (compNo === 0 && inspections.length > 0) {
      warnings.push({
        severity: 'info',
        table: 'fact_plot_inspection',
        message: 'No non-compliant ("No") records found (' + compYes.toLocaleString() + ' explicit "Yes", ' + compUnrec.toLocaleString() + ' unrecorded). Overview highlights Full Organic Certification %.'
      });
    }
    if (qualityZeroExcluded > 0) {
      warnings.push({
        severity: 'info',
        table: 'fact_quality_spec',
        message: qualityZeroExcluded.toLocaleString() + ' unmeasured rows (0% good & 0% broken grain) were excluded from grain quality averages; Khmer encoding variants in color were normalized.'
      });
    }
    if (farmerRecords.length > 0 && genderRecordedCount < farmerRecords.length) {
      warnings.push({
        severity: 'info',
        table: 'dim_farmer',
        message: 'Gender is recorded for ' + genderRecordedCount.toLocaleString() + ' of ' + farmerRecords.length.toLocaleString() + ' farmers (' + pct(genderRecordedCount, farmerRecords.length, 1) + '%).'
      });
    }
    if (outlierPlots > 0 || outlierThresh > 0) {
      warnings.push({
        severity: 'warn',
        table: 'data_validation',
        message: 'Potential data-entry outliers detected: ' + outlierPlots + ' plot(s) > 50 Ha and ' + outlierThresh + ' threshing record(s) > 50 MT. Review before database migration.'
      });
    }

    var landSurveyStart = Array.from(landSitRecordedYears).sort()[0] || '';
    var sourceFiles = {};
    TABLE_SPECS.forEach(function (spec) {
      var rows = tablesMap[spec.key] || [];
      var fm = fileMetaMap && fileMetaMap[spec.key];
      sourceFiles[spec.key] = {
        filename: fm ? fm.filename : (rows.length ? spec.filename : ''),
        rows: rows.length,
      };
    });

    return {
      meta: {
        generated_at: new Date().toISOString(),
        source: 'csv_upload',
        source_files: sourceFiles,
        years: allYears,
        latest_year: latestYear,
        record_counts: overallKpis,
        data_quality: {
          orphan_uids_count: orphanUids.size,
          orphan_uids_resolved: orphanResolved.size,
          orphan_uids_unresolved: orphanUnresolved.size,
          sell_consume_duplicated: sellConsumeDuplicated,
          has_non_compliant: compNo > 0,
          compliant_explicit_yes: compYes,
          compliant_explicit_no: compNo,
          compliant_unrecorded: compUnrec,
          gender_recorded_count: genderRecordedCount,
          gender_total_count: farmerRecords.length,
          quality_zero_excluded: qualityZeroExcluded,
          outlier_plots: outlierPlots,
          outlier_threshings: outlierThresh,
          land_survey_start_year: landSurveyStart,
          warnings: warnings,
        },
      },
      overall_kpis: overallKpis,
      yearly_trend: yearlyTrend,
      site_year: siteYear,
      site_year_cert: siteYearCert,
      village_stats: villageStats,
      village_by_year: villageByYear,
      quality_by_year: qualityByYear,
      quality_by_site_year: qualityBySiteYear,
      quality_cube: qualityCube,
      farmer_cohort: cohortOut,
      variety_year: varietyYear,
      variety_site_year: varietySiteYear,
      variety_cube: varietyCube,
      farmer_records: farmerRecords,
      site_summary: siteSummary,
      site_coords: siteCoords,
      dimensions: {
        sites: Object.keys(sitesRaw).map(function (k) { return sitesRaw[k]; }),
        villages: Object.keys(villagesRaw).map(function (k) { return villagesRaw[k]; }),
        varieties: Object.keys(varietiesRaw).map(function (k) { return varietiesRaw[k]; }),
        irpgs: Object.keys(irpgsRaw).map(function (k) { return irpgsRaw[k]; }),
      },
    };
  }

  // ── IndexedDB Persistence for Uploaded CSV Sessions ───────────
  var DB_NAME = 'FarmDataDashboardDB';
  var DB_STORE = 'datasets';
  var DB_KEY = 'uploaded_dashboard_data';

  function openDB() {
    return new Promise(function (resolve, reject) {
      try {
        if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function (e) {
          var db = e.target.result;
          if (!db.objectStoreNames.contains(DB_STORE)) {
            db.createObjectStore(DB_STORE);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function saveUploadedData(data) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(data, DB_KEY);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    }).catch(function () { return false; });
  }

  function loadUploadedData() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var req = tx.objectStore(DB_STORE).get(DB_KEY);
        req.onsuccess = function () { db.close(); resolve(req.result || null); };
        req.onerror = function () { db.close(); reject(req.error); };
      });
    }).catch(function () { return null; });
  }

  function clearUploadedData() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(DB_KEY);
        tx.oncomplete = function () { db.close(); resolve(true); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    }).catch(function () { return false; });
  }

  // ── Export compiled dashboard_data.js ─────────────────────────
  function exportDashboardJs(data) {
    var payload =
      '/* Generated in-browser by Farm Data Dashboard CSV Uploader */\n' +
      '/* Generated: ' + new Date().toISOString() + ' */\n' +
      'window.DASHBOARD_DATA=' + JSON.stringify(data) + ';\n';
    var blob = new Blob([payload], { type: 'application/javascript;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'dashboard_data.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  return {
    TABLE_SPECS: TABLE_SPECS,
    parseCSV: parseCSV,
    detectTableKey: detectTableKey,
    validateTable: validateTable,
    compile: compile,
    saveUploadedData: saveUploadedData,
    loadUploadedData: loadUploadedData,
    clearUploadedData: clearUploadedData,
    exportDashboardJs: exportDashboardJs,
  };
})();
