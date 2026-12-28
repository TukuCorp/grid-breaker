# Gridbreaker, hosted, with a shared leaderboard

One small Node service. It hands out the built game and keeps the top scores in Firestore. Made for the free tier of [Antigravity Apps](https://antigravity.google/docs/apps) (Google Cloud Run and Firestore).

| Request | Answer |
|---|---|
| `GET /` | The game, with the leaderboard switched on |
| `GET /v1/scores` | `{ top: [{ name, score }] }`, ten rows |
| `POST /v1/scores` with `{ player, name, score }` | `{ rank, best, top }` |

One row per player, best score kept. `player` is a random id made in the browser; only its hash is stored. A name has 2 to 12 letters or digits. Ten posts a minute per address.

**Limit:** the browser reports the score, so someone determined can post a made-up one. Delete bad rows or names in the `scores` collection of the Firestore console.

## Test

Needs Java, the Firebase CLI and Python with Playwright. Nothing here touches a real project.

```
npm ci
npm test       # the service against the Firestore emulator
npm run e2e    # the game in a browser, phone and desktop
```

## Deploy

Needs a personal Google account on AI Pro or Ultra. Work accounts are refused.

1. Open a **Remote** conversation in Antigravity, or run `agy --remote-agent`, with this repo.
2. Paste:

   > Deploy the existing Node service in `services/scores` of github.com/TukuCorp/grid-breaker to Cloud Run on the free Starter Tier. Do not rewrite it. In that folder run `npm ci --omit=dev` and `npm run bundle`, then deploy the folder with `node_modules` and `public` included (check `.gcloudignore`). Start command: `node server.js`. Allow public access without sign-in. Create a Firestore database in Native mode; if it is not named `(default)`, set `FIRESTORE_DATABASE` to its name. Deploy `firestore.rules` as it is. The service's own identity needs read and write access to Firestore. Maximum one instance. Then show me the address and the answer of `GET /v1/scores`.

3. Connect Google Cloud and accept the terms when it asks.
4. Check: `curl https://<address>/v1/scores` answers `{"top":[]}`.
5. For the same board on GitHub Pages, put the address in `GB.SCORES_URL` in `games/energy-pilot/src/config.js`, without a slash at the end, and run `python games/energy-pilot/build.py`.
