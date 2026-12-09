<div align="center">
  <img width="270" alt="AstOrario Logo" src="https://github.com/user-attachments/assets/980d30e7-5ab8-4dce-b72f-90be1ba04a09"/>

  # AstOrario
</div>

AstOrario is an independent, mobile-first Progressive Web App for checking bus schedules, reachable destinations, and intermediate stops across the Azienda Siciliana Trasporti (AST) network in Sicily.

## How it works

The interface is built around a single search card with a light frosted-glass look optimized for smartphone screens. Picking a departure stop loads the valid reachable destinations for that route, and the icon button overlapping the two fields lets you invert the trip while checking whether the return connection exists.

Once results are loaded for a given date, tapping any departure card expands it in place to show the arrival time, total trip duration, and the full list of intermediate stops. Routes are not bookmarked automatically on every search: a toggle above the results lets you manually save favorite routes in browser storage for one-tap lookup of today's departures.

AstOrario also ships as an installable PWA with app-shell caching through `public/sw.js`, an install prompt (including iOS Safari instructions), and an offline banner when connectivity drops.

## Architecture

The frontend uses vanilla JavaScript and Tailwind CSS v4 (`src/input.css` compiled to `public/css/style.css`). City lists are cached locally in the browser to keep autocomplete responsive.

The backend is a Node.js and Express v5 server (`server.js`) that queries the AST ASP.NET WebForms portal over plain HTTP with `axios` and persistent connections, without needing a headless browser. Responses and ASP.NET session cookies are cached in memory via `node-cache` with in-flight request deduplication, alongside Helmet security headers and IP rate limiting (100 requests per 15 minutes).

## Local setup and deployment

With Node.js 20 or newer installed, install dependencies, build the stylesheet, and start the server on port 3000:

```bash
npm install
npm start
```

During development you can rebuild CSS separately with `npm run build` and launch the server directly with `npm run dev`. Optional environment variables are listed in `.env.example`: `PORT` (defaults to `3000`) and `ALLOWED_ORIGIN` for restricting CORS in production.

A `Dockerfile` based on `node:22-slim` is included to build the CSS, prune dev dependencies, and run `node server.js` with minimal memory usage. Optional PM2 scripts (`npm run start:prod` and `npm run stop:prod`) are also defined in `package.json`.

## Disclaimer

AstOrario is an independent, open-source project and is not affiliated with, endorsed by, or officially connected to Azienda Siciliana Trasporti (AST). Schedule data is provided for informational purposes only; always verify critical departures on official channels.
