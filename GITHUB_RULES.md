# GitHub rules for v2

These rules apply to everyone working on v2, including Claude. If a rule gets in the way, change this file in its own pull request first.

The plan itself is in [`docs/v2`](docs/v2). Feature numbers below come from `3-features.pdf`.

## Branches

| Branch | What it is | Who changes it |
| --- | --- | --- |
| `main` | The current site | Pull requests only |
| `v2` | Where v2 comes together | Pull requests only |
| Work branches | One piece of work each | Whoever is doing the work |

- Create `v2` once, from an up-to-date `origin/main`. Run `git fetch` first, because a local `main` can be behind.
- Start work branches from `v2`. Start from `main` only for repairs to the current site (step 0 of the build plan).
- Name a branch `type/number-short-name`, for example `feat/13-guest-cart` or `fix/1-paid-orders`. Leave the number out if no feature matches.
- After a repair reaches `main`, merge `main` into `v2` before the next v2 pull request.
- Never rebase, force-push or delete `main` or `v2`.
- Delete a work branch once it is merged.

## Commits

Write `type(scope): what changed`, in the present tense, in 72 characters or fewer.

- **Types:** `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`
- **Scopes:** `web`, `api`, `db`, `ci`, `docs`

```text
feat(web): add size picker to the product page
fix(api): hold stock while a customer is paying
```

- Put one idea in each commit, and make sure the project still builds after it.
- Explain why in the commit body when the reason isn't obvious.
- Don't credit Claude as an author, co-author or contributor. This covers commits, pull requests and release notes.

## Never commit

- `.env` files, passwords, API keys or tokens
- Customer data or database dumps
- Build output, or files unrelated to the change
- Photos we don't have the right to use, or images over 500 KB

If a secret is ever committed, revoke it at the provider first. Clean up the history afterwards.

## Pull requests

- One feature per pull request. Aim for under 400 changed lines, not counting lockfiles and generated files. Split anything larger.
- Target `v2`, except for repairs to the current site.
- Use the commit format for the title. Open it as a draft until the checks pass.
- The repository owner decides what is merged. Claude commits, pushes, opens, merges or tags only after the owner says yes.
- **Squash and merge** work branches. Use a **merge commit** between `v2` and `main`, in either direction.

Use this description:

```markdown
## What changed
One or two sentences a non-developer can follow. Include the feature number.

## Why
The problem this solves.

## How I checked it
What was run, and what happened. Say what was not tested.

## Screenshots
Before and after, at 390 px and 1440 px wide. Delete this section if nothing visible changed.

## Undoing it
How to go back, including any database change.
```

## Checks before merging

Both GitHub jobs must pass:

1. `Test, Build, And Scan`
2. `Marketplace browser and Redis checks`

> [!IMPORTANT]
> `.github/workflows/ci.yml` currently runs only for `main`. The first pull request into `v2` must add `v2` to both `branches` lists. Until then, pull requests into `v2` run no checks at all.

Run these before pushing:

```powershell
npm run lint
```

```powershell
npm test
```

```powershell
npm run build
```

- Changes to money, stock, sign-in or permissions need a test that fails without the change.
- Never skip, weaken or delete a failing test to get a pass.

## Changes people can see

- Follow `docs/v2/2-design.pdf`. If a screen needs something it doesn't cover, agree on the design first.
- Take colours, fonts and spacing from the shared theme. Don't write colour codes inside a component.
- No gradients, glass panels, tinted photos, spaced-out capital labels or pop-ups on arrival.
- Include the loading, empty and error states.
- Check that the page works with only a keyboard and at 390 px wide.

## Database changes

- Add a new migration for every change. Never edit one that has been merged.
- Add first, remove later: old columns go in a later release, once nothing reads them.
- Back up production and get the owner's yes before running a migration there.

## Packages

- Add or upgrade packages in their own pull request, and say why each one is needed.
- Commit `package-lock.json` with `package.json`.
- `npm audit --audit-level=high` must pass.

## Releases

- v2 reaches `main` through one pull request, `chore: release v2.0.0`, after step 6 of the build plan.
- Tag the merge `v2.0.0` and add release notes to `docs/`.
- After that, use `v2.0.1` for repairs and `v2.1.0` for new features.
- If a release breaks the site, revert it first and investigate second.

## Settings the owner turns on once

In the repository's **Settings**, add a ruleset covering `main` and `v2`:

- Require a pull request before merging. Leave required approvals at 0, because GitHub doesn't let you approve pull requests opened from your own account.
- Require both checks listed above.
- Block force pushes and deletions.

Also turn on secret scanning with push protection.
