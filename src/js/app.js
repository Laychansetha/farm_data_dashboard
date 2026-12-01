/* ============================================================
   app.js  —  Main controller, router, filters, map, records,
              and browser-side CSV Upload & Data Source Manager
   ============================================================ */

(function () {
  'use strict';

  // ── Application State ────────────────────────────────────────
  var state = {
    currentTab: 'overview',
    years: new Set(),
    sites: new Set(),
    certs: new Set(),
  };

  var mapInstance = null;
  var mapMarkers = [];
  var currentSelectedSite = null;

  // Table Pagination & Search state
  var tableSearch = '';
  var tableFilterSite = '';
  var tableFilterCert = '';
  var tableFilterGender = '';
  var tableSortCol = 'prod_kg';
  var tableSortDesc = true;
  var tablePage = 1;
  var tablePageSize = 15;

  // CSV Upload staging state (tableKey -> { filename, headers, rows, validation })
  var stagedTables = {};
  var singleTargetTableKey = null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, type) {
    var container = document.getElementById('toast-container');
    if (!container) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 4000);
  }

  // ── Initialisation ──────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', function () {
    Charts.initDefaults();
    setupNavigation();
    setupFilters();
    setupRecordsTable();
    setupSidebarToggle();
    setupModalKeyHandlers();
    setupCsvManager();

    var boot = function (dataset) {
      var loaderBar = document.getElementById('loader-bar');
      if (loaderBar) loaderBar.style.width = '100%';

      if (dataset) {
        loadDataset(dataset, false);
        setTimeout(function () {
          var screen = document.getElementById('loading-screen');
          if (screen) screen.style.display = 'none';
        }, 250);
      } else {
        var screen = document.getElementById('loading-screen');
        if (screen) screen.style.display = 'none';
        var noData = document.getElementById('no-data-screen');
        if (noData) noData.style.display = 'flex';
      }
    };

    // Prefer persisted browser-uploaded CSV dataset if present, else preloaded window.DASHBOARD_DATA
    if (typeof CsvEngine !== 'undefined' && CsvEngine.loadUploadedData) {
      CsvEngine.loadUploadedData().then(function (saved) {
        if (saved && saved.meta && saved.yearly_trend) {
          boot(saved);
        } else if (typeof window.DASHBOARD_DATA !== 'undefined') {
          boot(window.DASHBOARD_DATA);
        } else {
          boot(null);
        }
      });
    } else if (typeof window.DASHBOARD_DATA !== 'undefined') {
      boot(window.DASHBOARD_DATA);
    } else {
      boot(null);
    }
  });

  // ── Hot-Swap Dataset Loader ─────────────────────────────────
  function loadDataset(dataset, announce) {
    Data.init(dataset);

    var noData = document.getElementById('no-data-screen');
    if (noData) noData.style.display = 'none';

    // Reset filter sets to all values in new dataset
    state.years.clear();
    state.sites.clear();
    state.certs.clear();
    Data.getAllYears().forEach(function (y) { state.years.add(y); });
    Data.getAllSites().forEach(function (s) { state.sites.add(s); });
    Data.getAllCerts().forEach(function (c) { state.certs.add(c); });

    // Reset local table filters & selected map site
    currentSelectedSite = null;
    tableSearch = '';
    tableFilterSite = '';
    tableFilterCert = '';
    tableFilterGender = '';
    tablePage = 1;
    var searchInput = document.getElementById('records-search');
    if (searchInput) searchInput.value = '';

    buildFilterDropdowns();
    ['year', 'site', 'cert'].forEach(updateFilterBadges);
    updateSidebarMeta();
    refreshCurrentView();

    if (announce) {
      var meta = Data.getMeta();
      var yrs = meta.years || [];
      var yrRange = yrs.length > 1 ? (yrs[0] + '–' + yrs[yrs.length - 1]) : (yrs[0] || '—');
      showToast('Dataset loaded (' + yrRange + ', ' + (dataset.farmer_records || []).length.toLocaleString() + ' profiles)');
    }
  }

  // ── Sidebar Meta & Source Indicator ─────────────────────────
  function updateSidebarMeta() {
    var meta = Data.getMeta();
    var isUpload = meta.source === 'csv_upload';

    var srcEl = document.getElementById('sidebar-source');
    if (srcEl) {
      srcEl.textContent = isUpload ? 'Uploaded CSVs' : 'Preloaded CSVs';
      srcEl.style.color = isUpload ? 'var(--gold)' : 'var(--green)';
    }

    var badgeEl = document.getElementById('topbar-source-badge');
    if (badgeEl) {
      badgeEl.textContent = isUpload ? 'Uploaded' : 'Default';
      badgeEl.classList.toggle('is-uploaded', isUpload);
    }

    var genEl = document.getElementById('sidebar-gen-date');
    if (genEl && meta.generated_at) {
      genEl.textContent = new Date(meta.generated_at).toLocaleDateString();
    }

    var yearsStr = '—';
    if (meta.years && meta.years.length > 0) {
      var sortedYears = meta.years.slice().sort();
      yearsStr = sortedYears.length > 1
        ? sortedYears[0] + '–' + sortedYears[sortedYears.length - 1]
        : sortedYears[0];
    }
    var yearsEl = document.getElementById('sidebar-years');
    if (yearsEl) yearsEl.textContent = yearsStr;
  }

  // ── Sidebar Toggle ──────────────────────────────────────────
  function setupSidebarToggle() {
    var btn = document.getElementById('sidebar-toggle');
    var sidebar = document.getElementById('sidebar');
    if (btn && sidebar) {
      btn.addEventListener('click', function () {
        sidebar.classList.toggle('collapsed');
        setTimeout(function () {
          window.dispatchEvent(new Event('resize'));
          if (state.currentTab === 'geography' && mapInstance) mapInstance.invalidateSize();
        }, 300);
      });
    }
  }

  // ── Navigation ──────────────────────────────────────────────
  function setupNavigation() {
    var items = document.querySelectorAll('.nav-item');
    items.forEach(function (item) {
      item.addEventListener('click', function () {
        var tabId = this.getAttribute('data-tab');
        if (!tabId) return;

        items.forEach(function (el) { el.classList.remove('active'); });
        this.classList.add('active');

        document.querySelectorAll('.tab-pane').forEach(function (el) {
          el.classList.remove('active');
        });
        var targetPane = document.getElementById('tab-' + tabId);
        if (targetPane) targetPane.classList.add('active');

        var pageTitle = document.getElementById('page-title');
        if (pageTitle) {
          pageTitle.textContent = this.getAttribute('title') || this.textContent;
        }

        state.currentTab = tabId;
        refreshCurrentView();

        if (tabId === 'geography' && mapInstance) {
          setTimeout(function () {
            mapInstance.invalidateSize();
          }, 120);
        }
      });
    });
  }

  // ── Filter UI Rendering ─────────────────────────────────────
  function buildFilterDropdowns() {
    buildDropdownContent('year', Data.getAllYears());
    buildDropdownContent('site', Data.getAllSites());
    buildDropdownContent('cert', Data.getAllCerts());

    var recSiteSel = document.getElementById('rec-filter-site');
    if (recSiteSel) {
      recSiteSel.innerHTML = '<option value="">All Sites</option>';
      Data.getAllSites().forEach(function (s) {
        recSiteSel.innerHTML += '<option value="' + escapeHtml(s) + '">' + escapeHtml(s) + '</option>';
      });
    }

    var recCertSel = document.getElementById('rec-filter-cert');
    if (recCertSel) {
      recCertSel.innerHTML = '<option value="">All Certifications</option>';
      Data.getAllCerts().forEach(function (c) {
        recCertSel.innerHTML += '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
      });
    }

    var recGenSel = document.getElementById('rec-filter-gender');
    if (recGenSel) {
      recGenSel.innerHTML = '<option value="">All Genders</option>' +
        '<option value="Female">Female</option>' +
        '<option value="Male">Male</option>' +
        '<option value="Unknown">Not Recorded</option>';
    }
  }

  function buildDropdownContent(name, allValues) {
    var drop = document.getElementById('fd-' + name);
    if (!drop) return;
    drop.innerHTML = '';

    var header = document.createElement('div');
    header.className = 'filter-dropdown-actions';
    header.style.cssText = 'display:flex; justify-content:space-between; padding:6px 10px; border-bottom:1px solid var(--border); margin-bottom:6px; font-size:0.75rem;';

    var allBtn = document.createElement('span');
    allBtn.className = 'filter-action-all text-green';
    allBtn.style.cssText = 'cursor:pointer; font-weight:600;';
    allBtn.textContent = 'Select All';
    allBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      allValues.forEach(function (val) { state[name + 's'].add(val); });
      drop.querySelectorAll('.filter-option').forEach(function (opt) {
        opt.classList.add('checked');
        var cb = opt.querySelector('input');
        if (cb) cb.checked = true;
      });
      updateFilterBadges(name);
      tablePage = 1;
      refreshCurrentView();
    });

    var noneBtn = document.createElement('span');
    noneBtn.className = 'filter-action-none text-muted';
    noneBtn.style.cssText = 'cursor:pointer;';
    noneBtn.textContent = 'Clear';
    noneBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      state[name + 's'].clear();
      drop.querySelectorAll('.filter-option').forEach(function (opt) {
        opt.classList.remove('checked');
        var cb = opt.querySelector('input');
        if (cb) cb.checked = false;
      });
      updateFilterBadges(name);
      tablePage = 1;
      refreshCurrentView();
    });

    header.appendChild(allBtn);
    header.appendChild(noneBtn);
    drop.appendChild(header);

    allValues.forEach(function (val) {
      var isChecked = state[name + 's'].has(val);
      var opt = document.createElement('div');
      opt.className = 'filter-option' + (isChecked ? ' checked' : '');
      opt.innerHTML = '<input type="checkbox" ' + (isChecked ? 'checked' : '') + ' data-val="' + escapeHtml(val) + '"> <span>' + escapeHtml(val) + '</span>';

      opt.addEventListener('click', function (e) {
        var cb = opt.querySelector('input[type=checkbox]');
        if (e.target !== cb) {
          cb.checked = !cb.checked;
        }
        if (cb.checked) {
          opt.classList.add('checked');
          state[name + 's'].add(val);
        } else {
          opt.classList.remove('checked');
          state[name + 's'].delete(val);
        }
        updateFilterBadges(name);
        tablePage = 1;
        refreshCurrentView();
      });

      drop.appendChild(opt);
    });
  }

  // ── Filter Interaction Logic ────────────────────────────────
  function setupFilters() {
    var dropdowns = ['year', 'site', 'cert'];

    dropdowns.forEach(function (name) {
      var btn = document.getElementById('fb-' + name);
      var drop = document.getElementById('fd-' + name);
      if (!btn || !drop) return;

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = drop.classList.contains('open');
        closeAllDropdowns();
        if (!open) {
          drop.classList.add('open');
          btn.classList.add('active');
        }
      });

      drop.addEventListener('click', function (e) {
        e.stopPropagation();
      });
    });

    document.addEventListener('click', closeAllDropdowns);

    var resetBtn = document.getElementById('btn-reset-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (!Data.ready()) return;
        state.years.clear();
        state.sites.clear();
        state.certs.clear();

        Data.getAllYears().forEach(function (y) { state.years.add(y); });
        Data.getAllSites().forEach(function (s) { state.sites.add(s); });
        Data.getAllCerts().forEach(function (c) { state.certs.add(c); });

        dropdowns.forEach(function (name) {
          var drop = document.getElementById('fd-' + name);
          if (drop) {
            drop.querySelectorAll('.filter-option').forEach(function (opt) {
              opt.classList.add('checked');
              var cb = opt.querySelector('input');
              if (cb) cb.checked = true;
            });
          }
          updateFilterBadges(name);
        });

        tableSearch = '';
        tableFilterSite = '';
        tableFilterCert = '';
        tableFilterGender = '';
        tablePage = 1;
        var searchInput = document.getElementById('records-search');
        if (searchInput) searchInput.value = '';
        var rSite = document.getElementById('rec-filter-site');
        if (rSite) rSite.value = '';
        var rCert = document.getElementById('rec-filter-cert');
        if (rCert) rCert.value = '';
        var rGen = document.getElementById('rec-filter-gender');
        if (rGen) rGen.value = '';

        refreshCurrentView();
      });
    }
  }

  function closeAllDropdowns() {
    document.querySelectorAll('.filter-dropdown').forEach(function (el) { el.classList.remove('open'); });
    document.querySelectorAll('.filter-btn').forEach(function (el) { el.classList.remove('active'); });
  }

  function updateFilterBadges(name) {
    var all = name === 'year' ? Data.getAllYears() : name === 'site' ? Data.getAllSites() : Data.getAllCerts();
    var set = state[name + 's'];
    var badge = document.getElementById('fb-' + name + '-badge');
    var btn = document.getElementById('fb-' + name);
    if (!badge || !btn) return;

    if (all.length > 0 && set.size === all.length) {
      badge.textContent = 'All';
      btn.classList.remove('has-filter');
    } else if (set.size === 0) {
      badge.textContent = 'None';
      btn.classList.add('has-filter');
    } else {
      badge.textContent = set.size;
      btn.classList.add('has-filter');
    }
  }

  // ── Dispatch Update for Active Tab ──────────────────────────
  function refreshCurrentView() {
    if (!Data.ready()) return;
    Views.update(state.currentTab, state);

    if (state.currentTab === 'geography') {
      updateGeography();
    } else if (state.currentTab === 'records') {
      updateRecords();
    }
  }

  // ── Leaflet Map Logic ───────────────────────────────────────
  function updateGeography() {
    var mapEl = document.getElementById('leaflet-map');
    if (!mapEl) return;

    if (!mapInstance) {
      mapInstance = L.map('leaflet-map').setView([13.6, 106.0], 7.5);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        attribution: '&copy; <a href="https://www.esri.com/">Esri</a>, HERE, Garmin, FAO, NOAA, USGS',
        maxZoom: 16
      }).addTo(mapInstance);
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
        attribution: '',
        maxZoom: 16
      }).addTo(mapInstance);
    }

    setTimeout(function () {
      if (mapInstance) mapInstance.invalidateSize();
    }, 100);

    mapMarkers.forEach(function (m) { mapInstance.removeLayer(m); });
    mapMarkers = [];

    var summary = Data.getSiteSummary(state);
    var activeSites = Object.keys(summary).filter(function (sn) { return state.sites.has(sn); });
    var maxFarmers = Math.max.apply(null, activeSites.map(function (s) { return summary[s].total_farmers || 0; })) || 1;

    activeSites.forEach(function (name) {
      var d = summary[name];
      var c = Charts.SITE_COLORS[name] || '#6B7280';
      var rad = 10 + ((d.total_farmers || 0) / maxFarmers) * 20;

      var marker = L.circleMarker([d.lat, d.lng], {
        radius: rad,
        fillColor: c,
        fillOpacity: 0.65,
        color: '#07091A',
        weight: 2
      }).addTo(mapInstance);

      var popupHtml = '<strong>Site: ' + escapeHtml(name) + '</strong><br>' +
        'Unique Farmers: ' + (d.total_farmers || 0).toLocaleString() + '<br>' +
        'Planted Area: ' + (d.planted_area_ha || 0).toLocaleString() + ' Ha<br>' +
        'Paddy Prod: ' + Data.kgFmt(d.prod_kg) + '<br>' +
        'Avg Yield: ' + Data.numFmt(d.avg_yield, 1) + ' Kg/Ha<br>' +
        'Organic Share: ' + Data.pctFmt(d.organic_rate);

      marker.bindPopup(popupHtml);
      marker.on('click', function () {
        currentSelectedSite = name;
        showSiteSidebar(name, d);
      });
      mapMarkers.push(marker);
    });

    if (activeSites.length > 0) {
      var siteToSelect = (currentSelectedSite && activeSites.indexOf(currentSelectedSite) !== -1)
        ? currentSelectedSite
        : activeSites.slice().sort(function (a, b) { return (summary[b].total_farmers || 0) - (summary[a].total_farmers || 0); })[0];
      showSiteSidebar(siteToSelect, summary[siteToSelect]);
    } else {
      clearSiteSidebar();
    }

    Charts.renderSiteComparison('chart-site-comparison', Data.getSiteTotals(state));
  }

  function clearSiteSidebar() {
    var nameEl = document.getElementById('geo-site-name');
    if (nameEl) nameEl.textContent = 'No sites selected';
    var badge = document.getElementById('geo-site-badge');
    if (badge) { badge.textContent = ''; badge.style.display = 'none'; }
    var kpis = document.getElementById('geo-site-kpis');
    if (kpis) kpis.innerHTML = '<div class="text-muted" style="padding:16px;">Select at least one site from the top filter.</div>';
    var vSection = document.getElementById('geo-village-section');
    if (vSection) vSection.style.display = 'none';
    var tSection = document.getElementById('geo-trend-section');
    if (tSection) tSection.style.display = 'none';
  }

  function showSiteSidebar(name, d) {
    if (!d) return;
    document.getElementById('geo-site-name').textContent = name;
    var badge = document.getElementById('geo-site-badge');
    if (badge) {
      badge.style.display = 'inline-block';
      badge.className = 'chart-badge';
      var col = Charts.SITE_COLORS[name] || '#6B7280';
      badge.style.background = col + '20';
      badge.style.color = col;
      badge.textContent = 'Active Site';
    }

    var vSection = document.getElementById('geo-village-section');
    if (vSection) vSection.style.display = 'block';
    var tSection = document.getElementById('geo-trend-section');
    if (tSection) tSection.style.display = 'block';

    var vData = Data.getVillageStats(state)
      .filter(function (v) { return v.site === name; })
      .sort(function (a, b) { return b.total_farmers - a.total_farmers; });

    var vCount = document.getElementById('geo-village-count');
    if (vCount) vCount.textContent = '(' + vData.length + ')';

    var kpis = document.getElementById('geo-site-kpis');
    if (kpis) {
      var plantedPct = (d.area_ha ? (d.planted_area_ha / d.area_ha * 100) : 0);
      var fallowPct  = (d.area_ha ? (d.fallow_area_ha / d.area_ha * 100) : 0);
      var otherPct   = (d.area_ha ? (d.other_area_ha / d.area_ha * 100) : 0);

      kpis.innerHTML =
        '<div class="geo-kpi-item"><div class="geo-kpi-label">Unique Farmers</div><div class="geo-kpi-val">' + (d.total_farmers || 0).toLocaleString() + '</div></div>' +
        '<div class="geo-kpi-item" style="flex-direction:column; align-items:stretch; gap:6px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center;">' +
            '<div class="geo-kpi-label">Farmland Area</div>' +
            '<div class="geo-kpi-val">' + (d.area_ha || 0).toLocaleString() + ' Ha</div>' +
          '</div>' +
          '<div class="geo-land-progress-bar" style="display:flex; height:6px; border-radius:3px; overflow:hidden; margin:4px 0; background:rgba(255,255,255,0.1);">' +
            '<div style="width:' + plantedPct + '%; background:#00D4A8;" title="Planted"></div>' +
            '<div style="width:' + fallowPct + '%; background:#F59E0B;" title="Fallow"></div>' +
            '<div style="width:' + otherPct + '%; background:#A78BFA;" title="Other"></div>' +
          '</div>' +
          '<div class="geo-land-legend" style="display:flex; flex-direction:column; gap:4px; font-size:0.72rem; color:var(--text-2); margin-top:2px;">' +
            '<div style="display:flex; justify-content:space-between;"><span><span style="display:inline-block; width:6px; height:6px; background:#00D4A8; border-radius:50%; margin-right:6px;"></span>Planted:</span><span class="fw-600" style="color:var(--text);">' + (d.planted_area_ha || 0).toLocaleString() + ' Ha</span></div>' +
            '<div style="display:flex; justify-content:space-between;"><span><span style="display:inline-block; width:6px; height:6px; background:#F59E0B; border-radius:50%; margin-right:6px;"></span>Fallow:</span><span class="fw-600" style="color:var(--text);">' + (d.fallow_area_ha || 0).toLocaleString() + ' Ha</span></div>' +
            '<div style="display:flex; justify-content:space-between;"><span><span style="display:inline-block; width:6px; height:6px; background:#A78BFA; border-radius:50%; margin-right:6px;"></span>Other:</span><span class="fw-600" style="color:var(--text);">' + (d.other_area_ha || 0).toLocaleString() + ' Ha</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="geo-kpi-item"><div class="geo-kpi-label">Avg Paddy Yield</div><div class="geo-kpi-val">' + Data.numFmt(d.avg_yield, 1) + ' Kg/Ha</div></div>' +
        '<div class="geo-kpi-item"><div class="geo-kpi-label">Net Farmer Payout</div><div class="geo-kpi-val">' + Data.rielFmt(d.purch_riel) + '</div></div>' +
        '<div class="geo-kpi-item"><div class="geo-kpi-label">Full Organic Share</div><div class="geo-kpi-val">' + Data.pctFmt(d.organic_rate) + '</div></div>';
    }

    var vList = document.getElementById('geo-village-list');
    if (vList) {
      vList.innerHTML = '';
      if (!vData.length) {
        vList.innerHTML = '<div class="text-muted" style="font-size:0.8rem; padding:8px 0;">No active villages recorded for this selection.</div>';
      } else {
        vData.forEach(function (v) {
          vList.innerHTML += '<div class="geo-village-item">' + escapeHtml(v.village) + ' <span>' + v.total_farmers.toLocaleString() + ' farmers</span></div>';
        });
      }
    }

    // Filtered sparkline (respects active Year + Cert filters!)
    var filteredSyd = Data.getSiteYearData(state);
    if (filteredSyd && filteredSyd[name]) {
      Charts.renderMiniSiteTrend('chart-geo-site-trend', name, filteredSyd[name]);
    } else {
      Charts.destroy('chart-geo-site-trend');
    }
  }

  // ── Farmer Record Table ─────────────────────────────────────
  function setupRecordsTable() {
    var searchInput = document.getElementById('records-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        tableSearch = this.value;
        tablePage = 1;
        updateRecords();
      });
    }

    var rSite = document.getElementById('rec-filter-site');
    if (rSite) {
      rSite.addEventListener('change', function () {
        tableFilterSite = this.value;
        tablePage = 1;
        updateRecords();
      });
    }

    var rCert = document.getElementById('rec-filter-cert');
    if (rCert) {
      rCert.addEventListener('change', function () {
        tableFilterCert = this.value;
        tablePage = 1;
        updateRecords();
      });
    }

    var rGen = document.getElementById('rec-filter-gender');
    if (rGen) {
      rGen.addEventListener('change', function () {
        tableFilterGender = this.value;
        tablePage = 1;
        updateRecords();
      });
    }

    document.querySelectorAll('#records-table th.sortable').forEach(function (th) {
      th.addEventListener('click', function () {
        var col = this.getAttribute('data-col');
        if (tableSortCol === col) {
          tableSortDesc = !tableSortDesc;
        } else {
          tableSortCol = col;
          tableSortDesc = true;
        }

        document.querySelectorAll('#records-table th').forEach(function (el) {
          el.classList.remove('sort-asc', 'sort-desc');
        });
        this.classList.add(tableSortDesc ? 'sort-desc' : 'sort-asc');
        updateRecords();
      });
    });

    var initialTh = document.querySelector('#records-table th[data-col="' + tableSortCol + '"]');
    if (initialTh) {
      initialTh.classList.add(tableSortDesc ? 'sort-desc' : 'sort-asc');
    }

    var exportBtn = document.getElementById('btn-export-csv');
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);

    var modalClose = document.getElementById('modal-close');
    if (modalClose) modalClose.addEventListener('click', closeFarmerModal);
  }

  function setupModalKeyHandlers() {
    var farmerModal = document.getElementById('farmer-modal');
    if (farmerModal) {
      farmerModal.addEventListener('click', function (e) {
        if (e.target === this) closeFarmerModal();
      });
    }

    var csvModal = document.getElementById('csv-modal');
    if (csvModal) {
      csvModal.addEventListener('click', function (e) {
        if (e.target === this) closeCsvModal();
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.keyCode === 27) {
        closeFarmerModal();
        closeCsvModal();
      }
    });
  }

  function closeFarmerModal() {
    var modal = document.getElementById('farmer-modal');
    if (modal) modal.style.display = 'none';
  }

  function closeCsvModal() {
    var modal = document.getElementById('csv-modal');
    if (modal) modal.style.display = 'none';
  }

  function fallback(val, suffix) {
    if (val == null || val === '' || val === 'Unknown') return '—';
    return escapeHtml(val) + (suffix || '');
  }

  function updateRecords() {
    var data = Data.getFarmerRecords(state, tableSearch, tableFilterSite, tableFilterCert, tableFilterGender);

    data.sort(function (a, b) {
      var valA = a[tableSortCol];
      var valB = b[tableSortCol];
      if (valA == null) return tableSortDesc ? 1 : -1;
      if (valB == null) return tableSortDesc ? -1 : 1;
      if (typeof valA === 'string') {
        return tableSortDesc ? valB.localeCompare(valA) : valA.localeCompare(valB);
      }
      if (valA < valB) return tableSortDesc ? 1 : -1;
      if (valA > valB) return tableSortDesc ? -1 : 1;
      return 0;
    });

    var countBadge = document.getElementById('records-count');
    if (countBadge) {
      var isScoped = !Data.isAllYearsSelected(state) || !Data.isAllCertsSelected(state);
      countBadge.textContent = data.length.toLocaleString() + ' farmers' + (isScoped ? ' (filtered period)' : '');
    }

    var totalPages = Math.ceil(data.length / tablePageSize) || 1;
    if (tablePage > totalPages) tablePage = totalPages;
    var startIdx = (tablePage - 1) * tablePageSize;
    var pageData = data.slice(startIdx, startIdx + tablePageSize);

    var tbody = document.getElementById('records-tbody');
    if (tbody) {
      tbody.innerHTML = '';
      if (!pageData.length) {
        tbody.innerHTML = '<tr><td colspan="13" class="empty-state" style="text-align:center; padding:32px;">No farmers match the current filter selection</td></tr>';
      } else {
        pageData.forEach(function (f) {
          var tr = document.createElement('tr');
          var certCls = f.latest_cert ? 'cert-' + f.latest_cert.replace(/\s+/g, '-') : 'cert-Unknown';
          tr.innerHTML =
            '<td class="fw-700 text-blue">' + fallback(f.uid) + '</td>' +
            '<td>' + fallback(f.site) + '</td>' +
            '<td>' + fallback(f.village) + '</td>' +
            '<td>' + fallback(f.gender) + '</td>' +
            '<td>' + fallback(f.first_year) + '</td>' +
            '<td>' + (f.years_count ? f.years_count + ' yrs' : '—') + '</td>' +
            '<td>' + (f.insp_total != null ? f.insp_total : '—') + '</td>' +
            '<td>' + (f.compliance !== null ? f.compliance + '%' : '—') + '</td>' +
            '<td>' + (f.area_ha != null ? f.area_ha.toFixed(2) + ' Ha' : '—') + '</td>' +
            '<td>' + (f.prod_kg != null ? Data.numFmt(f.prod_kg) + ' Kg' : '—') + '</td>' +
            '<td>' + (f.purch_riel != null ? Data.rielFmt(f.purch_riel) : '—') + '</td>' +
            '<td><span class="cert-badge ' + escapeHtml(certCls) + '">' + escapeHtml(f.latest_cert || 'Unknown') + '</span></td>' +
            '<td><button class="action-btn" data-uid="' + escapeHtml(f.uid) + '" title="View Profile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg></button></td>';

          tr.querySelector('.action-btn').addEventListener('click', function () {
            openFarmerModal(f);
          });

          tbody.appendChild(tr);
        });
      }
    }

    renderPagination(totalPages, data.length);
  }

  function renderPagination(totalPages, totalCount) {
    var container = document.getElementById('records-pagination');
    if (!container) return;
    container.innerHTML = '';

    var start = totalCount ? (tablePage - 1) * tablePageSize + 1 : 0;
    var end = Math.min(start + tablePageSize - 1, totalCount);

    var label = document.createElement('div');
    label.className = 'pagination-info';
    label.textContent = totalCount ? 'Showing ' + start + '–' + end + ' of ' + totalCount.toLocaleString() + ' farmers' : 'No records';
    container.appendChild(label);

    if (totalPages <= 1) return;

    var btns = document.createElement('div');
    btns.className = 'pagination-btns';

    var prev = document.createElement('button');
    prev.className = 'page-btn';
    prev.innerHTML = '←';
    prev.disabled = tablePage === 1;
    prev.addEventListener('click', function () { tablePage--; updateRecords(); });
    btns.appendChild(prev);

    var maxLinks = 5;
    var startLink = Math.max(1, tablePage - Math.floor(maxLinks / 2));
    var endLink = Math.min(totalPages, startLink + maxLinks - 1);
    if (endLink - startLink < maxLinks - 1) {
      startLink = Math.max(1, endLink - maxLinks + 1);
    }

    for (var i = startLink; i <= endLink; i++) {
      var link = document.createElement('button');
      link.className = 'page-btn ' + (i === tablePage ? 'active' : '');
      link.textContent = i;
      (function (page) {
        link.addEventListener('click', function () { tablePage = page; updateRecords(); });
      })(i);
      btns.appendChild(link);
    }

    var next = document.createElement('button');
    next.className = 'page-btn';
    next.innerHTML = '→';
    next.disabled = tablePage === totalPages;
    next.addEventListener('click', function () { tablePage++; updateRecords(); });
    btns.appendChild(next);

    container.appendChild(btns);
  }

  // ── Profile Detail Modal ────────────────────────────────────
  function openFarmerModal(f) {
    var titleEl = document.getElementById('modal-farmer-id');
    if (titleEl) titleEl.textContent = 'Farmer Profile: ' + (f.uid || '—');

    var metaEl = document.getElementById('modal-farmer-meta');
    if (metaEl) {
      var regNote = f.in_registry === false ? ' | Auto-resolved UID' : '';
      metaEl.textContent = (f.gender && f.gender !== 'Unknown' ? f.gender : 'Gender unrecorded') +
        ' | Family: ' + (f.family_id || '—') + ' | ' + (f.village || '—') + ', ' + (f.site || '—') + regNote;
    }

    var periodTag = f._isFilteredPeriod ? 'Selected Period' : 'Cumulative';
    var mk = document.getElementById('modal-kpis');
    if (mk) {
      mk.innerHTML =
        '<div class="modal-kpi"><div class="modal-kpi-val">' + Data.kgFmt(f.prod_kg) + '</div><div class="modal-kpi-label">' + periodTag + ' Prod</div></div>' +
        '<div class="modal-kpi"><div class="modal-kpi-val">' + Data.rielFmt(f.purch_riel) + '</div><div class="modal-kpi-label">' + periodTag + ' Payout</div></div>' +
        '<div class="modal-kpi"><div class="modal-kpi-val">' + (f.area_ha != null ? f.area_ha.toFixed(2) + ' Ha' : '—') + '</div><div class="modal-kpi-label">' + periodTag + ' Land</div>' +
          '<div class="modal-kpi-sub text-muted" style="font-size:0.74rem; margin-top:4px; line-height:1.3;">Planted: ' + (f.planted_area_ha != null ? f.planted_area_ha.toFixed(2) : '0.00') + ' Ha<br>Fallow: ' + (f.fallow_area_ha != null ? f.fallow_area_ha.toFixed(2) : '0.00') + ' Ha</div></div>';
    }

    var timeline = document.getElementById('modal-cert-timeline');
    if (timeline) {
      timeline.innerHTML = '';
      if (f.history && Object.keys(f.history).length > 0) {
        var histYears = Object.keys(f.history).sort();
        histYears.forEach(function (y) {
          var h = f.history[y];
          var inFilter = state.years.has(y);
          var item = document.createElement('div');
          item.className = 'cert-timeline-row';
          item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; width:100%; padding:8px 12px; margin-bottom:4px; background:var(--surface); border-radius:6px; border:1px solid var(--border); font-size:0.82rem;' + (inFilter ? '' : ' opacity:0.5;');
          var certCls = h.cert ? 'cert-' + h.cert.replace(/\s+/g, '-') : 'cert-Unknown';
          item.innerHTML =
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="fw-700 text-green" style="min-width:40px;">' + escapeHtml(y) + '</span>' +
              '<span class="cert-year-badge ' + escapeHtml(certCls) + '">' + escapeHtml(h.cert || 'Unknown') + '</span>' +
            '</div>' +
            '<div style="display:flex; gap:14px; color:var(--text-2); font-size:0.78rem; flex-wrap:wrap;">' +
              '<span>Planted: <strong style="color:var(--text);">' + (h.planted_ha ? h.planted_ha.toFixed(2) + ' Ha' : '—') + '</strong></span>' +
              '<span>Prod: <strong style="color:var(--text);">' + (h.prod_kg ? Data.kgFmt(h.prod_kg) : '—') + '</strong></span>' +
              '<span>Payout: <strong style="color:var(--text);">' + (h.purch_riel ? Data.rielFmt(h.purch_riel) : '—') + '</strong></span>' +
            '</div>';
          timeline.appendChild(item);
        });
      } else {
        timeline.innerHTML = '<span class="text-muted">No yearly history recorded</span>';
      }
    }

    var varWrap = document.getElementById('modal-varieties');
    if (varWrap) {
      varWrap.innerHTML = '';
      var cleanVars = (f.varieties || []).filter(function (v) { return v && v !== '0'; });
      if (cleanVars.length > 0) {
        cleanVars.forEach(function (v) {
          varWrap.innerHTML += '<span class="tag">' + escapeHtml(v) + '</span>';
        });
      } else {
        varWrap.innerHTML = '<span class="text-muted">No crop varieties recorded</span>';
      }
    }

    var yrsWrap = document.getElementById('modal-years');
    if (yrsWrap) {
      yrsWrap.innerHTML = '';
      var allYrs = f.history ? Object.keys(f.history).sort() : (f.years || []);
      if (allYrs.length > 0) {
        allYrs.forEach(function (y) {
          yrsWrap.innerHTML += '<span class="tag year">' + escapeHtml(y) + '</span>';
        });
      } else {
        yrsWrap.innerHTML = '<span class="text-muted">No active years recorded</span>';
      }
    }

    var modal = document.getElementById('farmer-modal');
    if (modal) modal.style.display = 'flex';
  }

  // ── Reliable Blob CSV Export ────────────────────────────────
  function exportCSV() {
    var data = Data.getFarmerRecords(state, tableSearch, tableFilterSite, tableFilterCert, tableFilterGender);
    if (!data.length) {
      showToast('No farmer records to export.', 'warn');
      return;
    }

    var headers = ['Farmer UID', 'Family ID', 'Site', 'Village', 'Gender', 'First Year', 'Years Active', 'Inspections', 'Compliance %', 'Total Area (Ha)', 'Planted Area (Ha)', 'Production (Kg)', 'Net Payout (KHR)', 'Latest Cert'];
    var lines = [headers.join(',')];

    data.forEach(function (f) {
      var row = [
        f.uid, f.family_id, f.site, f.village, f.gender, f.first_year, f.years_count, f.insp_total,
        f.compliance !== null ? f.compliance : '', f.area_ha, f.planted_area_ha, f.prod_kg, f.purch_riel, f.latest_cert
      ];
      lines.push(row.map(function (val) {
        return '"' + String(val == null ? '' : val).replace(/"/g, '""') + '"';
      }).join(','));
    });

    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'farm_data_farmer_records.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('Exported ' + data.length.toLocaleString() + ' farmer records to CSV');
  }

  // ── CSV Upload & Data Source Manager ────────────────────────
  function setupCsvManager() {
    var openBtn = document.getElementById('btn-open-csv-modal');
    var nodataBtn = document.getElementById('btn-nodata-upload');
    var closeBtn = document.getElementById('csv-modal-close');
    var dropzone = document.getElementById('csv-dropzone');
    var fileInput = document.getElementById('csv-file-input');
    var applyBtn = document.getElementById('btn-csv-apply');
    var clearBtn = document.getElementById('btn-csv-clear-staged');
    var resetDefBtn = document.getElementById('btn-csv-reset-default');
    var exportJsBtn = document.getElementById('btn-csv-export-js');

    if (openBtn) openBtn.addEventListener('click', openCsvModal);
    if (nodataBtn) nodataBtn.addEventListener('click', openCsvModal);
    if (closeBtn) closeBtn.addEventListener('click', closeCsvModal);

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', function () {
        singleTargetTableKey = null;
        fileInput.value = '';
        fileInput.click();
      });

      dropzone.addEventListener('dragover', function (e) {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', function () {
        dropzone.classList.remove('dragover');
      });
      dropzone.addEventListener('drop', function (e) {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        singleTargetTableKey = null;
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          handleUploadedFiles(e.dataTransfer.files);
        }
      });

      fileInput.addEventListener('change', function () {
        if (this.files && this.files.length) {
          handleUploadedFiles(this.files, singleTargetTableKey);
          singleTargetTableKey = null;
        }
      });
    }

    if (applyBtn) applyBtn.addEventListener('click', applyStagedCsvs);

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        stagedTables = {};
        setCsvFeedback('', '');
        renderCsvManagerState();
      });
    }

    if (resetDefBtn) {
      resetDefBtn.addEventListener('click', function () {
        if (typeof window.DASHBOARD_DATA === 'undefined') {
          showToast('No preloaded dashboard_data.js available.', 'warn');
          return;
        }
        stagedTables = {};
        CsvEngine.clearUploadedData().then(function () {
          loadDataset(window.DASHBOARD_DATA, false);
          setCsvFeedback('Reverted to preloaded dataset.', 'success');
          renderCsvManagerState();
          showToast('Reverted to preloaded dataset');
        });
      });
    }

    if (exportJsBtn) {
      exportJsBtn.addEventListener('click', function () {
        if (!Data.ready()) {
          showToast('No dataset loaded to export.', 'warn');
          return;
        }
        CsvEngine.exportDashboardJs(Data.raw());
        showToast('Downloaded compiled dashboard_data.js');
      });
    }
  }

  function openCsvModal() {
    setCsvFeedback('', '');
    renderCsvManagerState();
    var modal = document.getElementById('csv-modal');
    if (modal) modal.style.display = 'flex';
  }

  function setCsvFeedback(msg, level) {
    var el = document.getElementById('csv-upload-feedback');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.className = 'csv-feedback ' + (level || 'success');
    el.textContent = msg;
    el.style.display = 'block';
  }

  function handleUploadedFiles(fileList, forcedKey) {
    var files = Array.prototype.slice.call(fileList).filter(function (f) {
      return /\.csv$/i.test(f.name) || f.type === 'text/csv';
    });
    if (!files.length) {
      setCsvFeedback('Please select valid .csv files.', 'error');
      return;
    }

    setCsvFeedback('Reading and parsing ' + files.length + ' CSV file(s)…', 'warn');

    var promises = files.map(function (file) {
      return new Promise(function (resolve) {
        var reader = new FileReader();
        reader.onload = function (ev) {
          var text = ev.target.result || '';
          var parsed = CsvEngine.parseCSV(text);
          var key = (forcedKey && files.length === 1) ? forcedKey : CsvEngine.detectTableKey(file.name, parsed.headers);
          if (!key) {
            resolve({ ok: false, filename: file.name, reason: 'Unrecognized CSV table schema' });
            return;
          }
          var validation = CsvEngine.validateTable(key, parsed.headers, parsed.rows);
          stagedTables[key] = {
            filename: file.name,
            headers: parsed.headers,
            rows: parsed.rows,
            validation: validation,
          };
          resolve({ ok: validation.valid, key: key, filename: file.name, rows: parsed.rows.length, validation: validation });
        };
        reader.onerror = function () {
          resolve({ ok: false, filename: file.name, reason: 'Failed to read file' });
        };
        reader.readAsText(file, 'utf-8');
      });
    });

    Promise.all(promises).then(function (results) {
      var matched = results.filter(function (r) { return r.key; });
      var unrecognized = results.filter(function (r) { return !r.key; });
      var invalid = matched.filter(function (r) { return !r.ok; });

      var msgParts = [];
      if (matched.length) msgParts.push('Parsed ' + matched.length + ' table(s): ' + matched.map(function (r) { return r.key + ' (' + r.rows.toLocaleString() + ' rows)'; }).join(', '));
      if (invalid.length) msgParts.push('Missing required columns in: ' + invalid.map(function (r) { return r.filename + ' [' + r.validation.missingCols.join(', ') + ']'; }).join('; '));
      if (unrecognized.length) msgParts.push('Skipped unrecognized file(s): ' + unrecognized.map(function (r) { return r.filename; }).join(', '));

      var lvl = (invalid.length || unrecognized.length) ? 'warn' : 'success';
      setCsvFeedback(msgParts.join(' — '), lvl);
      renderCsvManagerState();
    });
  }

  function applyStagedCsvs() {
    var keys = Object.keys(stagedTables);
    if (!keys.length) return;

    var tablesMap = {};
    var fileMetaMap = {};

    // Carry over existing dimensions if user only uploaded fact tables
    if (Data.ready() && Data.raw().dimensions) {
      var dims = Data.raw().dimensions;
      if (dims.sites && dims.sites.length) tablesMap.dim_site = dims.sites;
      if (dims.villages && dims.villages.length) tablesMap.dim_village = dims.villages;
      if (dims.irpgs && dims.irpgs.length) tablesMap.dim_irpg = dims.irpgs;
      if (dims.varieties && dims.varieties.length) tablesMap.dim_crop_variety = dims.varieties;
    }

    keys.forEach(function (k) {
      tablesMap[k] = stagedTables[k].rows;
      fileMetaMap[k] = { filename: stagedTables[k].filename, rows: stagedTables[k].rows.length };
    });

    var hasFact = ['fact_plot_inspection', 'fact_threshing', 'fact_purchase', 'fact_quality_spec'].some(function (k) {
      return tablesMap[k] && tablesMap[k].length > 0;
    });
    if (!hasFact) {
      setCsvFeedback('Please upload at least one operational fact CSV (e.g., fact_plot_inspection.csv, fact_threshing.csv, or fact_purchase.csv).', 'error');
      return;
    }

    var applyBtn = document.getElementById('btn-csv-apply');
    if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = 'Compiling CSVs…'; }

    setTimeout(function () {
      try {
        var compiled = CsvEngine.compile(tablesMap, fileMetaMap);
        CsvEngine.saveUploadedData(compiled).then(function () {
          stagedTables = {};
          loadDataset(compiled, true);
          closeCsvModal();
          if (applyBtn) applyBtn.textContent = 'Apply Uploaded CSVs';
        });
      } catch (err) {
        setCsvFeedback('Failed to compile uploaded CSVs: ' + err.message, 'error');
        if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = 'Apply Uploaded CSVs'; }
      }
    }, 30);
  }

  function renderCsvManagerState() {
    var grid = document.getElementById('csv-tables-grid');
    var qPanel = document.getElementById('csv-quality-panel');
    var stagedSum = document.getElementById('csv-staged-summary');
    var applyBtn = document.getElementById('btn-csv-apply');
    var clearBtn = document.getElementById('btn-csv-clear-staged');
    var resetDefBtn = document.getElementById('btn-csv-reset-default');

    var activeMeta = Data.ready() ? Data.getMeta() : { source: 'none', source_files: {}, data_quality: { warnings: [] } };
    var activeFiles = activeMeta.source_files || {};
    var stagedKeys = Object.keys(stagedTables);

    if (stagedSum) {
      stagedSum.textContent = stagedKeys.length
        ? (stagedKeys.length + ' table(s) staged for upload')
        : (activeMeta.source === 'csv_upload' ? 'Active: Browser-uploaded CSVs' : 'Active: Preloaded dataset');
    }

    if (grid && typeof CsvEngine !== 'undefined') {
      grid.innerHTML = '';
      CsvEngine.TABLE_SPECS.forEach(function (spec) {
        var staged = stagedTables[spec.key];
        var activeInfo = activeFiles[spec.key];
        var card = document.createElement('div');
        card.className = 'csv-table-card' +
          (staged ? (staged.validation.valid ? ' is-staged' : ' is-invalid') : '');

        var dotCls = 'missing';
        var subText = 'Not uploaded (' + spec.filename + ')';
        if (staged) {
          dotCls = staged.validation.valid ? 'uploaded' : 'error';
          subText = staged.validation.valid
            ? ('Staged: ' + staged.filename + ' (' + staged.rows.length.toLocaleString() + ' rows)')
            : ('Missing: ' + staged.validation.missingCols.join(', '));
        } else if (activeInfo && activeInfo.rows > 0) {
          dotCls = activeMeta.source === 'csv_upload' ? 'uploaded' : 'preloaded';
          subText = (activeMeta.source === 'csv_upload' ? 'Uploaded: ' : 'Preloaded: ') +
            (activeInfo.filename || spec.filename) + ' (' + activeInfo.rows.toLocaleString() + ' rows)';
        }

        card.innerHTML =
          '<div class="csv-table-info">' +
            '<div class="csv-table-name">' +
              '<span class="csv-status-dot ' + dotCls + '"></span>' +
              '<span>' + escapeHtml(spec.label) + '</span>' +
              '<span class="' + (spec.required ? 'csv-tag-req' : 'csv-tag-opt') + '">' + (spec.required ? 'Core' : 'Opt') + '</span>' +
            '</div>' +
            '<div class="csv-table-sub" title="' + escapeHtml(subText) + '">' + escapeHtml(subText) + '</div>' +
          '</div>' +
          '<button class="csv-table-pick" type="button">' + (staged ? 'Replace' : 'Upload') + '</button>';

        card.querySelector('.csv-table-pick').addEventListener('click', function () {
          var fi = document.getElementById('csv-file-input');
          if (!fi) return;
          singleTargetTableKey = spec.key;
          fi.value = '';
          fi.click();
        });

        grid.appendChild(card);
      });
    }

    // Render Data Quality Diagnostics
    if (qPanel) {
      qPanel.innerHTML = '';
      var warnings = (activeMeta.data_quality && activeMeta.data_quality.warnings) || [];
      if (!Data.ready()) {
        qPanel.innerHTML = '<div class="csv-quality-item">Upload CSV tables above to validate schemas and inspect data quality diagnostics.</div>';
      } else if (!warnings.length) {
        qPanel.innerHTML = '<div class="csv-quality-item ok"><span class="csv-quality-table">All Clear</span><span>No schema or data quality warnings detected in the active dataset.</span></div>';
      } else {
        warnings.forEach(function (w) {
          var row = document.createElement('div');
          row.className = 'csv-quality-item' + (w.severity === 'warn' ? ' warn' : '');
          row.innerHTML = '<span class="csv-quality-table">' + escapeHtml(w.table) + ':</span><span>' + escapeHtml(w.message) + '</span>';
          qPanel.appendChild(row);
        });
      }
    }

    var hasValidFactStaged = ['fact_plot_inspection', 'fact_threshing', 'fact_purchase', 'fact_quality_spec'].some(function (k) {
      return stagedTables[k] && stagedTables[k].validation.valid;
    });

    if (applyBtn) {
      applyBtn.disabled = !hasValidFactStaged;
      applyBtn.textContent = stagedKeys.length
        ? ('Apply ' + stagedKeys.length + ' Uploaded CSV' + (stagedKeys.length > 1 ? 's' : ''))
        : 'Apply Uploaded CSVs';
    }
    if (clearBtn) clearBtn.style.display = stagedKeys.length ? 'inline-flex' : 'none';
    if (resetDefBtn) {
      var canReset = activeMeta.source === 'csv_upload' && typeof window.DASHBOARD_DATA !== 'undefined';
      resetDefBtn.style.display = canReset ? 'inline-flex' : 'none';
    }
  }

})();
