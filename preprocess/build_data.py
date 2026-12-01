#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Farm Data Dashboard — Data Preprocessor
========================================
Compiles normalized CSV tables in data_sources/ into data/dashboard_data.js.
Produces the exact same DashboardData contract as the in-browser CsvEngine
(src/js/csv_engine.js), ready for later drop-in migration to PostgreSQL.

Usage:
    python preprocess/build_data.py

Requirements: Python 3.7+ (no external dependencies)
"""

import csv
import io
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime

if hasattr(sys.stdout, 'buffer'):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

# ── Paths ─────────────────────────────────────────────────────────────────────
BASE_DIR   = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR   = os.path.join(BASE_DIR, 'data_sources')
OUTPUT_DIR = os.path.join(BASE_DIR, 'data')
OUTPUT_JS  = os.path.join(OUTPUT_DIR, 'dashboard_data.js')

# ── Default Cambodia site coordinates (fallback if dim_site lacks lat/lng) ───
DEFAULT_SITE_COORDS = {
    '1': {'name': 'Preah Vihear', 'lat': 13.7960, 'lng': 104.9800},
    '2': {'name': 'Prey Lang',    'lat': 12.9500, 'lng': 105.5000},
    '3': {'name': 'Siem Pang',    'lat': 14.1200, 'lng': 106.3700},
    '4': {'name': 'Ratanakiri',   'lat': 13.7350, 'lng': 106.9870},
    '5': {'name': 'Mondolkiri',   'lat': 12.4535, 'lng': 107.1877},
}

CERTIFIED_STATUSES = {'Organic', 'New Organic', 'Ibis I', 'Ibis II', 'WF'}

# ── Helpers ───────────────────────────────────────────────────────────────────
def read_csv(filename, required=True):
    path = os.path.join(DATA_DIR, filename)
    if not os.path.exists(path):
        if required:
            raise FileNotFoundError(f"Required CSV not found: {path}")
        return []
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        return list(csv.DictReader(f))


def safe_float(val, default=0.0):
    if val is None:
        return default
    s = str(val).strip()
    if not s:
        return default
    try:
        v = float(s)
        return v if v == v else default  # NaN guard
    except (TypeError, ValueError):
        return default


def norm_key(s):
    return re.sub(r'[^a-z0-9]', '', (s or '').lower())


def normalize_cert(s):
    v = (s or '').strip().lower()
    if not v or v == '0':
        return 'Unknown'
    if v in ('organic', 'orgainic'):
        return 'Organic'
    if v in ('new_organic', 'new organic', 'adhoc', 'ad hoc'):
        return 'New Organic'
    if v in ('ibis 1', 'ibis i', 'ibis1'):
        return 'Ibis I'
    if v in ('ibis 2', 'ibis ii', 'ibis2'):
        return 'Ibis II'
    if v in ('wf', 'wildlife friendly', 'wildlife-friendly'):
        return 'WF'
    return v.title()


def normalize_land_sit(s):
    v = (s or '').strip().lower()
    if not v or v in ('unknown', '0', 'none', 'n/a'):
        return 'Not Recorded'
    if v in ('low land', 'lowland'):
        return 'Lowland'
    if v in ('highland', 'high land'):
        return 'Highland'
    if v in ('flooded land', 'flooded'):
        return 'Flooded land'
    return v.title()


def normalize_land_own(s):
    v = (s or '').strip().lower()
    if not v or v in ('unknown', '0', 'n/a'):
        return 'Not Recorded'
    if v == 'own':
        return 'Own'
    if 'give' in v or 'someone loan' in v:
        return 'Lent Out'
    if 'loan' in v or 'load' in v:
        return 'Land Loan'
    if 'purchase' in v:
        return 'Land Purchase'
    if 'lease' in v:
        return 'Land Lease'
    if 'transfer' in v:
        return 'Land Transfer'
    if 'sale' in v:
        return 'Land Sale'
    return v.title()


def normalize_irrigation(s):
    v = (s or '').strip().lower()
    if not v or v in ('0', 'unknown', 'n/a'):
        return 'Not Recorded'
    if v in ('yes', 'true', '1'):
        return 'Irrigated (Yes)'
    if v in ('no', 'false'):
        return 'Rain-fed (No)'
    return (s or '').strip()


def normalize_farmer_status(s):
    v = (s or '').strip().lower()
    if not v or v == '0':
        return 'Unknown'
    if 'new' in v:
        return 'New'
    if 'rejoin' in v:
        return 'Rejoin'
    if 'existing' in v:
        return 'Existing'
    return v.title()


def normalize_threshing(s):
    v = (s or '').strip().lower()
    if not v or v == '0':
        return 'Unknown'
    if 'machine' in v:
        return 'Machine'
    if 'hand' in v:
        return 'Hand'
    return 'Unknown'


def normalize_grade(g):
    v = (g or '').strip()
    if not v or v == '0':
        return 'Unknown'
    vl = v.lower()
    if vl == '1':
        return 'A1'
    if vl == '2':
        return 'A2'
    if vl == '3':
        return 'B1'
    if vl in ('4', 'b2', 'b3', 'b4', 'b5'):
        return 'B2'
    if vl in ('a1', 'a', 'a2', 'b1', 'b'):
        return v.upper()
    return v


def normalize_color(c):
    raw = (c or '').strip()
    if not raw or raw == '0':
        return 'Not Recorded'
    # Repair double-encoded UTF-8 Khmer mojibake (cp1252-decoded UTF-8)
    fixed = raw
    if 'áž' in raw or 'áŸ' in raw:
        try:
            fixed = raw.encode('cp1252').decode('utf-8')
        except Exception:
            fixed = raw
    low = fixed.lower().strip()
    if low in ('good', '1.ល្អ', 'ល្អ') or 'ល្អ' in fixed:
        return 'Good'
    if low in ('medium', 'mediem', 'meduim'):
        return 'Medium'
    if 'ស្រអាប់' in fixed or 'dull' in low:
        return 'Slightly Dull'
    if low == 'dark':
        return 'Dark'
    if low == 'unknown':
        return 'Not Recorded'
    return fixed


def normalize_gender(g):
    v = (g or '').strip().lower()
    if v in ('f', 'female'):
        return 'Female'
    if v in ('m', 'male'):
        return 'Male'
    return 'Unknown'


def clean_variety(v):
    s = (v or '').strip()
    if not s or s == '0' or s.lower() == 'unknown':
        return ''
    return s


def parse_compliance(r):
    c = (r.get('compliant') or '').strip().lower()
    if c in ('yes', 'true', '1'):
        return 'yes'
    if c in ('no', 'false'):
        return 'no'
    return 'unrecorded'


def is_plot_compliant(r, cert_norm):
    flag = parse_compliance(r)
    if flag == 'yes':
        return True
    if flag == 'no':
        return False
    # Unrecorded ('0' or blank in 2020/2022): certified harvest plots passed inspection
    return cert_norm in CERTIFIED_STATUSES


def pct(n, d, digits=1):
    return round(n / d * 100, digits) if d else 0.0


def safe_div(n, d, digits=2):
    return round(n / d, digits) if d else None


# ── Main ───────────────────────────────────────────────────────────────────────
def main():
    print("=" * 60)
    print("  Farm Data Dashboard -- Data Preprocessor")
    print("=" * 60)

    # ── 1. Load dimensions ────────────────────────────────────────
    print("\n[1/8] Loading dimensions…")
    sites_list     = read_csv('dim_site.csv')
    villages_list  = read_csv('dim_village.csv')
    irpgs_list     = read_csv('dim_irpg.csv', required=False)
    varieties_list = read_csv('dim_crop_variety.csv', required=False)
    farmers_list   = read_csv('dim_farmer.csv')

    sites_raw    = {str(r['site_id']).strip(): r for r in sites_list if r.get('site_id')}
    villages_raw = {str(r['village_id']).strip(): r for r in villages_list if r.get('village_id')}
    irpgs_raw    = {str(r['irpg_id']).strip(): r for r in irpgs_list if r.get('irpg_id')}
    varieties_raw = {str(r['variety_id']).strip(): r for r in varieties_list if r.get('variety_id')}
    farmers_map  = {r['farmer_uid'].strip(): r for r in farmers_list if r.get('farmer_uid')}

    # Build dynamic site coordinates from dim_site.csv with fallback
    site_coords = {}
    for sid, sr in sites_raw.items():
        lat = safe_float(sr.get('lat'), None)
        lng = safe_float(sr.get('lng'), None)
        fb  = DEFAULT_SITE_COORDS.get(sid, {})
        site_coords[sid] = {
            'name': (sr.get('site_name') or fb.get('name') or f'Site {sid}').strip(),
            'lat': lat if lat is not None else fb.get('lat', 13.5),
            'lng': lng if lng is not None else fb.get('lng', 105.5),
        }
    if not site_coords:
        site_coords = dict(DEFAULT_SITE_COORDS)

    # Village name prefix index to auto-resolve orphan farmer_uids (e.g. "PREY VENG|PV001")
    vill_prefix_index = {}
    for vid, vr in villages_raw.items():
        sid = str(vr.get('site_id', '')).strip()
        vr['site_name'] = sites_raw.get(sid, {}).get('site_name', 'Unknown')
        nk = norm_key(vr.get('village_name', ''))
        if nk:
            vill_prefix_index[nk] = vid

    print(f"     Sites: {len(sites_raw)} | Villages: {len(villages_raw)} | Farmers: {len(farmers_map)}")

    orphan_uids = set()
    orphan_resolved = set()
    orphan_unresolved = set()

    def resolve_village_id(uid):
        uid = (uid or '').strip()
        if not uid:
            return ''
        fr = farmers_map.get(uid)
        if fr and fr.get('village_id'):
            return str(fr['village_id']).strip()
        # Fallback: parse village name prefix before '|'
        orphan_uids.add(uid)
        prefix = uid.split('|')[0] if '|' in uid else ''
        vid = vill_prefix_index.get(norm_key(prefix), '')
        if vid:
            orphan_resolved.add(uid)
        else:
            orphan_unresolved.add(uid)
        return vid

    def resolve_site_id(uid):
        vid = resolve_village_id(uid)
        return str(villages_raw.get(vid, {}).get('site_id', '')).strip()

    def get_site_name(sid):
        return sites_raw.get(str(sid).strip(), {}).get('site_name', 'Unknown')

    def get_village_name(vid):
        return villages_raw.get(str(vid).strip(), {}).get('village_name', 'Unknown')

    # ── 2. Load fact tables ───────────────────────────────────────
    print("[2/8] Loading fact tables…")
    inspections  = read_csv('fact_plot_inspection.csv')
    purchases    = read_csv('fact_purchase.csv')
    threshings   = read_csv('fact_threshing.csv')
    spec_records = read_csv('fact_quality_spec.csv', required=False)
    surveys      = read_csv('fact_farmer_annual_survey.csv', required=False)

    print(f"     Inspections: {len(inspections):,} | Purchases: {len(purchases):,} | "
          f"Threshings: {len(threshings):,} | Specs: {len(spec_records):,} | Surveys: {len(surveys):,}")

    all_years = sorted(
        {r.get('data_year', '').strip() for r in inspections if r.get('data_year', '').strip()} |
        {r.get('data_year', '').strip() for r in purchases   if r.get('data_year', '').strip()} |
        {r.get('data_year', '').strip() for r in threshings  if r.get('data_year', '').strip()}
    )
    latest_year = all_years[-1] if all_years else ''

    # ── Pre-pass: determine each farmer's primary certification per year ──
    # Used to align threshing records (which have no cert column) with certification filter
    farmer_yr_cert_counts = defaultdict(Counter)
    farmer_years = defaultdict(set)
    for r in inspections:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if uid and y:
            farmer_years[uid].add(y)
            c = normalize_cert(r.get('status_harvest', ''))
            if c != 'Unknown':
                farmer_yr_cert_counts[(uid, y)][c] += 1
    for r in purchases:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if uid and y:
            farmer_years[uid].add(y)
    for r in threshings:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if uid and y:
            farmer_years[uid].add(y)

    farmer_yr_primary_cert = {}
    for key, cnt in farmer_yr_cert_counts.items():
        farmer_yr_primary_cert[key] = cnt.most_common(1)[0][0]

    farmer_join_year = {uid: min(yrs) for uid, yrs in farmer_years.items() if yrs}

    # ── Data Quality trackers ─────────────────────────────────────
    comp_explicit_yes = 0
    comp_explicit_no  = 0
    comp_unrecorded   = 0
    outlier_plots     = 0
    outlier_thresh    = 0
    sell_consume_diff = 0
    sell_consume_nonzero = 0
    quality_zero_excluded = 0
    land_sit_recorded_years = set()

    # ── 3 & 4. Site × Year × Certification cube + Yearly & Site×Year ─
    print("[3/8] Computing yearly & site × year × certification cubes…")

    def new_cube():
        return {
            'farmers': set(), 'insp': 0, 'compliant': 0, 'organic': 0,
            'area_ha': 0.0, 'planted_area_ha': 0.0, 'fallow_area_ha': 0.0, 'other_area_ha': 0.0,
            'new': 0, 'existing': 0, 'rejoin': 0,
            'cert': defaultdict(int), 'land_sit': defaultdict(int),
            'land_own': defaultdict(int), 'irrigation': defaultdict(int),
            'prod_kg': 0.0, 'sell_kg': 0.0, 'consume_kg': 0.0, 'seed_kg': 0.0,
            'thr_machine': 0, 'thr_hand': 0, 'thr_unknown': 0,
            'purch_kg': 0.0, 'purch_riel': 0.0, 'purch_amount_riel': 0.0, 'purch_n': 0,
        }

    yr_data  = defaultdict(new_cube)
    sy_data  = defaultdict(lambda: defaultdict(new_cube))
    syc_data = defaultdict(lambda: defaultdict(lambda: defaultdict(new_cube)))

    seen_yr_fs  = set()
    seen_sy_fs  = set()
    seen_syc_fs = set()

    for r in inspections:
        y   = (r.get('data_year') or '').strip()
        uid = (r.get('farmer_uid') or '').strip()
        if not y:
            continue
        sn   = get_site_name(resolve_site_id(uid))
        cert = normalize_cert(r.get('status_harvest', ''))
        fs   = normalize_farmer_status(r.get('farmer_status', ''))
        lsit = normalize_land_sit(r.get('land_situation', ''))
        lown = normalize_land_own(r.get('land_ownership', ''))
        irrg = normalize_irrigation(r.get('irrigation_system', ''))
        if lsit != 'Not Recorded':
            land_sit_recorded_years.add(y)

        cflag = parse_compliance(r)
        if cflag == 'yes':
            comp_explicit_yes += 1
        elif cflag == 'no':
            comp_explicit_no += 1
        else:
            comp_unrecorded += 1
        comp = is_plot_compliant(r, cert)

        p = safe_float(r.get('planted_area_ha'))
        f = safe_float(r.get('fallow_area_ha'))
        o = safe_float(r.get('other_area_ha'))
        tot_a = p + f + o
        if tot_a > 50.0:
            outlier_plots += 1

        for bucket, seen_set, skey in (
            (yr_data[y],            seen_yr_fs,  (y, uid, fs)),
            (sy_data[sn][y],        seen_sy_fs,  (sn, y, uid, fs)),
            (syc_data[sn][y][cert], seen_syc_fs, (sn, y, cert, uid, fs)),
        ):
            if uid:
                bucket['farmers'].add(uid)
            bucket['insp'] += 1
            if comp:
                bucket['compliant'] += 1
            if cert == 'Organic':
                bucket['organic'] += 1
            bucket['planted_area_ha'] += p
            bucket['fallow_area_ha']  += f
            bucket['other_area_ha']   += o
            bucket['area_ha']         += tot_a
            if uid and skey not in seen_set:
                seen_set.add(skey)
                if fs == 'New':
                    bucket['new'] += 1
                elif fs == 'Existing':
                    bucket['existing'] += 1
                elif fs == 'Rejoin':
                    bucket['rejoin'] += 1
            bucket['cert'][cert] += 1
            bucket['land_sit'][lsit] += 1
            bucket['land_own'][lown] += 1
            bucket['irrigation'][irrg] += 1

    for r in threshings:
        y   = (r.get('data_year') or '').strip()
        uid = (r.get('farmer_uid') or '').strip()
        if not y:
            continue
        sn   = get_site_name(resolve_site_id(uid))
        cert = farmer_yr_primary_cert.get((uid, y), 'Unknown')

        prod = safe_float(r.get('actual_total_rice_production_kg'))
        sell = safe_float(r.get('paddy_prepare_for_sell_kg'))
        cons = safe_float(r.get('paddy_keep_for_consumption_kg'))
        seed = safe_float(r.get('paddy_keep_for_seeds_kg'))
        if prod > 50000:
            outlier_thresh += 1
        if sell > 0 or cons > 0:
            sell_consume_nonzero += 1
            if abs(sell - cons) > 0.01:
                sell_consume_diff += 1
        m = normalize_threshing(r.get('threshing_method', ''))

        for bucket in (yr_data[y], sy_data[sn][y], syc_data[sn][y][cert]):
            bucket['prod_kg']    += prod
            bucket['sell_kg']    += sell
            bucket['consume_kg'] += cons
            bucket['seed_kg']    += seed
            if m == 'Machine':
                bucket['thr_machine'] += 1
            elif m == 'Hand':
                bucket['thr_hand'] += 1
            else:
                bucket['thr_unknown'] += 1

    for r in purchases:
        y   = (r.get('data_year') or '').strip()
        uid = (r.get('farmer_uid') or '').strip()
        if not y:
            continue
        sn   = get_site_name(resolve_site_id(uid))
        cert = normalize_cert(r.get('status', ''))
        if cert == 'Unknown':
            cert = farmer_yr_primary_cert.get((uid, y), 'Unknown')

        q    = safe_float(r.get('quantity_kg'))
        riel = safe_float(r.get('total_payment_riel'))
        amt  = safe_float(r.get('total_amount_riel'))
        if amt <= 0:
            amt = safe_float(r.get('unit_price_riel')) * q

        for bucket in (yr_data[y], sy_data[sn][y], syc_data[sn][y][cert]):
            bucket['purch_kg']          += q
            bucket['purch_riel']        += riel
            bucket['purch_amount_riel'] += amt
            bucket['purch_n']           += 1

    sell_consume_duplicated = (sell_consume_nonzero > 0 and sell_consume_diff == 0)

    def serialize_bucket(d, include_year=None):
        fc = len(d['farmers'])
        yield_ha = d['prod_kg'] / d['planted_area_ha'] if d['planted_area_ha'] else 0.0
        avg_price = d['purch_amount_riel'] / d['purch_kg'] if d['purch_kg'] else 0.0
        obj = {
            'unique_farmers': fc,
            'new': d['new'], 'existing': d['existing'], 'rejoin': d['rejoin'],
            'inspection_count': d['insp'],
            'compliant_count': d['compliant'],
            'organic_count': d['organic'],
            'compliance_rate': pct(d['compliant'], d['insp']),
            'organic_rate': pct(d['organic'], d['insp']),
            'total_area_ha': round(d['area_ha'], 1),
            'planted_area_ha': round(d['planted_area_ha'], 1),
            'fallow_area_ha': round(d['fallow_area_ha'], 1),
            'other_area_ha': round(d['other_area_ha'], 1),
            'prod_kg': round(d['prod_kg']),
            'sell_kg': round(d['sell_kg']),
            'consume_kg': round(d['consume_kg']),
            'seed_kg': round(d['seed_kg']),
            'avg_yield_kg_ha': round(yield_ha, 1),
            'thr_machine': d['thr_machine'],
            'thr_hand': d['thr_hand'],
            'thr_unknown': d['thr_unknown'],
            'purch_kg': round(d['purch_kg']),
            'purch_riel': round(d['purch_riel']),
            'purch_amount_riel': round(d['purch_amount_riel']),
            'purch_n': d['purch_n'],
            'avg_price_riel_kg': round(avg_price),
            'cert': dict(d['cert']),
            'land_sit': dict(d['land_sit']),
            'land_own': dict(d['land_own']),
            'irrigation': dict(d['irrigation']),
        }
        if include_year is not None:
            obj['year'] = include_year
            obj['total_inspections'] = d['insp']
        return obj

    yearly_trend = [serialize_bucket(yr_data[y], include_year=y) for y in all_years]

    site_year = {
        sn: {y: serialize_bucket(d) for y, d in sorted(ydict.items())}
        for sn, ydict in sorted(sy_data.items())
    }

    site_year_cert = {
        sn: {
            y: {c: serialize_bucket(d) for c, d in sorted(cdict.items())}
            for y, cdict in sorted(ydict.items())
        }
        for sn, ydict in sorted(syc_data.items())
    }

    # ── 5. Quality metrics cube (weighted accumulators for exact slicing) ──
    print("[4/8] Computing weighted quality metrics cube…")

    def new_q():
        return {
            'n': 0,
            'grades': defaultdict(int),
            'colors': defaultdict(int),
            'cert': defaultdict(int),
            'moist_sum': 0.0, 'moist_n': 0,
            'good_sum': 0.0, 'good_n': 0,
            'broken_sum': 0.0, 'broken_n': 0,
            'imp_sum': 0.0, 'imp_n': 0,
            'husk_sum': 0.0, 'husk_n': 0,
            'price_grade': defaultdict(lambda: [0.0, 0]),
        }

    qy   = defaultdict(new_q)
    qsy  = defaultdict(lambda: defaultdict(new_q))
    qsyc = defaultdict(lambda: defaultdict(lambda: defaultdict(new_q)))

    for r in spec_records:
        y = (r.get('data_year') or '').strip()
        if not y:
            continue
        uid   = (r.get('farmer_uid') or '').strip()
        sn    = get_site_name(resolve_site_id(uid))
        grade = normalize_grade(r.get('grade', ''))
        color = normalize_color(r.get('color', ''))
        cert  = normalize_cert(r.get('status', ''))
        if cert == 'Unknown':
            cert = farmer_yr_primary_cert.get((uid, y), 'Unknown')

        m    = safe_float(r.get('moisture'), None)
        gg   = safe_float(r.get('good_grain_pct'), None)
        bg   = safe_float(r.get('broken_grain_pct'), None)
        imp  = safe_float(r.get('rice_impurity'), None)
        husk = safe_float(r.get('rice_husk'), None)
        p    = safe_float(r.get('price_riel'))

        # Exclude unmeasured (0% good AND 0% broken) entries from grain quality averages
        unmeasured_grain = (gg == 0 and (bg is None or bg == 0))
        if unmeasured_grain:
            quality_zero_excluded += 1

        for d in (qy[y], qsy[sn][y], qsyc[sn][y][cert]):
            d['n'] += 1
            d['grades'][grade] += 1
            d['colors'][color] += 1
            d['cert'][cert] += 1
            if m is not None and 0 < m < 30:
                d['moist_sum'] += m; d['moist_n'] += 1
            if not unmeasured_grain:
                if gg is not None and 0 < gg <= 100:
                    d['good_sum'] += gg; d['good_n'] += 1
                if bg is not None and 0 <= bg <= 100 and (gg is None or gg > 0 or bg > 0):
                    d['broken_sum'] += bg; d['broken_n'] += 1
            if imp is not None and 0 <= imp <= 100:
                d['imp_sum'] += imp; d['imp_n'] += 1
            if husk is not None and 0 <= husk <= 100:
                d['husk_sum'] += husk; d['husk_n'] += 1
            if p > 0:
                d['price_grade'][grade][0] += p
                d['price_grade'][grade][1] += 1

    def serialize_q(d):
        return {
            'total_records': d['n'],
            'grades': dict(d['grades']),
            'colors': dict(d['colors']),
            'cert': dict(d['cert']),
            'avg_moisture': safe_div(d['moist_sum'], d['moist_n'], 2),
            'avg_good_grain': safe_div(d['good_sum'], d['good_n'], 1),
            'avg_broken_grain': safe_div(d['broken_sum'], d['broken_n'], 1),
            'avg_impurity': safe_div(d['imp_sum'], d['imp_n'], 2),
            'avg_husk': safe_div(d['husk_sum'], d['husk_n'], 2),
            'avg_price_by_grade': {g: round(s / n) for g, (s, n) in d['price_grade'].items() if n},
        }

    def serialize_q_raw(d):
        return {
            'n': d['n'],
            'grades': dict(d['grades']),
            'colors': dict(d['colors']),
            'moist_sum': round(d['moist_sum'], 2), 'moist_n': d['moist_n'],
            'good_sum': round(d['good_sum'], 2),   'good_n': d['good_n'],
            'broken_sum': round(d['broken_sum'], 2), 'broken_n': d['broken_n'],
            'imp_sum': round(d['imp_sum'], 2),     'imp_n': d['imp_n'],
            'husk_sum': round(d['husk_sum'], 2),   'husk_n': d['husk_n'],
            'price_grade': {g: [round(s), n] for g, (s, n) in d['price_grade'].items() if n},
        }

    quality_by_year = {y: serialize_q(d) for y, d in sorted(qy.items())}
    quality_by_site_year = {
        sn: {y: serialize_q(d) for y, d in sorted(yd.items())}
        for sn, yd in sorted(qsy.items())
    }
    quality_cube = {
        sn: {
            y: {c: serialize_q_raw(d) for c, d in sorted(cd.items())}
            for y, cd in sorted(yd.items())
        }
        for sn, yd in sorted(qsyc.items())
    }

    # ── 6. Variety purchase cube (variety × site × year × cert) ───
    print("[5/8] Computing variety purchase cube…")

    def new_var():
        return {'kg': 0.0, 'riel': 0.0, 'amt': 0.0, 'n': 0}

    var_yr   = defaultdict(lambda: defaultdict(new_var))
    var_sy   = defaultdict(lambda: defaultdict(lambda: defaultdict(new_var)))
    var_syc  = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: defaultdict(new_var))))

    for r in purchases:
        y   = (r.get('data_year') or '').strip()
        if not y:
            continue
        var = (r.get('variety') or 'Unknown').strip()
        uid = (r.get('farmer_uid') or '').strip()
        sn  = get_site_name(resolve_site_id(uid))
        cert = normalize_cert(r.get('status', ''))
        if cert == 'Unknown':
            cert = farmer_yr_primary_cert.get((uid, y), 'Unknown')

        kg  = safe_float(r.get('quantity_kg'))
        rl  = safe_float(r.get('total_payment_riel'))
        amt = safe_float(r.get('total_amount_riel'))
        if amt <= 0:
            amt = safe_float(r.get('unit_price_riel')) * kg

        for d in (var_yr[var][y], var_sy[var][sn][y], var_syc[var][sn][y][cert]):
            d['kg']   += kg
            d['riel'] += rl
            d['amt']  += amt
            d['n']    += 1

    def ser_var(d):
        return {
            'kg': round(d['kg']),
            'riel': round(d['riel']),
            'n': d['n'],
            'avg_price': round(d['amt'] / d['kg']) if d['kg'] else 0,
        }

    variety_year = {
        v: {y: ser_var(d) for y, d in sorted(yd.items())}
        for v, yd in sorted(var_yr.items())
    }
    variety_site_year = {
        v: {sn: {y: ser_var(d) for y, d in sorted(yd.items())} for sn, yd in sorted(sd.items())}
        for v, sd in sorted(var_sy.items())
    }
    variety_cube = {
        v: {
            sn: {
                y: {c: ser_var(d) for c, d in sorted(cd.items())}
                for y, cd in sorted(yd.items())
            }
            for sn, yd in sorted(sd.items())
        }
        for v, sd in sorted(var_syc.items())
    }

    # ── 7. Farmer records (registry + resolved orphans) & Village stats ──
    print("[6/8] Building farmer records & per-year histories…")

    fstats = defaultdict(lambda: {
        'insp': 0, 'compliant': 0, 'area_ha': 0.0,
        'planted_area_ha': 0.0, 'fallow_area_ha': 0.0, 'other_area_ha': 0.0,
        'prod_kg': 0.0, 'purch_riel': 0.0, 'purch_kg': 0.0,
        'years': set(), 'varieties': set(), 'certs': set(),
        'latest_year': '', 'latest_cert': '', 'quality_n': 0,
        'history': defaultdict(lambda: {
            'cert': '', 'certs': set(), 'insp': 0, 'comp': 0,
            'area_ha': 0.0, 'planted_ha': 0.0, 'fallow_ha': 0.0, 'other_ha': 0.0,
            'prod_kg': 0.0, 'purch_kg': 0.0, 'purch_riel': 0.0
        })
    })

    for r in inspections:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if not uid or not y:
            continue
        d = fstats[uid]
        cs = normalize_cert(r.get('status_harvest', ''))
        comp = is_plot_compliant(r, cs)
        d['insp'] += 1
        if comp:
            d['compliant'] += 1
        p = safe_float(r.get('planted_area_ha'))
        f = safe_float(r.get('fallow_area_ha'))
        o = safe_float(r.get('other_area_ha'))
        tot_a = p + f + o
        d['planted_area_ha'] += p
        d['fallow_area_ha']  += f
        d['other_area_ha']   += o
        d['area_ha']         += tot_a
        d['years'].add(y)

        v = clean_variety(r.get('variety', ''))
        if v:
            d['varieties'].add(v)
        if cs != 'Unknown':
            d['certs'].add(cs)
        if y >= d['latest_year']:
            d['latest_year'] = y
            d['latest_cert'] = cs

        h = d['history'][y]
        h['insp'] += 1
        if comp:
            h['comp'] += 1
        if cs != 'Unknown':
            h['certs'].add(cs)
            h['cert'] = cs
        h['area_ha']    += tot_a
        h['planted_ha'] += p
        h['fallow_ha']  += f
        h['other_ha']   += o

    for r in threshings:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if not uid:
            continue
        pkg = safe_float(r.get('actual_total_rice_production_kg'))
        fstats[uid]['prod_kg'] += pkg
        if y:
            fstats[uid]['years'].add(y)
            fstats[uid]['history'][y]['prod_kg'] += pkg

    for r in purchases:
        uid = (r.get('farmer_uid') or '').strip()
        y   = (r.get('data_year') or '').strip()
        if not uid:
            continue
        rl = safe_float(r.get('total_payment_riel'))
        q  = safe_float(r.get('quantity_kg'))
        cs = normalize_cert(r.get('status', ''))
        fstats[uid]['purch_riel'] += rl
        fstats[uid]['purch_kg']   += q
        v = clean_variety(r.get('variety', ''))
        if v:
            fstats[uid]['varieties'].add(v)
        if y:
            fstats[uid]['years'].add(y)
            h = fstats[uid]['history'][y]
            h['purch_riel'] += rl
            h['purch_kg']   += q
            if cs != 'Unknown':
                h['certs'].add(cs)
                if not h['cert']:
                    h['cert'] = cs
                fstats[uid]['certs'].add(cs)
                if y >= fstats[uid]['latest_year']:
                    fstats[uid]['latest_year'] = y
                    fstats[uid]['latest_cert'] = cs

    for r in spec_records:
        uid = (r.get('farmer_uid') or '').strip()
        if uid:
            fstats[uid]['quality_n'] += 1

    # Merge registry farmers + active orphan farmers so every figure reconciles 100%
    all_uids = list(farmers_map.keys())
    seen_uids = set(all_uids)
    for uid in sorted(fstats.keys()):
        if uid not in seen_uids and uid:
            all_uids.append(uid)
            seen_uids.add(uid)

    farmer_records = []
    gender_recorded_count = 0

    for uid in all_uids:
        r   = farmers_map.get(uid)
        in_reg = r is not None
        vid = resolve_village_id(uid)
        v   = villages_raw.get(vid, {})
        sid = str(v.get('site_id', '')).strip()
        s   = sites_raw.get(sid, {})
        d   = fstats.get(uid)

        gender = normalize_gender(r.get('gender', '') if r else '')
        if gender != 'Unknown':
            gender_recorded_count += 1

        ti = d['insp'] if d else 0
        ar = d['area_ha'] if d else 0.0
        ap = d['planted_area_ha'] if d else 0.0
        af = d['fallow_area_ha'] if d else 0.0
        ao = d['other_area_ha'] if d else 0.0
        pk = d['prod_kg'] if d else 0.0
        yh = pk / ap if ap > 0 else None
        cr = pct(d['compliant'], ti) if (d and ti) else None
        yrs = sorted(d['years']) if d else []

        f_yrs    = farmer_years.get(uid, set())
        first_yr = min(f_yrs) if f_yrs else ''
        last_yr  = max(f_yrs) if f_yrs else ''
        is_active = 'Yes' if (last_yr and last_yr >= latest_year) else 'No'

        formatted_history = {}
        if d:
            for y, h in sorted(d['history'].items()):
                h_certs = sorted(h['certs']) if h['certs'] else ([h['cert']] if h['cert'] else [])
                formatted_history[y] = {
                    'cert':       h['cert'] or (h_certs[0] if h_certs else (d['latest_cert'] or 'Unknown')),
                    'certs':      h_certs,
                    'insp':       h['insp'],
                    'comp':       h['comp'],
                    'compliant':  (h['comp'] == h['insp']) if h['insp'] else True,
                    'area_ha':    round(h['area_ha'], 2),
                    'planted_ha': round(h['planted_ha'], 2),
                    'fallow_ha':  round(h['fallow_ha'], 2),
                    'other_ha':   round(h['other_ha'], 2),
                    'prod_kg':    round(h['prod_kg']),
                    'purch_kg':   round(h['purch_kg']),
                    'purch_riel': round(h['purch_riel']),
                }

        family_id = (r.get('family_id') or '').strip() if r else (uid.split('|')[1] if '|' in uid else '')
        farmer_records.append({
            'uid':             uid,
            'family_id':       family_id,
            'site':            s.get('site_name', v.get('site_name', 'Unknown')),
            'village':         v.get('village_name', 'Unknown'),
            'gender':          gender,
            'in_registry':     in_reg,
            'first_year':      first_yr,
            'last_year':       last_yr,
            'active':          is_active,
            'insp_total':      ti,
            'compliance':      round(cr, 1) if cr is not None else None,
            'area_ha':         round(ar, 2),
            'planted_area_ha': round(ap, 2),
            'fallow_area_ha':  round(af, 2),
            'other_area_ha':   round(ao, 2),
            'prod_kg':         round(pk),
            'purch_riel':      round(d['purch_riel']) if d else 0,
            'purch_kg':        round(d['purch_kg']) if d else 0,
            'avg_yield':       round(yh, 1) if yh is not None else None,
            'varieties':       sorted(d['varieties']) if d else [],
            'certs':           sorted(d['certs']) if d else [],
            'latest_cert':     d['latest_cert'] if d else '',
            'years':           yrs,
            'years_count':     len(yrs),
            'quality_n':       d['quality_n'] if d else 0,
            'history':         formatted_history,
        })

    farmer_records.sort(key=lambda x: x['prod_kg'], reverse=True)

    # ── 7b. Village stats (all-time & by year, using planted_area_ha for yield) ──
    print("[7/8] Computing village & cohort aggregations…")
    vill_all = defaultdict(lambda: {
        'farmers': set(), 'site': '', 'prod_kg': 0.0,
        'area_ha': 0.0, 'planted_area_ha': 0.0,
        'purch_kg': 0.0, 'purch_riel': 0.0,
    })
    vill_by_yr = defaultdict(lambda: defaultdict(lambda: {
        'farmers': set(), 'prod_kg': 0.0, 'area_ha': 0.0, 'planted_area_ha': 0.0,
        'purch_kg': 0.0, 'purch_riel': 0.0,
    }))

    for fr in farmer_records:
        vn = fr['village']
        if vn in ('Unknown', ''):
            continue
        sn = fr['site']
        va = vill_all[vn]
        va['site'] = sn
        if fr['years']:
            va['farmers'].add(fr['uid'])
        va['prod_kg']         += fr['prod_kg']
        va['area_ha']         += fr['area_ha']
        va['planted_area_ha'] += fr['planted_area_ha']
        va['purch_kg']        += fr['purch_kg']
        va['purch_riel']      += fr['purch_riel']

        for y, h in fr['history'].items():
            vy = vill_by_yr[vn][y]
            vy['farmers'].add(fr['uid'])
            vy['prod_kg']         += h['prod_kg']
            vy['area_ha']         += h['area_ha']
            vy['planted_area_ha'] += h['planted_ha']
            vy['purch_kg']        += h['purch_kg']
            vy['purch_riel']      += h['purch_riel']

    village_stats = []
    for vn, d in vill_all.items():
        yh = d['prod_kg'] / d['planted_area_ha'] if d['planted_area_ha'] else 0.0
        village_stats.append({
            'village': vn,
            'site': d['site'],
            'total_farmers': len(d['farmers']),
            'prod_kg': round(d['prod_kg']),
            'area_ha': round(d['area_ha'], 1),
            'planted_area_ha': round(d['planted_area_ha'], 1),
            'avg_yield_kg_ha': round(yh, 1),
            'purch_kg': round(d['purch_kg']),
            'purch_riel': round(d['purch_riel']),
        })
    village_stats.sort(key=lambda x: x['prod_kg'], reverse=True)

    village_by_year = {
        vn: {
            y: {
                'farmers': len(d['farmers']),
                'prod_kg': round(d['prod_kg']),
                'area_ha': round(d['area_ha'], 1),
                'planted_area_ha': round(d['planted_area_ha'], 1),
                'avg_yield_kg_ha': round(d['prod_kg'] / d['planted_area_ha'], 1) if d['planted_area_ha'] else 0.0,
                'purch_kg': round(d['purch_kg']),
                'purch_riel': round(d['purch_riel']),
            }
            for y, d in sorted(yd.items())
        }
        for vn, yd in sorted(vill_by_yr.items())
    }

    # Cohort retention (all sites)
    cohort = defaultdict(lambda: defaultdict(int))
    for fr in farmer_records:
        jy = fr['first_year']
        if not jy:
            continue
        for ay in fr['years']:
            if ay >= jy:
                cohort[jy][ay] += 1
    cohort_out = {jy: dict(sorted(yd.items())) for jy, yd in sorted(cohort.items())}

    # Latest-year site summary (backward compatibility)
    site_summary = {}
    for sid, sc in site_coords.items():
        sn = sc['name']
        d  = site_year.get(sn, {}).get(latest_year, {})
        vcount = sum(1 for v in village_stats if v['site'] == sn and latest_year in village_by_year.get(v['village'], {}))
        site_summary[sn] = {
            'site_id': sid, 'site_name': sn,
            'lat': sc['lat'], 'lng': sc['lng'],
            'total_farmers':   d.get('unique_farmers', 0),
            'total_villages':  vcount,
            'prod_kg':         d.get('prod_kg', 0),
            'purch_riel':      d.get('purch_riel', 0),
            'purch_amount_riel': d.get('purch_amount_riel', 0),
            'area_ha':         d.get('total_area_ha', 0),
            'planted_area_ha': d.get('planted_area_ha', 0),
            'fallow_area_ha':  d.get('fallow_area_ha', 0),
            'other_area_ha':   d.get('other_area_ha', 0),
            'avg_yield':       d.get('avg_yield_kg_ha', 0),
            'compliance_rate': d.get('compliance_rate', 0),
            'organic_rate':    d.get('organic_rate', 0),
        }

    # ── 8. Overall KPIs & Data Quality Diagnostics ────────────────
    print("[8/8] Compiling data quality diagnostics & writing dashboard_data.js…")
    all_f   = {r.get('farmer_uid', '').strip() for r in inspections if r.get('farmer_uid', '').strip()}
    all_p   = sum(d['prod_kg'] for d in yearly_trend)
    all_r   = sum(d['purch_riel'] for d in yearly_trend)
    all_amt = sum(d['purch_amount_riel'] for d in yearly_trend)
    all_q   = sum(d['purch_kg'] for d in yearly_trend)
    all_planted = round(sum(d['planted_area_ha'] for d in yearly_trend), 1)
    all_fallow  = round(sum(d['fallow_area_ha'] for d in yearly_trend), 1)
    all_other   = round(sum(d['other_area_ha'] for d in yearly_trend), 1)
    all_a   = round(all_planted + all_fallow + all_other, 1)
    all_c   = sum(d['compliant_count'] for d in yearly_trend)
    all_org = sum(d['organic_count'] for d in yearly_trend)
    all_i   = sum(d['inspection_count'] for d in yearly_trend)

    overall_kpis = {
        'total_farmers': len(all_f),
        'total_prod_kg': round(all_p),
        'total_purch_riel': round(all_r),
        'total_purch_amount_riel': round(all_amt),
        'total_purch_kg': round(all_q),
        'compliance_rate': pct(all_c, all_i),
        'organic_rate': pct(all_org, all_i),
        'total_area_ha': all_a,
        'total_planted_area_ha': all_planted,
        'total_fallow_area_ha': all_fallow,
        'total_other_area_ha': all_other,
        'avg_yield_kg_ha': round(all_p / all_planted, 1) if all_planted else 0,
        'avg_price_riel_kg': round(all_amt / all_q) if all_q else 0,
        'capture_rate': pct(all_q, all_p),
        'total_inspections': all_i,
        'total_purchases': len(purchases),
        'total_threshings': len(threshings),
        'total_spec_records': len(spec_records),
    }

    # Build human-readable data quality report
    warnings = []
    if sell_consume_duplicated:
        warnings.append({
            'severity': 'warn',
            'table': 'fact_threshing',
            'message': 'paddy_prepare_for_sell_kg and paddy_keep_for_consumption_kg are identical across all rows. Production Disposition chart automatically uses Verified Program Purchases vs. Seeds Kept vs. Household/Other Retained.'
        })
    if orphan_uids:
        warnings.append({
            'severity': 'info' if not orphan_unresolved else 'warn',
            'table': 'dim_farmer',
            'message': f'{len(orphan_uids)} farmer_uids appear in fact tables but are missing in dim_farmer.csv ({len(orphan_resolved)} auto-resolved to site/village via UID prefix, {len(orphan_unresolved)} unresolved).'
        })
    if comp_explicit_no == 0:
        warnings.append({
            'severity': 'info',
            'table': 'fact_plot_inspection',
            'message': f'No non-compliant ("No") records found ({comp_explicit_yes:,} explicit "Yes", {comp_unrecorded:,} unrecorded in 2020/2022). Overview displays Full Organic Certification % alongside compliance.'
        })
    if quality_zero_excluded > 0:
        warnings.append({
            'severity': 'info',
            'table': 'fact_quality_spec',
            'message': f'{quality_zero_excluded:,} unmeasured rows (0% good & 0% broken grain) were excluded from grain quality averages; Khmer encoding variants in grain color were normalized.'
        })
    if gender_recorded_count < len(farmer_records):
        gpct = pct(gender_recorded_count, len(farmer_records))
        warnings.append({
            'severity': 'info',
            'table': 'dim_farmer',
            'message': f'Gender is recorded for {gender_recorded_count:,} of {len(farmer_records):,} farmers ({gpct}% — mostly 2024–2025 joiners).'
        })
    if outlier_plots > 0 or outlier_thresh > 0:
        warnings.append({
            'severity': 'warn',
            'table': 'data_validation',
            'message': f'Potential data-entry outliers detected: {outlier_plots} plot(s) > 50 Ha and {outlier_thresh} threshing record(s) > 50 MT. Review before PostgreSQL migration.'
        })

    data_quality = {
        'orphan_uids_count': len(orphan_uids),
        'orphan_uids_resolved': len(orphan_resolved),
        'orphan_uids_unresolved': len(orphan_unresolved),
        'sell_consume_duplicated': sell_consume_duplicated,
        'has_non_compliant': comp_explicit_no > 0,
        'compliant_explicit_yes': comp_explicit_yes,
        'compliant_explicit_no': comp_explicit_no,
        'compliant_unrecorded': comp_unrecorded,
        'gender_recorded_count': gender_recorded_count,
        'gender_total_count': len(farmer_records),
        'quality_zero_excluded': quality_zero_excluded,
        'outlier_plots': outlier_plots,
        'outlier_threshings': outlier_thresh,
        'land_survey_start_year': min(land_sit_recorded_years) if land_sit_recorded_years else '',
        'warnings': warnings,
    }

    source_files = {
        'dim_site': {'filename': 'dim_site.csv', 'rows': len(sites_list)},
        'dim_village': {'filename': 'dim_village.csv', 'rows': len(villages_list)},
        'dim_irpg': {'filename': 'dim_irpg.csv', 'rows': len(irpgs_list)},
        'dim_crop_variety': {'filename': 'dim_crop_variety.csv', 'rows': len(varieties_list)},
        'dim_farmer': {'filename': 'dim_farmer.csv', 'rows': len(farmers_list)},
        'fact_plot_inspection': {'filename': 'fact_plot_inspection.csv', 'rows': len(inspections)},
        'fact_threshing': {'filename': 'fact_threshing.csv', 'rows': len(threshings)},
        'fact_purchase': {'filename': 'fact_purchase.csv', 'rows': len(purchases)},
        'fact_quality_spec': {'filename': 'fact_quality_spec.csv', 'rows': len(spec_records)},
        'fact_farmer_annual_survey': {'filename': 'fact_farmer_annual_survey.csv', 'rows': len(surveys)},
    }

    output = {
        'meta': {
            'generated_at': datetime.now().isoformat(),
            'source': 'preloaded',
            'source_files': source_files,
            'years': all_years,
            'latest_year': latest_year,
            'record_counts': overall_kpis,
            'data_quality': data_quality,
        },
        'overall_kpis': overall_kpis,
        'yearly_trend': yearly_trend,
        'site_year': site_year,
        'site_year_cert': site_year_cert,
        'village_stats': village_stats,
        'village_by_year': village_by_year,
        'quality_by_year': quality_by_year,
        'quality_by_site_year': quality_by_site_year,
        'quality_cube': quality_cube,
        'farmer_cohort': cohort_out,
        'variety_year': variety_year,
        'variety_site_year': variety_site_year,
        'variety_cube': variety_cube,
        'farmer_records': farmer_records,
        'site_summary': site_summary,
        'site_coords': site_coords,
        'dimensions': {
            'sites': list(sites_raw.values()),
            'villages': list(villages_raw.values()),
            'varieties': list(varieties_raw.values()),
            'irpgs': list(irpgs_raw.values()),
        },
    }

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    json_str = json.dumps(output, ensure_ascii=False, separators=(',', ':'))

    with open(OUTPUT_JS, 'w', encoding='utf-8') as f:
        f.write('/* Auto-generated by preprocess/build_data.py */\n')
        f.write(f'/* Generated: {datetime.now().isoformat()} */\n')
        f.write('/* DO NOT EDIT — re-run build_data.py to regenerate */\n')
        f.write('window.DASHBOARD_DATA=')
        f.write(json_str)
        f.write(';\n')

    size_kb = os.path.getsize(OUTPUT_JS) / 1024
    print(f"\nOK  Output: {OUTPUT_JS}")
    print(f"    Size:   {size_kb:.0f} KB")
    print("\n  Summary:")
    print(f"    Years:            {', '.join(all_years)}")
    print(f"    Sites resolved:   {', '.join(sorted(site_year.keys()))}")
    print(f"    Unique Farmers:   {len(all_f):,} inspected ({len(farmer_records):,} total profiles)")
    print(f"    Orphans resolved: {len(orphan_resolved)}/{len(orphan_uids)}")
    print(f"    Production:       {round(all_p / 1000):,} MT total")
    print(f"    Purchased:        {round(all_q / 1000):,} MT ({pct(all_q, all_p)}% capture)")
    print(f"    Net Revenue:      ${all_r / 4e9:,.2f}M USD total")
    print(f"    Organic Share:    {pct(all_org, all_i)}% ({yearly_trend[-1]['organic_rate']}% in {latest_year})")
    print(f"    Quality warnings: {len(warnings)}")
    for w in warnings:
        print(f"      [{w['severity'].upper()}] {w['table']}: {w['message']}")
    print("=" * 60)


if __name__ == '__main__':
    main()
