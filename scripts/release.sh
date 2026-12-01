#!/usr/bin/env bash
# Cut a release: check, bump package.json, commit, tag, push. The tag starts .github/workflows/release.yml,
# which publishes the image to GHCR and creates the GitHub release.
#
# Usage: scripts/release.sh <patch|minor|major|X.Y.Z[-suffix]> [--yes] [--skip-docker] [--dry-run]
#   --yes          push without asking
#   --skip-docker  skip the local image build (CI still builds it)
#   --dry-run      do everything except the push, then undo the version commit and tag
set -euo pipefail

usage() {
  sed -n '5,8p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
}

bump=""
assume_yes=false
docker_check=true
dry_run=false
for arg in "$@"; do
  case "$arg" in
    --yes | -y) assume_yes=true ;;
    --skip-docker) docker_check=false ;;
    --dry-run) dry_run=true ;;
    -h | --help) usage ;;
    patch | minor | major) bump="$arg" ;;
    [0-9]*.[0-9]*.[0-9]*) bump="$arg" ;;
    *) echo "Unknown argument: $arg" >&2; usage ;;
  esac
done
[ -n "$bump" ] || usage

cd "$(git rev-parse --show-toplevel)"
step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

step "Checking the working tree"
[ "$(git branch --show-current)" = "main" ] || fail "Releases are cut from main."
[ -z "$(git status --porcelain)" ] || fail "Commit or stash your changes first."
git fetch --quiet --tags origin
[ "$(git rev-list --count HEAD..origin/main)" = "0" ] || fail "main is behind origin/main. Pull first."

current=$(node -p "require('./package.json').version")
if [[ "$bump" =~ ^[0-9] ]]; then
  next="$bump"
else
  IFS=. read -r major minor patch <<<"${current%%-*}"
  case "$bump" in
    major) next="$((major + 1)).0.0" ;;
    minor) next="$major.$((minor + 1)).0" ;;
    patch) next="$major.$minor.$((patch + 1))" ;;
  esac
fi
tag="v$next"
[[ "$next" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || fail "Not a semver version: $next"
git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null 2>&1 && fail "$tag is already on GitHub."
# A tag left over from an earlier, unpushed attempt would point at an old commit.
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
  git tag -d "$tag" >/dev/null
  echo "Removed the unpushed local tag $tag from an earlier attempt."
fi
echo "Version: $current -> $next"

step "Running checks and the build"
pnpm install --frozen-lockfile --silent
pnpm run check
pnpm build
if $docker_check; then
  if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
    step "Building the image"
    docker build --quiet -t "unabridged:release-check" . >/dev/null
  else
    echo "Docker is not running; skipping the local image build. CI builds it anyway."
  fi
fi

step "Commits in this release"
last=$(git describe --tags --abbrev=0 2>/dev/null || true)
git --no-pager log --oneline "${last:+$last..}HEAD"

undo() {
  trap - EXIT INT TERM
  git tag -d "$tag" >/dev/null
  git reset --quiet --hard HEAD~1
}

step "Bumping to $next"
pnpm version "$next" --no-git-tag-version >/dev/null
git add package.json
git commit --quiet -m "Release $tag"
git tag -a "$tag" -m "$tag"
# Any exit before a successful push (a failed push, Ctrl+C at the prompt) removes the commit and tag,
# so a rerun does not bump twice. INT and TERM go through exit, so the EXIT trap runs undo once.
trap undo EXIT
trap 'exit 130' INT TERM

if $dry_run; then
  undo
  echo
  echo "Dry run: $tag passed every check. Nothing was pushed, and the version commit and tag were undone."
  exit 0
fi

if ! $assume_yes; then
  printf '\nPush main and %s to origin? This publishes the image and the release. [y/N] ' "$tag"
  read -r answer
  if [[ ! "$answer" =~ ^[Yy]$ ]]; then
    undo
    echo "Nothing pushed. The version commit and tag were undone."
    exit 0
  fi
fi

step "Pushing"
git push --atomic origin main "$tag"
trap - EXIT INT TERM

repo=$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)
echo
echo "Released $tag. The release workflow is publishing it now."
if [ -n "$repo" ]; then
  echo "Follow it: https://github.com/$repo/actions/workflows/release.yml"
  echo "Release:   https://github.com/$repo/releases/tag/$tag"
fi
