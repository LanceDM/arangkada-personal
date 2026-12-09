"""With vs without the algorithm: the learned Q-learning routing against the fallback rule,
replayed on the same logged situations.

For every logged routing decision (state, mastery, earlier fail in the level) this asks two
policies what they would choose:
  - without the algorithm: the fallback rule the system uses when Q-learning is off
    (after a pass: practice if mastery P < 0.80, otherwise none;
     after a fail: practice on the first fail, review on a repeat fail);
  - with the algorithm: the final learned policy (highest Q-value per state).
It also keeps what the system actually did (logged action, including exploration).

Each choice is scored with the final Q-value of that state-action pair. With alpha = 1/n the
Q-value is the running average of the targets that pair actually received from the
participants, so it is the measured average outcome of taking that action in that state.
Only the first choice in each situation can be scored: when the two policies differ, the log
does not show where the learner would have gone next.

Writes results/4_1_wvw_*.csv and results/4_1_wvw_summary.txt.
"""
import random
import statistics as st
from collections import defaultdict
from pathlib import Path

import pandas as pd
from scipy import stats

from common import q_updates

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "results"
STATES = [f"M{m}-{r}" for r in ("passed", "failed") for m in (1, 2, 3, 4)]
COST = {"none": 0, "practice": 3, "review": 3}  # scenarios added by the action


def legal(s):
    m, r = int(s[1]), s.split("-")[1]
    if r == "passed":
        return ["practice"] if m == 1 else ["none", "practice"]
    return ["practice", "review"]


def rule_action(s, p, failed_before):
    if s.endswith("passed"):
        a = "practice" if p < 0.8 else "none"
    else:
        a = "review" if failed_before else "practice"
    return a if a in legal(s) else legal(s)[0]


