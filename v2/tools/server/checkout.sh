#!/usr/bin/env bash
# Brings a slot's folder to a commit, fetched straight from the repository.
# Sent over and started by v2/bin/panel: checkout.sh <slot> <commit> <repository>
# The plan after the last line of this script names the files the caller sends
# afterwards (SEND) and the files deleted on the caller's side (GONE).
set -euo pipefail
umask 027
slot=$1 commit=$2 url=$3
base=/srv/panel
here=$base/slots/$slot
mirror=$base/cache/repo.git
mkdir -p "$here/src" "$base/cache"

sed -n '/^#PLAN$/,$p' "$0" | sed 1d >"$here/plan.new"
sed -n '/^SEND$/,/^GONE$/p' "$here/plan.new" | sed '1d;$d' >"$here/send.new"
sed -n '/^GONE$/,$p' "$here/plan.new" | sed 1d >"$here/gone.new"
rm "$here/plan.new"

if ! git --git-dir="$mirror" cat-file -e "$commit^{commit}" 2>/dev/null; then
  exec 9>"$base/cache/repo.lock"; flock 9
  [ -d "$mirror" ] || git init -q --bare "$mirror"
  git --git-dir="$mirror" fetch -q --prune "$url" '+refs/heads/*:refs/heads/*'
  git --git-dir="$mirror" cat-file -e "$commit^{commit}" || { echo "panel: the repository does not have commit $commit" >&2; exit 2; }
  flock -u 9
fi

export GIT_DIR=$mirror GIT_WORK_TREE=$here/src GIT_INDEX_FILE=$here/index
cd "$here/src"
if [ "$(cat "$here/commit" 2>/dev/null)" != "$commit" ]; then
  rm -f "$here/commit"
  git read-tree --reset -u "$commit"
  echo "$commit" >"$here/commit"
fi
# files an earlier run changed or removed, and this one does not: back to the commit's version, or gone
touch "$here/touched"
LC_ALL=C comm -23 "$here/touched" <(LC_ALL=C sort -u "$here/send.new" "$here/gone.new") | while IFS= read -r f; do
  if git ls-files --error-unmatch -- "$f" >/dev/null 2>&1; then git checkout-index -q -f -- "$f"; else rm -f -- "$f"; fi
done
while IFS= read -r f; do rm -f -- "$f"; done <"$here/gone.new"
LC_ALL=C sort -u "$here/send.new" "$here/gone.new" >"$here/touched"
rm -f "$here/send.new" "$here/gone.new"
exit 0
