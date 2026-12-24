# Lotto Numbers

A lightweight web application that suggests one EuroJackpot ticket (5 main numbers from 1–50 and 2 Euro numbers from 1–12) per click. It rotates through a uniform random quick pick and five lightweight history-based heuristics using a bundled historical draw archive, without implying any predictive advantage.

![App preview](./public/github-preview.webp)

## Usage

1. Clone the repository.
2. Install dependencies with `npm ci` (or `npm install`).
3. Start the dev server with `npm run dev` and open `http://localhost:5173`.
4. Run `npm run build` to type-check and build the production bundle in `dist/`.
5. Run `npm test` (or `npm run coverage`), `npm run lint`, and `npm run typecheck` to verify changes.

### Refreshing Historical Data

The web app runs entirely offline using the statically bundled `eurojackpot_data.json`. To incrementally fetch newer draws into `eurojackpot_data.csv` and `eurojackpot_data.json`:

```bash
pip install -r requirements.txt
python pastResults.py
```

Pass `--full` to re-fetch the entire archive from `2012-03-23`. Note that official lottery archives may be subject to operator Terms of Use and database rights.

## How Tickets Are Generated

- Generates one valid 5+2 EuroJackpot ticket per click using Web Crypto (`crypto.getRandomValues`) with rejection sampling (no `Math.random()` and no modulo bias).
- Rotates through six methods per cycle (shuffled in memory per session; no `localStorage` or clock dependency):
  - **Uniform random quick pick** (full uniform support across all 139,838,160 combinations)
  - **Mix of common and mid-range**
  - **Looks like a typical draw**
  - **Favours numbers drawn often**
  - **Favours numbers not drawn lately**
  - **Weighted by past draws**
- Computes Euro-number frequencies strictly from the modern 2-of-12 rule era (starting `2022-03-25`) so Euro numbers 11 and 12 are not penalized by older 2-of-8 and 2-of-10 draws.
- Avoids repeating identical tickets or sharing more than 2 main numbers across the last 20 tickets in a session.
- **Odds & prize-sharing notice:** Every valid EuroJackpot line has exact jackpot odds of **1 in 139,838,160** (overall any-prize odds: ~1 in 31.83). History-weighted methods do not improve winning odds; they skew ticket selections away from uniform and increase co-winner prize-sharing risk among users of the same dataset.

## Tooling & Dependencies

- **Runtime:** [Preact](https://preactjs.com/) (`preact`)
- **Build & QA:** [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [Sass](https://sass-lang.com/), [Vitest](https://vitest.dev/) + `@vitest/coverage-v8`, [ESLint](https://eslint.org/) + `typescript-eslint`, [Prettier](https://prettier.io/), [Husky](https://typicode.github.io/husky/), and [lint-staged](https://github.com/lint-staged/lint-staged)
- **Data script:** Python 3.10+ with `requests` and `tzdata` (see `requirements.txt`)

## License

This repository is licensed under the [MIT License](./LICENSE).
