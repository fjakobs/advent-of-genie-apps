# Agent notes

## Changing how Caroloke sounds

Any change to synth voices, mixing, effects, the performance layer or the practice default:

1. **Capture a baseline first**, before editing: `window.caroloke.audioEval.capture({ song: "practice", range: "full", mix: "full", seed: 42, countIn: false })`.
2. Make the change, then invoke the loop (`listen` → `improve` → `compare` → `report`, or `run`).
3. Report the evidence: listener route, hard checks, loudness, both blind judgments, decision and replay handles (render ids).
4. Never adopt a candidate on a tie, a disagreement between orders, a regression or a failed hard check.

Details and the API: CAROLOKE.md → Audio evaluation.
