---
description: Publish one day of Advent of Genie Apps by merging its local branch into main and pushing main
argument-hint: <day number>
---

Publish day $ARGUMENTS (branch `day-NN`, zero-padded).

## Branch model

- Every unpublished day has a **local-only** branch `day-01` … `day-24`. `day-01` sits on `main`, and each later branch sits on the one before.
- Publishing a day merges its branch into `main` and pushes `main`. **Never push any branch except `main`.** Unpublished days must not reach the remote.
- Days are published in order, so `day-NN` must be the lowest remaining `day-*` branch.

## Steps

1. **Preflight.** Stop and report if any of these fail:
   - The working tree is clean (`git status --short`, ignoring `.isaac/`).
   - `day-NN` exists, and no `day-*` branch with a lower number exists.
   - `git fetch origin main` works, and local `main` is not behind `origin/main`. If it is behind, run `git switch main && git merge --ff-only origin/main`.

2. **Restack**, so `day-NN` sits directly on `main`: `scripts/restack-days.sh`. If a rebase stops on a conflict, resolve it, run `git rebase --continue`, and rerun the script.

3. **Review what goes public.** Run `git log --oneline main..day-NN` and `git diff --stat main day-NN --`. Confirm the changes touch only `day-NN/` plus shared files (root `README.md`, `CLAUDE.md`, `.claude/`, `scripts/`, `shared/`). Nothing from later days may be included, such as `day-MM/` content or their README table rows. If anything from a later day is there, stop and ask.

4. **Check it deploys.** In `day-NN/`, run `databricks bundle validate --strict -p e2-dogfood`.

5. **Merge:** `git switch main && git merge --ff-only day-NN`.

6. **Push main only**, after showing the user `git log --oneline origin/main..main`: `git push origin main:main`. Never use `--force`, and never push any other refspec.

7. **Clean up and restack the rest:**
   - Delete the branch with `git branch -d day-NN`. It's merged, so `-d` succeeds.
   - Run `scripts/restack-days.sh` so the next day sits on the new `main`.
   - Report the pushed commits and the next day to publish.
