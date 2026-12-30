# Release process

Before the first step, regenerate the README screenshots if the UI changed
([`readme-screenshots.md`](readme-screenshots.md)).

```bash
npm version <major|minor|patch> --no-git-tag-version
npm test && npm run build && npx prettier --check . && osv-scanner --lockfile=package-lock.json
git add <changed files> && git commit -m "v<version>: <description>"
git push origin main
gh run list --commit "$(git rev-parse HEAD)"  # wait until every run has passed
git tag -a v<version> -m "v<version>: <description>"
git push origin v<version>
gh run watch                                  # the tag's Build run
gh release edit v<version> --notes-file - <<'EOF'  # add release notes
<notes>

If the card works for you, a [star on GitHub](https://github.com/wiltodelta/homeassistant-sugartv-card) helps other CGM users find it.
EOF
```

- Tag only the exact commit CI has passed, and push the tag on its own: a tag publishes to every user, and a published one cannot be moved
- The bundle's version comes from `git describe --tags`, not `package.json`: a local build before tagging still carries the previous version
- GitHub Actions (`build.yml`) triggers on `v*` tags, builds and creates GitHub Release
- HACS and the Home Assistant Marketplace pick up new releases automatically
- A stable tag also republishes the live demo on GitHub Pages. To republish it without a release, run `gh workflow run build.yml --ref main`
- Never force-push or move a published release tag: HACS caches releases by tag, so a fix ships as the next version
- No emoji in release notes — `gh` CLI can corrupt them
- Keep the star line at the end of the notes: existing users read release notes in Home Assistant's update dialog, not the README
