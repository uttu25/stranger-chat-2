# StrangerChat (Cloudflare Workers + Durable Objects)

Anonymous 1-on-1 stranger chat powered by **Cloudflare Workers** and **SQLite-backed Durable Objects** (runs on Cloudflare's **Free Plan**).

## Features
- **Zero-Latency Geolocation:** Automatically detects the user's country via Cloudflare's `request.cf.country`.
- **Gender & Country Filters:** Users self-declare their gender (`Male` / `Female`) and filter matches by target gender (`Anyone` / `Male` / `Female`) and target country.
- **WebSocket Hibernation API:** Keeps idle WebSocket connections alive without burning through free-tier compute duration.
- **No Database Required:** Ephemeral, in-memory matchmaking and real-time message relay.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL (usually `http://localhost:8787`) in two separate browser tabs to test matching.

## Deploy to Cloudflare (Free Tier)

### Option 1: Deploy from GitHub (Cloudflare Dashboard)
1. Push this folder to a GitHub repository.
2. Go to the **Cloudflare Dashboard** → **Workers & Pages** → **Create** → **Import a repository**.
3. Select your GitHub repo and click **Deploy**. Cloudflare will automatically read `wrangler.jsonc` and give you a live `*.workers.dev` URL.

### Option 2: Deploy from Terminal
```bash
npm install
npx wrangler login
npm run deploy
```
