# Contributing to Bifrost

Thank you for helping. Bug reports, fixes and features that bring Bifrost closer to the original Pre-Renewal game are all welcome.

## Before you start

- For a bug, open an issue with what you did, what you expected and what happened, plus the browser, the operating system and the Bifrost commit. A screenshot or a short clip helps with anything visual. Report security problems privately, as [SECURITY.md](SECURITY.md) explains.
- For a larger change (a new window, a server feature, a new dependency), open an issue first so the approach can be agreed before you write it.
- The project rules, code style and known gotchas are in [AGENTS.md](AGENTS.md). They apply to people and coding agents alike; read them before your first change.

## Set up

You need Node.js 22.12+, Go 1.24+, Docker with Compose, and a Ragnarok Online install with an unencrypted `data.grf`.

```sh
npm ci
npm start
```

The first start builds the bridge and the rAthena image and asks for the install folder. [README.md](README.md) explains the parts and how a session flows.

## Make a change

1. Branch from `main`.
2. Keep each pull request to one change, with tests for the behaviour it adds or fixes.
3. Run `npm test`. For changes to sign-in, sessions or packets, also run the live test: `docker compose up -d --build --wait`, then `npm run test:rathena`.
4. For anything visible in the game, check it in a running game and add a screenshot to the pull request. Screenshots may show game art; keep them in the pull request, never in the repository.

## Pull request checklist

- [ ] `npm test` passes, and CI is green.
- [ ] New client test files are listed in `test:client` in `package.json`.
- [ ] No game data, screenshots, videos or generated files are committed.
- [ ] Player-facing text is English and comes from the locale tables or `client/strings.mjs`.
- [ ] Behaviour taken from the original game or rAthena names its source in a comment.
- [ ] The commit messages start with `feat:`, `fix:`, `docs:`, `test:` or `chore:`.

## License

Bifrost is licensed under [GPL-3.0-only](LICENSE). By contributing, you agree that your contribution is licensed the same way. Code adapted from another project must be compatible with GPL-3.0 and name where it came from.