def main():
    log = sorted(q_updates("study"), key=lambda u: u["globalSeq"])
    final = log[-1]["tableAfter"]
    Q = lambda s, a: final.get(s, {}).get(a, {}).get("q", 0.0)
    learned = {s: sorted(legal(s), key=lambda a: (-Q(s, a), final.get(s, {}).get(a, {}).get("visits", 0)))[0]
               for s in STATES}

    # measured targets per pair (for intervals)
    targets = defaultdict(list)
    for u in log:
        if u["kind"] == "learn":
            targets[(u["stateKey"], u["action"])].append(u["learning"]["target"])

    ep = lambda u: (u["participantCode"],) + tuple(u["decisionId"].split(":")[:2])
    failed, rows = {}, []
    for u in log:
        if u["kind"] != "visit":
            continue
        s, p = u["stateKey"], u["decision"]["masteryP"]
        fb = u["decision"].get("failedBefore")
        if fb is None:
            fb = failed.get(ep(u), False)
        if s.endswith("failed"):
            failed[ep(u)] = True
        r, l, g = rule_action(s, p, fb), learned[s], u["action"]
        rows.append(dict(participant=u["participantCode"], level=int(u["decisionId"].split(":")[0]),
                         competency=u["competency"].replace("_", " ").title(), state=s,
                         result=s.split("-")[1], mastery_p=p,
                         rule=r, learned=l, logged=g,
                         v_rule=Q(s, r), v_learned=Q(s, l), v_logged=Q(s, g)))
    D = pd.DataFrame(rows)
    D["diff"] = D.v_learned - D.v_rule
    n = len(D)

    def block(d):
        return pd.Series({
            "decisions": len(d),
            "same_choice": int((d.rule == d.learned).sum()),
            "same_choice_pct": round(100 * (d.rule == d.learned).mean(), 1),
            "value_without": round(d.v_rule.mean(), 4),
            "value_with": round(d.v_learned.mean(), 4),
            "difference": round(d["diff"].mean(), 4),
            "repeat_drives_without": int((d.rule != "none").sum()),
            "repeat_drives_with": int((d.learned != "none").sum()),
            "scenarios_without": int(d.rule.map(COST).sum()),
            "scenarios_with": int(d.learned.map(COST).sum()),
            "moved_on_without": int((d.rule == "none").sum()),
            "moved_on_with": int((d.learned == "none").sum()),
            "reviews_without": int((d.rule == "review").sum()),
            "reviews_with": int((d.learned == "review").sum()),
        })

    overall = block(D)
    logged = dict(value=round(D.v_logged.mean(), 4), scenarios=int(D.logged.map(COST).sum()),
                  repeat_drives=int((D.logged != "none").sum()), moved_on=int((D.logged == "none").sum()))

    # participant-cluster bootstrap for the difference in value per decision
    random.seed(7)
    parts = sorted(D.participant.unique())
    by_p = {p: D[D.participant == p]["diff"].tolist() for p in parts}
    boots = []
    for _ in range(5000):
        smp = [x for p in random.choices(parts, k=len(parts)) for x in by_p[p]]
        boots.append(sum(smp) / len(smp))
    boots.sort()
    ci = (boots[int(.025 * len(boots))], boots[int(.975 * len(boots)) - 1])
    nz = D["diff"][D["diff"] != 0]
    w = stats.wilcoxon(nz) if len(nz) else None
    per_p = D.groupby("participant")["diff"].mean()
    better_p = int((per_p > 0).sum()); worse_p = int((per_p < 0).sum()); same_p = int((per_p == 0).sum())

    # held-out check: the learned policy maximizes the same Q-values used to score it, so the
    # difference above cannot be negative by construction. To test it fairly, split the
    # participants in half many times: choose the policy from one half's measured targets and
    # score both policies on the other half's situations with that half's measured targets.
    tgt_p = defaultdict(lambda: defaultdict(list))
    for u in log:
        if u["kind"] == "learn":
            tgt_p[u["participantCode"]][(u["stateKey"], u["action"])].append(u["learning"]["target"])

    def means(ps):
        acc = defaultdict(list)
        for p_ in ps:
            for k, v in tgt_p[p_].items():
                acc[k] += v
        return {k: sum(v) / len(v) for k, v in acc.items()}

    random.seed(11)
    split_diffs = []
    for _ in range(2000):
        sh = parts[:]
        random.shuffle(sh)
        train, test = sh[: len(sh) // 2], sh[len(sh) // 2:]
        mt, me = means(train), means(test)
        pol = {s: max(legal(s), key=lambda a: mt.get((s, a), -1)) for s in STATES}
        dd = D[D.participant.isin(test)]
        vals = [(me[(r.state, pol[r.state])], me[(r.state, r.rule)]) for r in dd.itertuples()
                if (r.state, pol[r.state]) in me and (r.state, r.rule) in me]
        if vals:
            split_diffs.append(sum(a - b for a, b in vals) / len(vals))
    split_diffs.sort()
    held = dict(mean=sum(split_diffs) / len(split_diffs),
                lo=split_diffs[int(.025 * len(split_diffs))], hi=split_diffs[int(.975 * len(split_diffs)) - 1],
                pos=100 * sum(x > 0 for x in split_diffs) / len(split_diffs),
                neg=100 * sum(x < 0 for x in split_diffs) / len(split_diffs), n=len(split_diffs))

    by_result = D.groupby("result").apply(block).reindex(["passed", "failed"])
    by_level = D.groupby("level").apply(block)
    by_comp = D.groupby("competency").apply(block).sort_values("decisions", ascending=False)

    # where they differ: measured outcomes of each choice
    dis = []
    for (s, r, l), d in D[D.rule != D.learned].groupby(["state", "rule", "learned"]):
        def m(a):
            t = targets[(s, a)]
            mean = sum(t) / len(t) if t else float("nan")
            half = (stats.t.ppf(.975, len(t) - 1) * st.stdev(t) / len(t) ** .5) if len(t) > 1 else float("nan")
            return mean, len(t), half
        mr, nr, hr = m(r); ml, nl, hl = m(l)
        dis.append(dict(state=s, without=r, with_=l, decisions=len(d),
                        measured_without=round(mr, 3), n_without=nr, ci_without=f"{mr - hr:.2f} to {mr + hr:.2f}",
                        measured_with=round(ml, 3), n_with=nl, ci_with=f"{ml - hl:.2f} to {ml + hl:.2f}",
                        scenarios_saved=len(d) * (COST[r] - COST[l])))
    dis = pd.DataFrame(dis).rename(columns={"with_": "with"}).sort_values("decisions", ascending=False)

    RES.mkdir(exist_ok=True)
    overall.to_frame("value").to_csv(RES / "4_1_wvw_overall.csv")
    pd.Series(split_diffs, name="difference_with_minus_without").to_csv(RES / "4_1_wvw_heldout_splits.csv", index=False)
    by_result.to_csv(RES / "4_1_wvw_by_result.csv")
    by_level.to_csv(RES / "4_1_wvw_by_level.csv")
    by_comp.to_csv(RES / "4_1_wvw_by_competency.csv")
    dis.to_csv(RES / "4_1_wvw_disagreements.csv", index=False)

    o = overall
    lines = [
        "With vs without the algorithm (learned Q-learning routing vs fallback rule), same logged situations",
        f"Decisions: {n} from {len(parts)} participants",
        f"Same choice: {o.same_choice} ({o.same_choice_pct}%), different: {n - o.same_choice}",
        f"Value per decision: without {o.value_without:.4f}, with {o.value_with:.4f}, logged {logged['value']:.4f}",
        f"Difference (with - without): {o.difference:.4f}, 95% CI (participant bootstrap) {ci[0]:.4f} to {ci[1]:.4f}",
        f"Wilcoxon signed-rank on the {len(nz)} differing decisions: W = {w.statistic:.1f}, p = {w.pvalue:.3g}" if w else "No differing decisions",
        f"Participants whose decisions scored higher with / lower with / same: {better_p} / {worse_p} / {same_p}",
        "  (in-sample: the learned policy is chosen with the same Q-values used to score it, so it cannot score lower)",
        f"Held-out check ({held['n']} random half splits of participants; policy chosen on one half, both scored on the other):",
        f"  mean difference {held['mean']:.4f}, middle 95% of splits {held['lo']:.4f} to {held['hi']:.4f};"
        f" with > without in {held['pos']:.1f}% of splits, with < without in {held['neg']:.1f}%",
        f"Repeat drives assigned: without {o.repeat_drives_without}, with {o.repeat_drives_with}, logged {logged['repeat_drives']}",
        f"Extra scenarios: without {o.scenarios_without}, with {o.scenarios_with}, logged {logged['scenarios']}"
        f" ({o.scenarios_without - o.scenarios_with} fewer with, {100 * (o.scenarios_without - o.scenarios_with) / o.scenarios_without:.1f}%)",
        f"Moved on (none): without {o.moved_on_without}, with {o.moved_on_with}, logged {logged['moved_on']}",
        f"Reviews: without {o.reviews_without}, with {o.reviews_with}",
        "",
        "By result:", by_result.to_string(), "",
        "Where they differ (measured average outcome of each choice, from the participants' rewards):",
        dis.to_string(index=False), "",
        "By level:", by_level[["decisions", "same_choice", "value_without", "value_with", "difference",
                                "scenarios_without", "scenarios_with"]].to_string(), "",
        "By competency:", by_comp[["decisions", "same_choice", "value_without", "value_with", "difference",
                                    "scenarios_without", "scenarios_with"]].to_string(),
        "",
        "Note: each choice is scored with the final Q-value (the measured average target of that pair).",
        "Only first choices can be scored; the log does not show the learner's path after an action not taken.",
    ]
    (RES / "4_1_wvw_summary.txt").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
