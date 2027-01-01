# Contributing to Bifrost

Thank you for helping. Bug reports, fixes and features that bring Bifrost closer to the original Pre-Renewal game are all welcome.

## Before you start

- For a bug, open an issue with the **Bug report** form, which asks for what happened and `.bifrost/error.log`. A screenshot or a short clip helps with anything visual. Questions about hosting or playing go to [Discussions](https://github.com/LemonMantis5571/Bifrost-RO/discussions) (Q&A). Report security problems privately, as [SECURITY.md](SECURITY.md) explains.
- For a larger change (a new window, a server feature, a new dependency), open an issue first so the approach can be agreed before you write it.
- The project rules, code style and known gotchas are in [AGENTS.md](AGENTS.md). They apply to people and coding agents alike; read them before your first change.

## Set up

You need Node.js 22.12+, Go 1.24+, Docker with Compose, and a Ragnarok Online install with an unencrypted `data.grf`. Go is for building the bridge once you change `host/`; until then `npm start` downloads it from the latest release.

```sh
npm ci
npm start
```

The first start gets the bridge and the rAthena image and asks for the install folder. [README.md](README.md) explains the parts and how a session flows.

## Make a change

1. Branch from `main`.
2. Keep each pull request to one change, with tests for the behaviour it adds or fixes.
3. Run `npm test`. For changes to sign-in, sessions or packets, also run the live test: `docker compose up -d --build --wait`, then `npm run test:rathena`.
4. For anything visible in the game, check it in a running game and add a screenshot to the pull request. Screenshots may show game art; keep them in the pull request, never in the repository. The README's pictures in `docs/media/` are the one exception, chosen by the maintainer. The README's setup video is a GitHub attachment, because GitHub shows a committed video only as a download: to replace it, drop the new file into any comment box on GitHub and put the link it makes in the README, on a line of its own.

## Pull request checklist

- [ ] `npm test` passes, and CI is green.
- [ ] New client test files are listed in `test:client` in `package.json`.
- [ ] No game data, screenshots, videos or generated files are committed (the README's `docs/media/` is the maintainer's).
- [ ] Player-facing text is English and comes from the locale tables or `client/strings.mjs`.
- [ ] Behaviour taken from the original game or rAthena names its source in a comment.
- [ ] The commit messages start with `feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `ci:` or `chore:`.

## Cut a release

Maintainers release from `main`. A release is a version tag; the launcher downloads the bridge from the release named after `package.json`'s version, and `--check` tells hosts when a newer one is out.

1. Add a section for the new version at the top of [CHANGELOG.md](CHANGELOG.md), headed `## v0.2.0 — 2027-01-15`: a few lines on what changed for players and hosts.
2. Set the version with `npm version 0.2.0 --no-git-tag-version`, which updates `package.json` and `package-lock.json`. A test fails when the version has no changelog section.
3. Check the notes with `node scripts/release.mjs notes v0.2.0`, run `npm test`, and commit (`chore: release v0.2.0`).
4. Tag that commit and push both: `git tag v0.2.0`, then `git push origin main v0.2.0`.

The tag starts `.github/workflows/release.yml`. It tests the bridge, builds it for Windows, Linux and macOS (x64 and ARM64), and publishes a GitHub Release with the binaries, their manifest and the changelog section as notes. Tag a release after any change to the bridge's Go sources: until then, hosts without Go cannot start that version of `main`.

Then the workflow builds the desktop app on Windows, Linux and macOS with that bridge and adds its installers and update files to the release. Installed apps update themselves from them, so a tag ships to every app player. If only the app jobs fail, fix the workflow on `main` and run `gh workflow run release.yml -f tag=v0.2.0`: it builds the app again from the tag's source, and the published release keeps its bridge.

## License

Bifrost is licensed under [GPL-3.0-only](LICENSE). By contributing, you agree that your contribution is licensed the same way. Code adapted from another project must be compatible with GPL-3.0 and name where it came from.
