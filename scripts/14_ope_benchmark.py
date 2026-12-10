"""Benchmark the learned routing policy the way related studies evaluate theirs: off-policy
evaluation (OPE) of logged decisions, against baseline policies.

Related studies that optimize an instructional policy with reinforcement learning show that it
is better than a baseline by estimating, from logged data, the value each policy would have
earned:
  - Azhar, Segal & Gal (2022, EDM): expected cumulative reward (ECR) on an MDP built from the
    data, and weighted importance sampling (WIS); baseline: the behaviour (logged) policy.
  - Gao, Ju, Sanz Ausin & Chi (2023, AAMAS): IS, WIS, PDIS, PHWIS, DR and model-based
    estimators on 1,307 tutoring students; baseline: an expert policy.
  - Girard, Minn, Bouzeghoub & Vie (2026, arXiv): IPS, SNIPS (= WIS), DR, direct method;
    baseline: the logging policy.
The estimators are those reviewed by Uehara, Shi & Kallus (2025, Statistical Science).

Applied here to the 625 routing decisions (483 episodes) of the 21 participants. Every decision
logged the probability the system had of choosing each legal action, so the importance weights
use the true behaviour probabilities (Azhar et al. had to estimate theirs). No simulated
learners: the Monte Carlo rollouts some studies run on a data-built MDP are not used; the ECR is
computed exactly from the observed transitions.

Policies evaluated:
  learned  - the final learned policy (highest Q-value per state, as deployed)
  rule     - the fixed rule the researchers wrote (after a pass: practice if P < 0.80, else none;
             after a fail: practice on the first fail, review on a repeat fail in the level)
  random   - uniform among the legal actions
  logged   - what the system actually did (its own exploring policy), the behaviour policy

An episode is one competency in one level for one learner; its return is the sum of its rewards
(gamma = 1), the same quantity Q-learning optimizes.

Uncertainty: participants resampled with replacement (2,000 times). Held-out check: on 2,000
random half splits of the participants, Q-learning is replayed on one half (alpha = 1/n,
gamma = 1, legal max) to pick a policy, and every policy is scored on the other half.

Writes results/4_1_ope_*.csv and results/4_1_ope_summary.txt.
"""
import random
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

from common import q_updates

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "results"
STATES = [f"M{m}-{r}" for r in ("passed", "failed") for m in (1, 2, 3, 4)]
POLICIES = ["learned", "rule", "random", "logged"]
B = 2000
SEED = 20261210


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


def greedy(Q, visits=None):
    """Highest Q per state; ties to fewer visits (as deployed), then list order."""
    visits = visits or {}
    return {s: sorted(legal(s), key=lambda a: (-Q.get((s, a), 0.0), visits.get((s, a), 0)))[0] for s in STATES}


# ---------------------------------------------------------------- data

def load():
    log = sorted(q_updates("study"), key=lambda u: u["globalSeq"])
    final = log[-1]["tableAfter"]
    Qf = {(s, a): final.get(s, {}).get(a, {}).get("q", 0.0) for s in STATES for a in legal(s)}
    Vf = {(s, a): final.get(s, {}).get(a, {}).get("visits", 0) for s in STATES for a in legal(s)}
    learn = {(u["participantCode"], u["decisionId"]): u for u in log if u["kind"] == "learn"}
    episodes = defaultdict(list)
    failed = {}
    for u in log:
        if u["kind"] != "visit":
            continue
        key = (u["participantCode"],) + tuple(u["decisionId"].split(":")[:2])
        l = learn[(u["participantCode"], u["decisionId"])]["learning"]
        d = u["decision"]
        s = u["stateKey"]
        fb = d.get("failedBefore")
        if fb is None:
            fb = failed.get(key, False)
        if s.endswith("failed"):
            failed[key] = True
        probs = {a: float(d["probabilities"].get(a, 0.0)) for a in legal(s)}
        episodes[key].append(dict(
            seq=u["globalSeq"], s=s, a=u["action"], p=d["masteryP"], fb=fb, probs=probs,
            pb=float(d["probability"]), r=float(l["reward"]), s2=l.get("nextStateKey"),
            kind=l.get("rewardKind"), target=float(l["target"]), participant=u["participantCode"],
            learn_seq=learn[(u["participantCode"], u["decisionId"])]["globalSeq"],
        ))
    eps = []
    for key, steps in episodes.items():
        steps.sort(key=lambda x: x["seq"])
        for t, x in enumerate(steps):
            x["t"] = t
        eps.append(dict(key=key, participant=key[0], steps=steps, G=sum(x["r"] for x in steps)))
    eps.sort(key=lambda e: e["steps"][0]["seq"])
    return eps, Qf, Vf


