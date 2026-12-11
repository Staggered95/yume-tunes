<div align="center">

<img src="assets/logo.png" alt="YumeTunes Logo" width="120" style="margin-bottom: 10px;" />

# YumeTunes

**Your Personal Anime Music Sanctuary**

[![Website](https://img.shields.io/website?url=https%3A%2F%2Fyumetunes.duckdns.org&up_message=online&up_color=success&down_message=offline&down_color=red&label=YumeTunes)](https://yumetunes.duckdns.org)
[![React](https://img.shields.io/badge/React-18.x-61DAFB?logo=react&logoColor=white)](#)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?logo=nodedotjs&logoColor=white)](#)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15.x-4169E1?logo=postgresql&logoColor=white)](#)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle-ORM-C5F74F?logo=drizzle&logoColor=black)](#)
[![Docker](https://img.shields.io/badge/Docker-Alpine-2496ED?logo=docker&logoColor=white)](#)

*Listen to iconic OSTs, sync multi-language lyrics, and vibe with the community.*<br>
**[Explore the Live App](https://yumetunes.duckdns.org)**

<br>

<img src="assets/carousal.png" alt="YumeTunes Hero Carousel" width="100%" style="border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.2);"/>

</div>

---

## ✨ Features & Architecture

YumeTunes is a modular, responsive, full-stack PERN application built with Drizzle ORM, an automated anime music ingestion pipeline, and production-ready Docker DevOps.

### 🤖 Telemetry & Smart Discovery
YumeTunes doesn't just play music; it learns what you love.
* **Intelligent Recommendations:** A Node.js backend engine analyzes user telemetry (listening history, skip rates, and playback duration) via scheduled `node-cron` jobs to serve customized daily recommendations.
* **Continue Listening:** Instantly pick up where you left off with a dynamically generated feed based on your most recent active sessions.

<div align="center">
  <img src="assets/continue-recommended.png" alt="Smart Recommendations and Continue Listening Feed" width="100%" style="border-radius: 8px; margin-top: 10px;"/>
</div>

### 🎧 The Playback Engine
* **Modular Audio System:** Three distinct player views powered by a global React Playback Context (Utility Player, Bottom Player, and Fullscreen Theater Mode).
* **True Shuffle:** Custom implementation of the **Fisher-Yates algorithm** for completely unbiased, mathematical queue shuffling.
* **Optimized Rendering:** Built using heavily memoized React Hooks and Contexts to prevent audio stuttering and unnecessary DOM re-renders during playback.

<div align="center">
  <img src="assets/-with-lyrics.png" alt="Desktop Player with Lyrics" width="65%" style="border-radius: 8px;"/>
  <img src="assets/lyrics-in-player-sm.jpg" alt="Mobile Player with Lyrics" width="30%" style="border-radius: 8px; margin-left: 2%;"/>
</div>

### 🚀 Automated Ingestion Pipeline (v3.0)
* **AnimeThemes.moe GraphQL Integration:** Unified franchise and anime search (`animePagination` + `seriesPagination`) that pulls accurate season metadata, release years, formats, multi-artist credits (including character voice credits), and high-res covers.
* **Smart Audio Sourcing & Queue:** Scores YouTube candidates via `yt-dlp` against official durations and metadata, with an Admin Panel approval queue (`--queue`) and direct CLI ingestion.
* **Automated Synced Lyrics:** Fetches time-synced `.lrc` files from **LRCLIB** during ingestion.
* **Cloudinary Auto-Routing:** Automatically optimizes uploaded covers to WebP and routes assets to `covers` (production) or `dev_covers` (development).

### ⚙️ Content Management System (CMS)
* **Catalog & Multi-Artist Management:** Full relational management for Animes, Artists (with `song_artists` join support and character credits), and Songs, including stale-entity filtering.
* **Server-Side Audio Trimmer:** Built-in canvas waveform trimmer powered by **FFmpeg** inside the API container—supports silence auto-detection, 0.5s fade-in/out, and optional automatic LRC timestamp shifting.
* **Multi-Language Lyrics Studio:** Dedicated editor for **Japanese**, **Romaji**, and **English** `.lrc` tracks with live tap-to-sync, keyboard shortcuts, and a `±ms`/`±s` bulk timestamp shifter.

<div align="center">
  <img src="assets/admin-page.png" alt="Admin Dashboard Desktop" width="65%" style="border-radius: 8px;"/>
  <img src="assets/admin-sm.jpg" alt="Admin Dashboard Mobile" width="30%" style="border-radius: 8px; margin-left: 2%;"/>
</div>
<br>
<div align="center">
  <img src="assets/admin-add-times-lyrics.png" alt="Timed Lyrics Editor" width="49%" style="border-radius: 8px;"/>
  <img src="assets/add-song.png" alt="Add Song Interface" width="49%" style="border-radius: 8px;"/>
</div>

### 🎨 Dynamic UI & Personalization
* **Mobile-First Responsive Design:** Flawlessly scales across desktop, tablet, and mobile devices with dedicated bottom navigation and responsive modals.
* **Multi-Theme Engine:** 10+ dynamically injected themes featuring 5 color palettes with Light and Dark variants, managed via `ThemeContext` and CSS variables.
* **Interactive Library:** Curate Liked Songs, manage custom Playlists, and view chronological Listening History.
* **Smart Image Cropping:** Integrated React Cropper piped into **Cloudinary** for on-the-fly CDN compression.

<div align="center">
  <img src="assets/user-page.png" alt="Custom User Profile Page" width="49%" style="border-radius: 8px;"/>
  <img src="assets/library.png" alt="User Library and Playlists" width="49%" style="border-radius: 8px;"/>
</div>
<br>
<div align="center">
  <img src="assets/usermenu-sm.jpg" alt="Mobile User Menu" width="31%" style="border-radius: 8px;"/>
  <img src="assets/userprofile-sm.jpg" alt="Mobile Profile" width="31%" style="border-radius: 8px; margin: 0 2%;"/>
  <img src="assets/settings-sm.jpg" alt="Mobile Settings" width="31%" style="border-radius: 8px;"/>
</div>

### 🛡️ Security & Auth
* **Dual-Token Architecture:** JWT authentication utilizing short-lived Access Tokens alongside long-lived, HttpOnly Refresh Tokens.
* **Silent Token Rotation:** Global Axios Interceptors automatically catch `401 Unauthorized` responses, refresh the access token in the background, and retry seamlessly.
* **Role-Based Access Control (RBAC):** Strict middleware separating `User`, `Moderator`, and `Admin` tiers, plus API-key protection for ingestion endpoints.

### 📊 Admin Analytics
A data visualization suite giving administrators a bird's-eye view of platform health, user registration velocity, and global listening telemetry.

<div align="center">
  <img src="assets/analytics.png" alt="Analytics and Telemetry Dashboard" width="100%" style="border-radius: 8px;"/>
</div>

---

## 💻 Ingestion CLI & Maintenance Scripts

### Setup & Environment
Requires `INGEST_LOCAL_API_KEY` (for `--local`) or `INGEST_PROD_API_KEY` (for `--prod`) exported in your shell environment.

```bash
# First-time setup (creates scripts/.venv and installs yt-dlp)
./scripts/ingest.sh --setup

# Upgrade yt-dlp inside scripts/.venv
./scripts/ingest.sh --update-ytdlp

# Verify binaries, .env config, and API auth
./scripts/ingest.sh --check

```

### Ingestion CLI Reference

```text
Usage:
  ./scripts/ingest.sh [options]

Options:
  --anime <query>    Start interactive mode with an initial anime search
  --batch <file>     Non-interactive batch ingest from a newline-separated file
  --dry-run          Search + LRCLIB + YouTube scoring only (no download/upload)
  --prod             Target production API
  --local            Target local API
  --url <url>        Target a custom API base URL
  --check            Verify binaries, .env config, and API auth, then exit
  --queue            Process your approved queue from the Admin Panel
  -v, --verbose      Print top YouTube candidates and scoring reasons
  -h, --help         Show this help message

```

### Entity Metadata Backfill

Backfill missing covers and AnimeThemes metadata for legacy database records:

```bash
# Dry-run preview (inside Docker)
docker compose exec api node scripts/backfillEntities.js --dry-run --limit=10

# Live run (supports --only=animes or --only=artists)
docker compose exec api node scripts/backfillEntities.js

```

---

## 🛠️ Technology Stack

| Category | Technologies |
| --- | --- |
| **Frontend** | React, Vite, Tailwind CSS, Context API |
| **Backend** | Node.js 22, Express.js, Drizzle ORM, FFmpeg |
| **Database** | PostgreSQL 15 |
| **Ingestion & Metadata** | AnimeThemes.moe GraphQL API, LRCLIB API, yt-dlp |
| **Network/API** | Axios (Global Interceptors for Auth/Token Refresh) |
| **Media Hosting** | Cloudinary CDN (On-the-fly WebP optimization) |
| **DevOps & Cloud** | Docker (Alpine), Microsoft Azure VM, Nginx, DuckDNS, GitHub Actions |
| **Security** | Let's Encrypt (Certbot HTTPS), CORS, JWT Dual-Token, RBAC |

---

## 🚀 DevOps & CI/CD Pipeline

1. **Dockerized Environment:** Runs on lightweight **Alpine Linux Docker images** (with `ffmpeg` bundled in the API image), orchestrated via `docker-compose.yml`.
2. **Nginx Reverse Proxy:** Routes API traffic to the Node backend while serving and caching frontend assets over HTTPS.
3. **Automated CI/CD:** Powered by **GitHub Actions**—pushes to `main` deploy directly to the Azure VM via SSH and rebuild containers.
4. **Memory Management:** Configured with Linux Swap Files for stable builds on compact cloud instances.

---

## 🙏 Credits & Acknowledgments

* **[AnimeThemes.moe](https://animethemes.moe/)** — GraphQL API powering anime franchise search, theme metadata, artist credits, and cover art.
* **[LRCLIB](https://lrclib.net/)** — Open-source synced lyrics database powering automated `.lrc` fetching.

---

