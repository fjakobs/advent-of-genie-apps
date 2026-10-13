// Secret Santa matching engine.
//
// Produces a derangement over participants where every participant gives to
// and receives from exactly one other participant, respecting:
//   - no self-assignment
//   - directional exclusions (giver must not give to a specific receiver)
//
// Uses randomized backtracking with a minimum-remaining-values heuristic so a
// valid solution is found when one exists, and exhaustive failure reliably
// signals that the constraints make a valid draw impossible.

export interface DrawInput {
  /** Participant ids taking part in the draw. */
  participantIds: string[];
  /** Directional exclusions: giverId must NOT be matched to receiverId. */
  exclusions: Array<{ giverId: string; receiverId: string }>;
}

export type DrawResult =
  | { ok: true; assignments: Array<{ giverId: string; receiverId: string }> }
  | { ok: false; reason: string };

function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function computeDraw(input: DrawInput): DrawResult {
  const givers = input.participantIds;
  const n = givers.length;

  if (n < 2) {
    return {
      ok: false,
      reason: 'A draw needs at least 2 participants who have joined.',
    };
  }

  // Build the set of forbidden receivers for each giver (self + exclusions).
  const forbidden = new Map<string, Set<string>>();
  for (const g of givers) forbidden.set(g, new Set([g]));
  for (const ex of input.exclusions) {
    if (forbidden.has(ex.giverId)) forbidden.get(ex.giverId)!.add(ex.receiverId);
  }

  // Allowed receiver candidates per giver.
  const candidates = new Map<string, string[]>();
  for (const g of givers) {
    const allowed = givers.filter((r) => !forbidden.get(g)!.has(r));
    if (allowed.length === 0) {
      return {
        ok: false,
        reason:
          'At least one participant is excluded from giving to everyone else. Loosen the exclusions and try again.',
      };
    }
    candidates.set(g, allowed);
  }

  // A few randomized restarts to vary results while keeping backtracking exact.
  const RESTARTS = 24;
  for (let attempt = 0; attempt < RESTARTS; attempt++) {
    const order = shuffle(givers);
    const usedReceivers = new Set<string>();
    const assignment = new Map<string, string>();

    const solve = (idx: number): boolean => {
      if (idx === order.length) return true;
      const giver = order[idx];
      const options = shuffle(candidates.get(giver)!.filter((r) => !usedReceivers.has(r)));
      for (const receiver of options) {
        usedReceivers.add(receiver);
        assignment.set(giver, receiver);
        if (solve(idx + 1)) return true;
        usedReceivers.delete(receiver);
        assignment.delete(giver);
      }
      return false;
    };

    if (solve(0)) {
      return {
        ok: true,
        assignments: givers.map((g) => ({
          giverId: g,
          receiverId: assignment.get(g)!,
        })),
      };
    }
  }

  // Randomized restarts failed. Run one deterministic exhaustive pass to
  // distinguish "unlucky" from genuinely impossible.
  const exhaustiveUsed = new Set<string>();
  const exhaustiveAssign = new Map<string, string>();
  // Order by fewest candidates first (MRV) to prune quickly.
  const mrvOrder = givers.slice().sort((a, b) => candidates.get(a)!.length - candidates.get(b)!.length);

  const solveExhaustive = (idx: number): boolean => {
    if (idx === mrvOrder.length) return true;
    const giver = mrvOrder[idx];
    for (const receiver of candidates.get(giver)!) {
      if (exhaustiveUsed.has(receiver)) continue;
      exhaustiveUsed.add(receiver);
      exhaustiveAssign.set(giver, receiver);
      if (solveExhaustive(idx + 1)) return true;
      exhaustiveUsed.delete(receiver);
      exhaustiveAssign.delete(giver);
    }
    return false;
  };

  if (solveExhaustive(0)) {
    return {
      ok: true,
      assignments: givers.map((g) => ({
        giverId: g,
        receiverId: exhaustiveAssign.get(g)!,
      })),
    };
  }

  return {
    ok: false,
    reason:
      'These exclusions make a valid draw impossible — there is no way for everyone to give and receive exactly one gift. Remove some exclusions and try again.',
  };
}