def pi(policy, step, learned):
    """Probability that the target policy takes the logged action at this step."""
    s, a = step["s"], step["a"]
    if policy == "logged":
        return step["probs"][a]
    if policy == "random":
        return 1.0 / len(legal(s))
    choice = learned[s] if policy == "learned" else rule_action(s, step["p"], step["fb"])
    return 1.0 if a == choice else 0.0


def pi_dist(policy, step, learned):
    """The target policy's full distribution over the legal actions at this step."""
    s = step["s"]
    if policy == "logged":
        return dict(step["probs"])
    if policy == "random":
        return {a: 1.0 / len(legal(s)) for a in legal(s)}
    choice = learned[s] if policy == "learned" else rule_action(s, step["p"], step["fb"])
    return {a: 1.0 if a == choice else 0.0 for a in legal(s)}


# ---------------------------------------------------------------- data-built MDP (model)

def fit_model(eps):
    """Reward and transition model from the observed steps. A model state is the Q-state, the
    decision's place in its episode (t = 0 after the first attempt, 1 after the second; the
    attempt cap ends every episode after the third) and whether the competency already failed
    in the level. Each cell keeps its mean reward and the share of steps going to each next model
    state (the rest end the episode). Falls back to coarser cells where a fine one has no data."""
    raw = defaultdict(list)
    for e in eps:
        for x in e["steps"]:
            nxt = None if x["s2"] is None else (x["s2"], x["t"] + 1, bool(x["fb"] or x["s"].endswith("failed")))
            for k in ((x["s"], x["t"], x["fb"], x["a"]), (x["s"], x["t"], None, x["a"]), (x["s"], None, None, x["a"])):
                raw[k].append((x["r"], nxt))
    cells = {}
    for k, obs in raw.items():
        n = len(obs)
        nxt = defaultdict(float)
        for _, nx in obs:
            if nx is not None:
                nxt[nx] += 1.0 / n
        cells[k] = (n, sum(r for r, _ in obs) / n, dict(nxt))
    return cells


MODEL_KEYS = [(s, t, fb) for t in (1, 0) for s in STATES for fb in (False, True)]


def model_q(cells, policy_fn):
    """Exact evaluation of a policy on the data-built MDP: backward over the decision position,
    so the horizon is finite and there are no loops. policy_fn(s, fb) -> {action: prob}.
    Returns Q[(s, t, fb, a)] and V[(s, t, fb)]."""
    V = defaultdict(float)  # a next model state with no data (t = 2) is worth 0: the episode has ended

    def cell(s, t, fb, a):
        return cells.get((s, t, fb, a)) or cells.get((s, t, None, a)) or cells.get((s, None, None, a))

    Q = {}
    for s, t, fb in MODEL_KEYS:  # t = 1 first, then t = 0 (uses V at t = 1)
        for a in legal(s):
            c = cell(s, t, fb, a)
            Q[(s, t, fb, a)] = (c[1] + sum(pr * V[nx] for nx, pr in c[2].items() if nx[1] <= 1)) if c else 0.0
        V[(s, t, fb)] = sum(pr * Q[(s, t, fb, a)] for a, pr in policy_fn(s, fb).items())
    return Q, V


def policy_fn_for(policy, learned):
    def f(s, fb):
        if policy == "random":
            return {a: 1.0 / len(legal(s)) for a in legal(s)}
        if policy == "learned":
            return {learned[s]: 1.0}
        if policy == "rule":
            # in the model, P < 0.80 after a pass is the mastery level (M1, M2)
            p = 0.5 if s[1] in "12" else 0.9
            return {rule_action(s, p, fb): 1.0}
        raise ValueError(policy)
    return f


# ---------------------------------------------------------------- estimators

