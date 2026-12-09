"""Export the Q-learning log as replay data for the interactive replay page (replay/index.html).

Reads the study cohort's Q-table updates (the same log used by 03_qlearning.py) and writes
replay/replay.json. Episodes are ordered by their last decision; for each episode it stores
the Q-table as it stood after that decision, the episode's decisions and settled rewards,
the fixed (fallback) rule's action for each decision,
and the estimated value of the policy held at that point (scored with the final Q-values on
all logged situations, as in Chapter 4). Participant codes are replaced by P01-P21.

Usage:  python scripts/12_q_replay_export.py
Then:   cd replay && python -m http.server 8000   (open http://localhost:8000)
"""
import bisect
import json
from pathlib import Path

from common import q_updates

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "replay" / "replay.json"
STATES = [f"M{m}-{r}" for r in ("passed", "failed") for m in (1, 2, 3, 4)]


def legal(s):
    m, r = int(s[1]), s.split("-")[1]
    if r == "passed":
        return ["practice"] if m == 1 else ["none", "practice"]
    return ["practice", "review"]


PAIRS = [(s, a) for s in STATES for a in legal(s)]


def cell(t, s, a, k):
    return t.get(s, {}).get(a, {}).get(k, 0)


def leader(t, s):
    return sorted(legal(s), key=lambda a: (-cell(t, s, a, "q"), cell(t, s, a, "visits")))[0]


def rule_action(s, p, failed_before):
    """The fixed routing rule the system falls back on."""
    if s.endswith("passed"):
        a = "practice" if p < 0.8 else "none"
    else:
        a = "review" if failed_before else "practice"
    return a if a in legal(s) else legal(s)[0]


def main():
    log = sorted(q_updates("study"), key=lambda u: u["globalSeq"])
    seqs = [u["globalSeq"] for u in log]
    visits = [u for u in log if u["kind"] == "visit"]
    learns = [u for u in log if u["kind"] == "learn"]
    final = log[-1]["tableAfter"]
    final_leaders = {s: leader(final, s) for s in STATES}
    codes = {}
    for u in log:  # P01, P02, ... in the order participants first appear in the log
        codes.setdefault(u["participantCode"], len(codes) + 1)

    ep_key = lambda u: (u["participantCode"],) + tuple(u["decisionId"].split(":")[:2])
    eps, rew = {}, {}
    for u in visits:
        eps.setdefault(ep_key(u), []).append(u)
    for u in learns:
        rew.setdefault(ep_key(u), []).append(u)
    order = sorted(eps, key=lambda k: eps[k][-1]["globalSeq"])

    # fixed rule and learned policy on every logged situation
    failed, rows, rule_of = {}, [], {}
    for u in visits:
        s, p = u["stateKey"], u["decision"]["masteryP"]
        fb = u["decision"].get("failedBefore")
        if fb is None:
            fb = failed.get(ep_key(u), False)
        rows.append((s, rule_action(s, p, fb)))
        rule_of[u["eventId"]] = rows[-1][1]
        if s.endswith("failed"):
            failed[ep_key(u)] = True
    n = len(rows)
    value = lambda pol: sum(cell(final, s, pol(s, r), "q") for s, r in rows) / n
    rule_value = value(lambda s, r: r)
    final_value = value(lambda s, r: final_leaders[s])

    r3 = lambda x: None if x is None else round(x, 3)
    snaps, counts, episodes, curve = [], [], [], []
    for i, k in enumerate(order):
        last = eps[k][-1]["globalSeq"]
        t = final if i == len(order) - 1 else log[bisect.bisect_right(seqs, last) - 1]["tableAfter"]
        snaps.append([[round(cell(t, s, a, "q"), 4), cell(t, s, a, "n"), cell(t, s, a, "visits")] for s, a in PAIRS])
        done = log if i == len(order) - 1 else log[: bisect.bisect_right(seqs, last)]
        counts.append([
            sum(u["kind"] == "visit" for u in done),
            sum(u["kind"] == "learn" for u in done),
            sum(u["kind"] == "visit" and u["decision"].get("selection") == "explore" for u in done),
        ])
        pol = {s: leader(t, s) for s in STATES}
        curve.append([round(value(lambda s, r: pol[s]), 4), sum(pol[s] == final_leaders[s] for s in STATES)])
        first = eps[k][0]
        episodes.append({
            "p": codes[first["participantCode"]],
            "level": int(first["decisionId"].split(":")[0]),
            "comp": first["competency"].replace("_", " ").title(),
            "dec": [{
                "s": u["stateKey"], "a": u["action"], "sel": u["decision"].get("selection"),
                "legal": u["decision"]["legal"], "prob": r3(u["decision"].get("probability")),
                "mp": r3(u["decision"]["masteryP"]), "phase": u.get("phase"),
                "rule": rule_of[u["eventId"]],
            } for u in eps[k]],
            "rew": [{
                "s": u["stateKey"], "a": u["action"], "kind": L["rewardKind"], "by": L["measuredBy"],
                "r": r3(L["reward"]), "acc": r3(L["accuracy"]), "H": L["addedDecisions"],
                "qb": r3(L["qBefore"]), "qa": r3(L["qAfter"]), "tgt": r3(L["target"]),
                "mx": r3(L["maxNextQ"]), "next": L["nextStateKey"], "nb": L["nBefore"], "na": L["nAfter"],
            } for u in rew.get(k, []) for L in [u["learning"]]],
        })

    data = {
        "pairs": [list(p) for p in PAIRS], "snaps": snaps, "counts": counts, "episodes": episodes,
        "curve": curve, "rule": round(rule_value, 4), "final": round(final_value, 4), "leaders": final_leaders,
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"{len(order)} episodes, {n} decisions -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
