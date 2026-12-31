<!--
Thanks for helping! Keep one change per pull request. The rules are in AGENTS.md and CONTRIBUTING.md; this checklist
is the short version. Do not attach game files (GRFs, sprites, maps, sounds); screenshots belong here, not in the
repository.
-->

### What changes for players or hosts

<!-- What was wrong or missing, how to see it in the game, and what this changes. -->

### Why

<!-- The cause, with the rAthena source (file and function at the commit rathena/Dockerfile pins) or what the original client does. -->

### How it was tested

<!-- The tests you added and what you checked in a running game. A screenshot helps with anything visible. -->

### Checklist

- [ ] `npm test` passes. For the desktop app (`launcher/`), `npm test --prefix launcher` and `npm run typecheck --prefix launcher` pass too.
- [ ] New client test files are listed in `test:client` in `package.json`.
- [ ] No game data, screenshots, videos or generated files are committed.
- [ ] Player-facing text is English and comes from the locale tables or `client/strings.mjs`.
- [ ] Comments name their source as rAthena at the pinned commit, the install's own files, or the original client.
- [ ] Commit messages start with `feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `ci:` or `chore:`.
- [ ] If this adds packet ids, they are confirmed against a live server (`npm run test:rathena`).
- [ ] If this changes Go sources in `host/` (not only tests), it says so above: hosts without Go can start only after the next release.
