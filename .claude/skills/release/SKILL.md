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

## 3. Run every gate locally

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm build
docker build -t unabridged:release-check .
```

If a step fails, stop and report the output. Do not tag a failing tree.

## 4. Bump, commit and tag

```sh
pnpm version <major|minor|patch|X.Y.Z> --no-git-tag-version
git add package.json
git commit -m "Release vX.Y.Z"
git tag -a vX.Y.Z -m "vX.Y.Z"
```

Run plain `git commit` and `git tag`. Never pass `-c user.name`, `-c user.email`, `--author` or signing flags; the
machine's git config signs the commit.

## 5. Confirm, then push

Show the user the new version, the commits since the last tag, and this command:

```sh
git push origin main --follow-tags
```

Push only after the user says yes. A pushed tag publishes an image and a release, and cannot be quietly undone.

## 6. Follow the workflow

```sh
gh run list --workflow release.yml --limit 1
gh run watch "$(gh run list --workflow release.yml --limit 1 --json databaseId -q '.[0].databaseId')"
```

Report the result with the release URL. If the run fails, report the failing step and its log. To retry after a fix,
delete the tag locally and on the remote (only with the user's yes), fix, and start again from step 3.
