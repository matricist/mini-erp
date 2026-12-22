"""Export the reference results of the Python models of github.com/matricist/oecd-pillar2-dx-model as JSON.

The TypeScript port in src/lib/pillar2 is tested against them, so a change of the model that is
not carried into the port fails the tests.

Usage: python3 tests/fixtures/generate.py ../oecd-pillar2-dx-model     (a clone of that repository; needs numpy)
"""
import contextlib
import io
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) != 2:
    sys.exit(__doc__)
ROOT = os.path.abspath(sys.argv[1])


def plain(v):
    if isinstance(v, np.ndarray):
        return plain(v.tolist())
    if isinstance(v, dict):
        return {k: plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    if isinstance(v, (bool, np.bool_)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        r = round(float(v), 12)
        return int(r) if r == int(r) else r
    if isinstance(v, np.integer):
        return int(v)
    return v


def write(name, data):
    with open(os.path.join(HERE, name), "w") as fh:
        json.dump(data, fh, separators=(",", ":"))
        fh.write("\n")
    print(name, len(data) if isinstance(data, list) else "")


# ---- Taxing-Rights-Model/verify.py: its published examples and random groups
path = os.path.join(ROOT, "Taxing-Rights-Model", "verify.py")
source = open(path).read()
cut = source.index("def utpr_percentage")
scope = {"__name__": "verify", "__file__": path}
argv, sys.argv = sys.argv, [path, "80", "7"]
records = []
exec(compile(source[:cut], path, "exec"), scope)
inner = scope["model"]


def model(X0, C0, upe, ce, ee, ie, eqt, jur, iirJ, qJ, domJ, selfJ, stateless=None):
    R = inner(X0, C0, upe, ce, ee, ie, eqt, jur, iirJ, qJ, domJ, selfJ, stateless)
    records.append(plain({
        "X0": X0, "C0": C0, "upe": upe, "ee": ee, "ie": ie, "eqt": eqt, "jur": jur,
        "stateless": R.stateless, "iir": iirJ, "qiir": qJ, "dom": domJ, "self": selfJ,
        "out": {"Y": R.Y, "Payable": R.Payable, "Net": R.Net, "Charged": R.Charged, "alpha": R.alpha,
                "ratio": R.ratio, "pope": R.pope, "ipe": R.ipe, "jv": R.jv, "jvsub": R.jvsub, "mocec": R.mocec},
    }))
    return R


scope["model"] = model
with contextlib.redirect_stdout(io.StringIO()):
    try:
        exec(compile(source[cut:], path, "exec"), scope)
    except SystemExit as stop:
        assert not stop.code, "verify.py reports a failure"
write("groups.json", records)

# ---- GIR-Model/Link/check.py: the 25 Entities of Example.md, with amounts
link = os.path.join(ROOT, "GIR-Model", "Link")
path = os.path.join(link, "check.py")
sys.path.insert(0, link)
sys.argv = [path]
s = {"__name__": "check", "__file__": path}
with contextlib.redirect_stdout(io.StringIO()):
    try:
        exec(compile(open(path).read(), path, "exec"), s)
    except SystemExit:
        pass
write("example.json", plain({
    "names": s["names"], "jur": s["jur"], "created": s["created"], "jurs": s["jurs"], "impl": s["impl"],
    "X0": s["X0"], "C0": s["C0"], "R74": s["R74"], "upe": s["group_upe"], "ee": s["ee"], "pe": s["pe"], "ie": s["ie"],
    "eqt": s["eqt"], "fte": s["fte"],
    "globeIncome": s["globe_income"], "act": s["act"], "sbie": s["sbie"], "acttPrior": s["actt_prior"],
    "incomeAdj": s["income_adj"], "actAdj": s["act_adj"], "qdmtt": s["qdmtt"], "entePrior": s["ente_prior"],
    "safe": s["safe"], "enteElected": s["ente_elected"], "EG": s["EG"], "emp": s["emp"], "tan": s["tan"],
    "out": {"alpha": s["alpha"], "ttEntt": s["tt_entt"], "ttGroup": s["tt_group"], "etr": s["etr"],
            "iir": s["iir_topup"], "utpr": s["utpr_tt"], "utprAmount": s["utpr_amount"]},
}))
sys.argv = argv
