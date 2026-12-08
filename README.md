<div align="center">
  <img width="270" alt="AstOrario Logo" src="https://github.com/user-attachments/assets/980d30e7-5ab8-4dce-b72f-90be1ba04a09"/>

  # AstOrario
</div>

AstOrario is a mobile-optimized Progressive Web App (PWA) wrapper designed to check bus schedules, routes, and intermediate stops for the Azienda Siciliana Trasporti (AST) network in Sicily.

The project queries AST transit data in real time over lightweight HTTP requests, parses the schedule layout, and displays clean itineraries, intermediate stops, and chronological connection data.

---

## Features

* **Mobile-First Neo-Brutalist UI:** Responsive layout tailored for smartphones with skeleton loading placeholders during route searches.
* **Dynamic Autocomplete & Route Filtering:** Real-time filtering for departure stations and automatic loading of valid reachable destinations (`/api/destinations`).
* **Saved Routes (Bookmarks):** Searched routes are saved locally (`localStorage`) for one-tap lookup of today's departures, with bookmark toggle removal.
* **Itinerary Expansion:** Interactive breakdown of intermediate stops and transit times along a selected bus run, accelerated by ASP.NET session cookie reuse.
* **Installable PWA:** Includes Web App Manifest (`public/favicon/site.webmanifest`), Service Worker (`public/sw.js`) for app-shell caching, an in-app install prompt (with iOS Safari instructions), and an offline connectivity indicator.

---

## Tech Stack

### Frontend

* **HTML5:** Semantic structure with mobile/iOS PWA meta tags and regional SEO metadata.
* **Tailwind CSS v4.0:** Compiled utility-first styling (`src/input.css` → `public/css/style.css`) with custom theme tokens and brutalist shadows.
* **JavaScript (Vanilla):** Manages `localStorage` caching (cities and saved routes), autocomplete dropdowns, skeleton states, itinerary expansion, and PWA lifecycle/Service Worker registration.

### Backend

* **Node.js & Express v5:** Lightweight server exposing REST endpoints (`/api/cities`, `/api/destinations`, `/api/search`, `/api/details`) and serving static assets from `public/`.
* **Axios (Pure HTTP Scraping):** Queries the AST ASP.NET WebForms portal directly using `http.Agent` (`keepAlive`), cookie management, and lightweight HTML parsing—requiring no headless browser or Chromium binary.
* **Node-Cache & Deduplication:** In-memory caching (24h for cities/destinations, 10m for searches/details and ASP.NET session cookies) plus in-flight request deduplication.
* **Helmet & Express Rate Limit:** CSP/security headers (configured for PWA manifest and service worker scope) and API rate limiting (`100` requests per 15 minutes per IP).

### Infrastructure & DevOps

* **Docker:** Lightweight `node:22-slim` image with no browser dependencies, suitable for low-memory environments such as Render free tier.
* **GitHub Actions:** CI workflow validating dependency installation, Tailwind CSS compilation, and `server.js` syntax.
* **PM2:** Optional production process management scripts (`npm run start:prod` / `npm run stop:prod`).

---

## Local Development

Ensure you have Node.js (v20+) installed on your machine.

### 1. Installation

```bash
npm install
```

### 2. Styling Compilation

Compile Tailwind CSS v4 into `public/css/style.css`:

```bash
npm run build
```

### 3. Execution

Start the server on port `3000`:

```bash
npm run dev
```

Or build CSS and start in one command:

```bash
npm start
```

The application will be accessible at `http://localhost:3000`.

---

## Configuration & Deployment

Environment variables (documented in `.env.example`):

* `PORT` — HTTP port to bind (`3000` by default).
* `ALLOWED_ORIGIN` — Optional CORS origin restriction for production deployments.

The `Dockerfile` uses `node:22-slim`, compiles Tailwind CSS during the image build, prunes dev dependencies, exposes port `3000`, and runs `node server.js` with minimal RAM overhead.

---

## Disclaimer

This application is an entirely independent, open-source educational project. It is not affiliated, associated, authorized, endorsed by, or in any way officially connected with the Azienda Siciliana Trasporti (AST) or any of its subsidiaries. All transit data, route information, schedules, and corporate trademarks remain the exclusive property of their respective owners.
