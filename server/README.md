# HoloCard live server

A Cloudflare Worker with a D1 database. It stores one encrypted blob per live card and lets only the card's owner replace it. It never receives the key that opens the blob.

| Request | What it does |
|---|---|
| `GET /v1/cards/:id?have=3` | the latest version, or `same` if that is version 3 |
| `PUT /v1/cards/:id` | create (`rev: 0`) or replace the version the owner last saw |
| `DELETE /v1/cards/:id` | take the card down for good |
| `POST /v1/changes` | which of up to 40 kept cards have changed |

Limits: 64,000 characters a card, 20 changes a minute per address, 1,000 new cards a day.

To deploy, import this repository in Cloudflare with `server` as the root directory, or run `npm install && npx wrangler deploy` here. The database and its table are created on first use. Then put the Worker's address in `.env.production` as `VITE_LIVE_SERVER`; without it the app offers fixed cards only.
