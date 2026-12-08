# Contributing to Vizably

Thanks for helping. Vizably is a free accessibility scanner: paste a URL and
get a plain-language report of what to fix. This guide covers how to pick up
work, set up the project, and get a pull request merged.

## 1. Claim an issue first

1. Find an issue. If you're new here, start with one labelled
   [`good first issue`](https://github.com/codrlabs/vizably/labels/good%20first%20issue).
2. Comment on the issue with your plan: what you'll change and in which
   files.
3. Wait for a maintainer to confirm before you write code. This stops two
   people from doing the same work, and catches a wrong approach before
   you've spent time on it.

If what you want to work on has no issue yet, open one that describes the
problem. Small fixes, such as typos or broken links, can go straight to a
pull request.

Keep to **one issue per branch, and one branch per pull request.**

## 2. Set up

You need **Node.js 24** (what CI and production run) or **Docker**.

Fork the repo on GitHub, then clone your fork. If you have write access to
`codrlabs/vizably`, you can clone it directly and skip the fork.

```bash
git clone https://github.com/<your-username>/vizably.git
cd vizably
cp backend/.env.example backend/.env
```

Open `backend/.env` and set `SESSION_SECRET` and `ENCRYPTION_KEY`. Run this
once for each and paste the output in as its value:

```bash
openssl rand -base64 32
```

That's enough to run scans. Signing in also needs your own GitHub App; see
[GitHub App setup](backend/README.md#github-app-setup-phase-1).

Then start the app with Docker (`docker compose up --build`) or in two
terminals, as described in the [README Quick Start](README.md#-quick-start).
The app runs at `http://localhost:5173`.

## 3. Make your change

Always branch from an up-to-date `main`:

```bash
git checkout main
git pull origin main
git checkout -b fix/short-description
```

Start the branch name with `feat/`, `fix/`, `docs/` or `chore/`.

### Follow the code layout

Vizably has a backend and a frontend that share one data contract. Each half
has a few rules:

- **Backend** (`backend/`, Express): requests flow
  `routes/` → `controllers/` → `services/`. Routes only map URLs to handlers.
  Controllers only deal with the request and response. Logic belongs in
  services.
- **`backend/app.js`** is the only place that creates concrete classes and
  wires them together. Everything else takes its dependencies as arguments,
  so tests can pass in fakes.
- **Frontend** (`frontend/`, React + Vite): `src/lib/apiClient.js` is the only
  file that calls `fetch`. Side effects go in `src/hooks/`, and each screen is
  a component in `src/views/`.
- **Styling**: use the existing components in `src/design-system/` and the
  design tokens in `src/styles/theme.css` (`var(--text-muted)` and similar).
  Hard-coded colours break dark mode.
- **Shared contract**: `shared/types.js` describes the data the backend sends
  the frontend. If you change that shape, update `shared/types.js` and both
  sides in the same pull request.
- **Accounts and storage**: a user's account lives in their own GitHub repo.
  Never write tokens or secrets there. If you change how sign-in or storage
  works, update the docs in
  [`docs/guides/auth_storage_guide/`](docs/guides/auth_storage_guide/) to
  match.

For a longer explanation, see
[`docs/guides/thinking-in-architecture.md`](docs/guides/thinking-in-architecture.md)
and [`docs/plans/architecture-map.md`](docs/plans/architecture-map.md) §6.

### Keep the UI accessible

Vizably is an accessibility tool, so its own interface has to be accessible.
For any UI change, check that:

- everything works with the keyboard alone, and focus is always visible;
- every control has a label, and icon-only buttons have an `aria-label`;
- you use real elements (`<button>`, `<a>`, headings) instead of clickable
  `<div>`s;
- meaning never depends on colour alone;
- the change looks right in both light and dark themes.

### Test it

Add or update tests for any change in behaviour. For a bug fix, include a test
that fails without your fix.

```bash
# Backend: node:test + supertest, in backend/tests/
cd backend
npm test

# Frontend: Vitest + React Testing Library, in frontend/src/__tests__/
cd frontend
npm run test:run
npm run lint
npm run build
```

CI runs both test suites on every pull request. CI doesn't run lint or the
frontend build, so run those yourself before you push.

## 4. Commit

Write commit messages as `type(scope): summary`, the format the history
already uses:

```
fix(dashboard): keep focus on a checkbox after toggling it
feat(scan): rate limit POST /api/scan per IP and per user
docs(scanRateLimit): clarify known limits of in-memory rate limiting
```

Use `feat`, `fix`, `docs`, `refactor`, `test` or `chore` as the type. The scope
is the area you touched, such as `scan`, `auth` or `dashboard`.

Never commit `.env` files, tokens or keys.

## 5. Open a pull request

Push your branch and open a pull request against `main`. If it isn't ready
for review yet, open it as a draft.

- **Title**: same format as a commit message.
- **Description**: what you changed and why, how you tested it, and
  screenshots for UI changes. If you used AI tools, say how (see
  [Using AI tools](#using-ai-tools)). Add `Closes #<issue number>` so the
  issue closes when your pull request is merged.
- **Scope**: only the changes for your issue. Leave refactors and formatting
  changes to unrelated files for a separate pull request.

Tests must pass, and a maintainer reviews every pull request before it's
merged. To respond to feedback, push more commits to the same branch.

If `main` moves on and your branch has conflicts, rebase it:

```bash
git fetch origin
git rebase origin/main
git push --force-with-lease
```

[`docs/guides/workflow.md`](docs/guides/workflow.md) covers more Git
situations, including how to fix a branch that picked up another branch's
commits.

## Using AI tools

You can use AI tools, as long as you follow the Codrlabs guidelines:
[AI assistance](https://open.codrlabs.com/ai/) and
[AI in contributions](https://open.codrlabs.com/ai/contributing/). The main
rules are:

- **You own what you submit.** Be ready to explain any line in review: how it
  works, why it's correct, and what happens on bad input.
- **Say how you used AI** in a line or two of the pull request description.
  For example: "Used an assistant to draft the test fixtures; the storage
  changes are mine."
- **Don't submit code you haven't read.** A pull request that an agent wrote
  and that you can't walk a reviewer through will be sent back.
- **Check dependencies and security-sensitive code yourself.** Make sure every
  new package exists and is the one you meant. Take extra care with input
  handling, sign-in, file access and anything that writes to a user's
  storage.
- **Keep private material out of AI tools**, including tokens, `.env` values
  and private repository content.

If you're learning, for example on a `good first issue`, write the core logic
yourself and use AI to understand the code, not to write it.

## Documentation

If your change makes a doc wrong, fix the doc in the same pull request. That
usually means the [README](README.md), [`backend/README.md`](backend/README.md)
(environment variables and endpoints), or a guide in [`docs/`](docs/). See
[`docs/README.md`](docs/README.md) for what belongs where.

## Reporting a security issue

Don't open a public issue for a security problem. Report it privately from
the repo's **Security** tab with **Report a vulnerability**.

## Questions

Ask on the issue you're working on, or open a new issue with the `question`
label.

## License

Vizably is licensed under [MPL-2.0](LICENSE). By contributing, you agree that
your contributions are licensed under the same terms.
