"""Build one table of incidents (planning point, find point, category) from three published sources.

arizona   MapScore case file (https://github.com/ctwardy/mapscore), used for training
yosemite  YOSAR missing persons 2000-2010 (CC BY-NC-SA 4.0), evaluation only, never redistributed
northeast Hashimoto et al. 2022 supplement (CC BY 4.0), incidents not already in the Arizona file, evaluation only
Only coordinates, category and a coordinate uncertainty are kept. Names, ages and narratives are not read.
"""
import csv, hashlib, io, json, math, os, urllib.parse, urllib.request
ROOT = os.path.dirname(os.path.abspath(__file__))
B = "https://services5.arcgis.com/ZY2TU3F6m1lSbSrn/arcgis/rest/services/YOSAR_MissingPersonData_v1/FeatureServer"


def layer(i):
    q = urllib.parse.urlencode(dict(where="1=1", outFields="CaseNumber,SubjectCat,Georef_Unc", outSR=4326, f="json", resultRecordCount=1000))
    return json.load(urllib.request.urlopen(f"{B}/{i}/query?{q}", timeout=60))["features"]


def km(a, b, c, d):
    return math.hypot((d - b) * 111.32 * math.cos(math.radians(a)), (c - a) * 110.574)


os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
arizona = urllib.request.urlopen("https://raw.githubusercontent.com/ctwardy/mapscore/4775cfbbeca5d430531d5e51d6adecf6d08d879c/case_in/input_unsorted.csv", timeout=60).read()
assert hashlib.sha1(arizona).hexdigest() == "ee9f94ff5b1dcde68386898bead755513768eb0c", "the Arizona case file has changed"
rows, drop = [], []
for r in csv.DictReader(io.StringIO(arizona.decode())):
    v = [float(r[k]) for k in ("IPP Lat", "IPP Lon", "Find Lat", "Find Lot")]
    rows.append(("arizona", r["SubjectCategory"].strip() or "unknown", *v, ""))
ipp = {}
for f in layer(1):
    ipp.setdefault(f["attributes"]["CaseNumber"], []).append(f)
for f in layer(0):
    c = f["attributes"]["CaseNumber"]
    if f.get("geometry") and ipp.get(c) and ipp[c][0].get("geometry"):
        a, b = ipp[c][0]["geometry"], f["geometry"]
        rows.append(("yosemite", (f["attributes"]["SubjectCat"] or "unknown").strip(), a["y"], a["x"], b["y"], b["x"], f["attributes"]["Georef_Unc"] or ""))
for r in csv.DictReader(open(os.path.join(ROOT, "incidents.csv"))):
    v = [float(r[k]) for k in ("IPP_lat", "IPP_lon", "find_lat", "find_lon")]
    if not any(km(v[0], v[1], q[2], q[3]) < 0.05 and km(v[2], v[3], q[4], q[5]) < 0.05 for q in rows if q[0] == "arizona"):
        rows.append(("northeast", "Hiker", *v, ""))
seen, out = set(), []
for q in rows:
    key = (q[0],) + tuple(round(x, 4) for x in q[2:6])
    dx = abs(q[5] - q[3]) * 111.32 * math.cos(math.radians(q[2])); dy = abs(q[4] - q[2]) * 110.574
    why = "duplicate" if key in seen else "found outside the 25.6 km map" if max(dx, dy) > 12.5 else ""
    seen.add(key)
    (drop if why else out).append(q + ((why,) if why else ()))
with open(os.path.join(ROOT, "data/all.csv"), "w") as f:
    w = csv.writer(f); w.writerow("id set category ipp_lat ipp_lon find_lat find_lon uncertainty".split())
    for i, q in enumerate(out): w.writerow([i, *q])
from collections import Counter
print(len(rows), "read", Counter(q[0] for q in out), "dropped", Counter((q[0], q[-1]) for q in drop))
print(Counter((q[0], q[1]) for q in out).most_common(40))
