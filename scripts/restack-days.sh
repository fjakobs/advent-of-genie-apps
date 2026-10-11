#!/usr/bin/env bash
# Rebase the unpublished day branches into a stack: the first on main, each later one on the one before.
# Run after main changes or after committing to a day branch in the middle of the stack.
set -euo pipefail

branches=($(git for-each-ref --format='%(refname:short)' 'refs/heads/day-*' | sort))
[ ${#branches[@]} -gt 0 ] || { echo "no day-* branches"; exit 0; }

# Record every tip first, so each branch is moved by exactly the commits it adds on top of its predecessor.
old_tips=()
for b in "${branches[@]}"; do old_tips+=("$(git rev-parse "$b")"); done

parent=main
parent_old=$(git merge-base main "${branches[0]}")
for i in "${!branches[@]}"; do
  b=${branches[$i]}
  git rebase --quiet --onto "$parent" "$parent_old" "$b"
  parent=$b
  parent_old=${old_tips[$i]}
done
git switch --quiet "${branches[0]}"
git log --oneline --decorate --graph main "${branches[${#branches[@]}-1]}" -- | head -40
