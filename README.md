# Chapter 4 data analysis

Python scripts for computing the Chapter 4 results (4.1–4.3) from the
Firebase records of the study participants. Nothing here is deployed.

- `scripts/` — export and analysis scripts (committed)
- `data/` — service account key and raw Firestore export (git-ignored, stays local)
- `results/` — aggregate tables only, no names or user IDs

## Setup

    python -m venv .venv
    .venv\Scripts\activate
    pip install -r requirements.txt

## Export (read-only)

Put the service account key at `data/serviceAccount.json`, then:

    python scripts/export_firestore.py

## Q-learning replay (interactive)

`replay/` holds an interactive replay of the Q-learning log: a slider over the
483 episodes with five views (24 possible, 15 legal, 8 learned, a ring-shaped
state machine, and a left-to-right flow of stage → state → action → outcome).
`replay/replay.json` uses P01–P21 instead of participant codes.

Rebuild the data after a new export:

    python scripts/12_q_replay_export.py

View it (the page loads `replay.json`, so open it through a local server):

    cd replay
    python -m http.server 8000

then open http://localhost:8000 in a browser. Use **Wide view** to give the
diagram the full width.
