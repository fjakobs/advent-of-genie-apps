---
description: Publish an unpublished Advent of Genie Apps app as a given day, by giving it the day number and pushing main
argument-hint: <app name or slug> <day number>
---

Publish $ARGUMENTS: the app's branch is `app/<slug>`, and `<N>` is the day it becomes (`day-NN`, zero-padded).

## Branch model

- Every unpublished app has a **local-only** branch `app/<slug>`, based on `main`, with the app in `apps/<slug>/`. App branches are independent of each other, so they never need restacking.
- Publishing rebases the app branch onto the latest `main` (the only rebase there is), gives it its day number, fast-forwards `main` and pushes `main`. **Never push any branch except `main`.**
- Shared changes (skills, commands, `scripts/`, `CLAUDE.md`) are committed on `main` directly and go public with the next push.
- Days can be published in any order, but each day only once.

## Steps

1. **Preflight.** Stop and report if any of these fail:
   - The working tree is clean (`git status --short`, ignoring `.isaac/`).
   - `app/<slug>` exists and `day-NN/` doesn't exist on `main`.
   - `git fetch origin main` works, and local `main` is not behind `origin/main`. If it is, run `git switch main && git merge --ff-only origin/main`.

2. **Rebase onto `main`:** `git switch app/<slug> && git rebase main`. App branches only touch `apps/<slug>/`, so this doesn't conflict.

3. **Assign the day:** `scripts/assign-day.sh <slug> <N>`. It:
   - moves `apps/<slug>/` to `day-NN/`;
   - renames `aogc-<slug>` to `aogc-day-NN` and `aogc_<slug_>` to `aogc_day_NN` (bundle name, app name, Lakebase project, schemas);
   - titles the README `# Day N — <App name>` and `prompts.md` `# Day N — Prompts`;
   - sets the in-app header (`DAY NN / 24` labels and `<AdventHeader day={N}>`);
   - adds the row to the root `README.md` table, in day order.

   Read the script's last section, which lists other day numbers it found. Fix any that refer to this app (e.g. a description, `Home.tsx` text); leave the user's prompt text alone. Commit: `Publish <App name> as day N`.

4. **Review what goes public:** `git log --oneline main..app/<slug>` and `git diff --stat main app/<slug> --`. Only `day-NN/` and the README row may change. If anything else is there, stop and ask.

5. **Check it deploys under its new name.** In `day-NN/`, run `databricks bundle validate --strict -p e2-dogfood`. Deploy it and smoke-test its main routes (see the `bundle-resources` skill) from a clean copy (`git archive app/<slug> day-NN | tar -x -C <tmp>`), because `day-NN/.databricks/` may hold state from an older app with that number. The resource names changed, so this is a new deployment. If the app was deployed as `aogc-<slug>`, ask the user whether to remove that old deployment (`bundle destroy` from the pre-publish commit; purge its Lakebase project first, per the `bundle-resources` skill).

6. **Merge:** `git switch main && git merge --ff-only app/<slug>`.

7. **Push `main` only**, after showing the user `git log --oneline origin/main..main`: `git push origin main:main`. Never use `--force`, and never push any other refspec.

8. **Clean up:** `git branch -d app/<slug>`. Report the pushed commits and the app's URLs.
