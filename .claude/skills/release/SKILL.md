---
name: release
description: Cut a new Unabridged release - pick the version, run every check, bump package.json, commit and tag, then push only after the user confirms. Use when the user asks to release, publish, tag or ship a new version.
---

# Release Unabridged

A pushed tag `vX.Y.Z` starts `.github/workflows/release.yml`. That workflow checks that the tag matches
`package.json`, runs `pnpm run check` and the build, publishes `ghcr.io/<owner>/unabridged` for amd64 and arm64,
and creates the GitHub release with generated notes. This skill prepares a correct tag. It never pushes without a
clear yes from the user.

## 1. Check the starting point

```sh
git status --short            # must be empty
git branch --show-current     # must be main
git fetch origin && git status -sb   # must not be behind origin/main
```

If any check fails, stop and tell the user what to fix.

## 2. Pick the version

```sh
git describe --tags --abbrev=0 2>/dev/null || echo "no tags yet"
git log --oneline "$(git describe --tags --abbrev=0 2>/dev/null || git rev-list --max-parents=0 HEAD)"..HEAD
```

Use semver and recommend one:

- **major**: a reader URL, a stored option or a config variable stops working, or a migration cannot be undone.
- **minor**: a new feature, source type, option or endpoint.
- **patch**: fixes, rule updates and dependency updates only.

If the user named a version, use it. For a pre-release, use a suffix such as `1.3.0-rc.1`; the workflow marks it as
a pre-release.

## 3. Release with the script

```sh
scripts/release.sh <patch|minor|major|X.Y.Z> --dry-run   # every step except the push, then undone
scripts/release.sh <patch|minor|major|X.Y.Z>             # asks before it pushes
```

The script checks the tree, runs `pnpm run check`, the build and a local image build, bumps `package.json`, commits
`Release vX.Y.Z`, tags it, and pushes `main` and the tag together after a yes. Run the dry run first and show the
user its version and commit list. Run the real release only after the user says yes, and pass `--yes` only then.
Never pass git identity or signing flags; the script uses plain `git commit` and `git tag`.

## 4. Follow the workflow

```sh
gh run list --workflow release.yml --limit 1
gh run watch "$(gh run list --workflow release.yml --limit 1 --json databaseId -q '.[0].databaseId')"
```

Report the result with the release URL. If the run fails, report the failing step and its log. To retry after a fix,
delete the tag locally and on the remote (only with the user's yes), fix, and start again from step 3.