def estimates(eps, learned, model_eps=None):
    """All estimators for all policies on these episodes. The DR/ECR model is fitted on
    model_eps (the same episodes unless given)."""
    out = {}
    model_eps = model_eps if model_eps is not None else eps
    cells = fit_model(model_eps)
    starts = [(e["steps"][0]["s"], 0, e["steps"][0]["fb"]) for e in eps]
    for pol in POLICIES:
        rho_ep, G = [], []
        pdis = []
        by_h = defaultdict(lambda: [[], []])
        for e in eps:
            w, cum = 1.0, 0.0
            for x in e["steps"]:
                w *= pi(pol, x, learned) / x["pb"] if x["pb"] > 0 else 0.0
                cum += w * x["r"]
            rho_ep.append(w)
            G.append(e["G"])
            pdis.append(cum)
            h = len(e["steps"])
            by_h[h][0].append(w)
            by_h[h][1].append(e["G"])
        rho_ep, G = np.array(rho_ep), np.array(G)
        n = len(eps)
        is_ = float(np.mean(rho_ep * G))
        wis = float(np.sum(rho_ep * G) / np.sum(rho_ep)) if rho_ep.sum() > 0 else float("nan")
        pdis_v = float(np.mean(pdis))
        phwis = 0.0
        for h, (w, g) in by_h.items():
            w, g = np.array(w), np.array(g)
            if w.sum() > 0:
                phwis += (len(w) / n) * float(np.sum(w * g) / np.sum(w))
        ess = float(rho_ep.sum() ** 2 / np.sum(rho_ep ** 2)) if np.sum(rho_ep ** 2) > 0 else 0.0
        # model-based: ECR (exact) and doubly robust (Jiang & Li 2016, per-decision form)
        if pol == "logged":
            ecr = float(np.mean(G))  # the logged policy is evaluated on its own returns
            dr = ecr
        else:
            Qm, Vm = model_q(cells, policy_fn_for(pol, learned))
            ecr = float(np.mean([Vm[k] for k in starts]))
            drs = []
            for e in eps:
                v_next = 0.0
                for x in reversed(e["steps"]):
                    q = Qm[(x["s"], x["t"], x["fb"], x["a"])]
                    v = sum(pr * Qm[(x["s"], x["t"], x["fb"], a)] for a, pr in pi_dist(pol, x, learned).items())
                    rho = pi(pol, x, learned) / x["pb"] if x["pb"] > 0 else 0.0
                    v_next = v + rho * (x["r"] + v_next - q)
                drs.append(v_next)
            dr = float(np.mean(drs))
        out[pol] = dict(IS=is_, WIS=wis, PDIS=pdis_v, PHWIS=phwis, DR=dr, ECR=ecr, ESS=ess,
                        matched=int(np.sum(rho_ep > 0)))
    return out


def replay_q_learning(eps):
    """Q-learning as deployed (alpha = 1/n, gamma = 1, max over the legal actions of the next
    state), replayed on these episodes only, in the order the updates were applied (an update
    happens when its reward is measured, not when the decision is made)."""
    Q, N = defaultdict(float), defaultdict(int)
    steps = sorted((x for e in eps for x in e["steps"]), key=lambda x: x["learn_seq"])
    for x in steps:
        nxt = 0.0 if x["s2"] is None else max(Q[(x["s2"], a)] for a in legal(x["s2"]))
        target = x["r"] + nxt
        N[(x["s"], x["a"])] += 1
        Q[(x["s"], x["a"])] += (target - Q[(x["s"], x["a"])]) / N[(x["s"], x["a"])]
    return Q, N


# ---------------------------------------------------------------- main

def main():
    eps, Qf, Vf = load()
    learned = greedy(Qf, Vf)
    parts = sorted({e["participant"] for e in eps})
    by_part = defaultdict(list)
    for e in eps:
        by_part[e["participant"]].append(e)

    # check: replaying Q-learning on all the data reproduces the deployed final table
    Qr, Nr = replay_q_learning(eps)
    max_diff = max(abs(Qr[(s, a)] - Qf[(s, a)]) for s in STATES for a in legal(s))
    replay_policy = greedy(dict(Qr), dict(Nr))

    full = estimates(eps, learned)

    # participant bootstrap
    rng = random.Random(SEED)
    boot = defaultdict(list)
    for _ in range(B):
        sample = [e for p in (rng.choice(parts) for _ in parts) for e in by_part[p]]
        est = estimates(sample, learned)
        for pol in POLICIES:
            for k in ("WIS", "PHWIS", "DR", "ECR"):
                boot[(pol, k)].append(est[pol][k])

    # held-out: pick the policy by replaying Q-learning on half the participants, score on the other half
    held = defaultdict(list)
    for _ in range(B):
        sh = parts[:]
        rng.shuffle(sh)
        train, test = set(sh[: len(sh) // 2]), set(sh[len(sh) // 2:])
        tr = [e for e in eps if e["participant"] in train]
        te = [e for e in eps if e["participant"] in test]
        Qt, Nt = replay_q_learning(tr)
        pol_t = greedy(dict(Qt), dict(Nt))
        est = estimates(te, pol_t, model_eps=tr)
        for pol in POLICIES:
            for k in ("WIS", "PHWIS", "DR", "ECR"):
                held[(pol, k)].append(est[pol][k])
        held[("policy_same_as_deployed", "n")].append(sum(pol_t[s] == learned[s] for s in STATES))

    # ---------------------------------------------------------------- write
    RES.mkdir(exist_ok=True)
    rows = []
    for pol in POLICIES:
        row = dict(policy=pol, **{k: round(v, 4) if isinstance(v, float) else v for k, v in full[pol].items()})
        for k in ("WIS", "PHWIS", "DR", "ECR"):
            lo, hi = np.percentile(boot[(pol, k)], [2.5, 97.5])
            row[f"{k}_ci"] = f"{lo:.3f} to {hi:.3f}"
        rows.append(row)
    pd.DataFrame(rows).to_csv(RES / "4_1_ope_estimates.csv", index=False)

    diffs = []
    for base in ("rule", "random", "logged"):
        for k in ("WIS", "PHWIS", "DR", "ECR"):
            d_boot = np.array(boot[("learned", k)]) - np.array(boot[(base, k)])
            d_held = np.array(held[("learned", k)]) - np.array(held[(base, k)])
            d_held = d_held[~np.isnan(d_held)]
            full_d = full["learned"][k] - full[base][k]
            base_v = full[base][k]
            diffs.append(dict(
                baseline=base, estimator=k,
                learned=round(full["learned"][k], 4), baseline_value=round(base_v, 4),
                difference=round(full_d, 4),
                relative_pct=round(100 * full_d / abs(base_v), 1) if base_v else None,
                boot_ci=f"{np.percentile(d_boot, 2.5):.3f} to {np.percentile(d_boot, 97.5):.3f}",
                boot_share_higher=round(float(np.mean(d_boot > 0)) * 100, 1),
                heldout_mean=round(float(np.mean(d_held)), 4),
                heldout_middle95=f"{np.percentile(d_held, 2.5):.3f} to {np.percentile(d_held, 97.5):.3f}",
                heldout_share_higher=round(float(np.mean(d_held > 0)) * 100, 1),
            ))
    pd.DataFrame(diffs).to_csv(RES / "4_1_ope_differences.csv", index=False)

    same = held[("policy_same_as_deployed", "n")]
    lines = [
        "Off-policy evaluation of the routing policies on the logged decisions (benchmark method of related studies)",
        f"Episodes: {len(eps)}; decisions: {sum(len(e['steps']) for e in eps)}; participants: {len(parts)}",
        f"Episode lengths: " + ", ".join(f"{h}: {c}" for h, c in sorted(pd.Series([len(e['steps']) for e in eps]).value_counts().items())),
        f"Logged return per episode (the system as run): mean {np.mean([e['G'] for e in eps]):.4f}",
        f"Learned policy (deployed final table): " + ", ".join(f"{s} {learned[s]}" for s in STATES),
        f"Replay check: Q-learning replayed on the logs reproduces the deployed table (max |dQ| = {max_diff:.2e}); same policy: {replay_policy == learned}",
        f"Behaviour probabilities of logged actions: " + ", ".join(f"{p}: {c}" for p, c in sorted(pd.Series([round(x['pb'], 3) for e in eps for x in e['steps']]).value_counts().items())),
        "",
        "Estimates (value per episode; bootstrap 95% CI by participant):",
        pd.DataFrame(rows).to_string(index=False),
        "",
        "Learned policy minus each baseline:",
        pd.DataFrame(diffs).to_string(index=False),
        "",
        f"Held-out splits: the policy picked on half the participants matched the deployed policy in {np.mean(same):.2f} of 8 states on average"
        f" (all 8 in {100 * np.mean(np.array(same) == 8):.1f}% of splits).",
        "Notes: IS/PDIS are unbiased but high-variance; WIS/PHWIS are the weighted forms the related studies report; DR and ECR use the"
        " MDP built from the observed transitions (no simulated learners). ESS = effective number of episodes behind each estimate.",
    ]
    (RES / "4_1_ope_summary.txt").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
