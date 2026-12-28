# 🎵 Anime Opening Blind Test

A private, multiplayer anime opening quiz for playing with friends. Create a room, invite other players, listen to anime openings, and compete to identify the anime behind each theme.

The application uses a React + TypeScript frontend and a Node.js + Express + Socket.IO backend. Anime and opening-theme information is retrieved from the [AnimeThemes GraphQL API](https://graphql.animethemes.moe/).

## Features

- **Private multiplayer rooms** — Create a room and let friends join with its room code.
- **Configurable anime pool** — Choose which anime franchises are eligible for a game.
- **Random opening selection** — Openings are selected from the configured anime pool.
- **Audio controls** — Control playback volume and replay the current opening.
- **Answer suggestions** — Autocomplete helps players find the answer they want to submit.
- **Live scores and leaderboard** — Follow player scores during the game.
- **Reconnection support** — Players can reconnect after a temporary disconnection.
- **Play again** — Start another game in the same room.
- **Local player settings** — Player preferences are stored in the browser.

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | React 18, TypeScript, Vite |
| Realtime communication | Socket.IO |
| Backend | Node.js, Express, TypeScript |
| Anime and theme data | AnimeThemes GraphQL API |
| Containerization | Docker, Docker Compose |
| Audio processing | FFmpeg |

## Requirements

For local development:

- Node.js 18 or newer
- npm

For the Docker launcher and public tunnel:

- Docker Engine
- Docker Compose plugin (`docker compose`)
- `cloudflared` (Cloudflare Tunnel)
- `curl`

Python 3 and `curl` are also needed to use the optional anime configuration helper (`config/add_anime.py`).

## Getting started

### 1. Get the project

```bash
git clone https://github.com/TheGallux/AnimeBlindTest.git
cd AnimeBlindTest
```

### 2. Install dependencies

The root `package.json` defines npm workspaces for the frontend and backend, so install dependencies once from the project root:

```bash
npm install
```

### 3. Start the development servers

```bash
npm run dev
```

This starts both services:

- Frontend (Vite): http://localhost:5173
- Backend (Express): http://localhost:3001

Open the frontend URL in your browser. Keep the terminal running while you play.

You can also start each service separately:

```bash
# Terminal 1 — backend
npm run dev --workspace=server

# Terminal 2 — frontend
npm run dev --workspace=client
```

## Configuration

The anime pool is configured in:

```text
config/anime-list.json
```

The configuration controls which anime franchises can be selected for a game. Anime entries can group multiple AnimeThemes slugs under one franchise and define alternative names that players may use when answering.

A simplified example:

```json
{
  "selection": {
    "strategy": "uniform_anime",
    "openingStrategy": "random"
  },
  "anime": [
    {
      "Attack on Titan": {
        "alternative_names": [
          "Shingeki no Kyojin",
          "AoT"
        ],
        "slugs": [
          "shingeki_no_kyojin",
          "shingeki_no_kyojin_season_2"
        ]
      }
    }
  ]
}
```

Keep the existing configuration structure when editing your own list. The example above is illustrative; the repository's `config/anime-list.json` is the authoritative starting point.

### Add anime with the helper script

The optional interactive helper searches AnimeThemes and adds selected anime slugs and alternative titles to the configuration file:

```bash
python3 config/add_anime.py
```

The helper requires `curl` and access to the AnimeThemes GraphQL API. It updates `config/anime-list.json` and avoids adding duplicate slugs or alternative names.

## Docker

### Production mode

Build and start the application:

```bash
docker compose up -d --build
```

The application is exposed on:

```text
http://localhost:3001
```

Useful commands:

```bash
# Follow application logs
docker compose logs -f

# Stop and remove containers
docker compose down
```

The Compose configuration mounts `./config` and `./data` into the container. This keeps your anime configuration editable on the host and preserves the AnimeThemes cache across container rebuilds and restarts.

### Development mode

The development Compose override starts the backend with TypeScript watch mode and the frontend with Vite hot reload:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

The development frontend is available at http://localhost:5173.

## Share a game over the internet

The project includes `launch.sh`, which starts the Docker services and creates a temporary public URL using Cloudflare Tunnel.

Production mode:

```bash
./launch.sh
```

Development mode:

```bash
./launch.sh dev
```

The script checks that Docker, Docker Compose, `cloudflared`, and `curl` are available, waits for the application to become healthy, then starts the tunnel. Press `Ctrl+C` to stop the tunnel and containers.

In production mode, the tunnel points to the backend on port `3001`. In development mode, it points to the Vite frontend on port `5173`.

Cloudflare Quick Tunnel URLs are temporary and may change when the script is restarted. Anyone who has the public URL may be able to access the application; do not treat a room code as a security boundary.

## Project structure

```text
.
├── docker-compose.dev.yml   # Development Compose overrides
├── docker-compose.yml       # Production Compose configuration
├── Dockerfile               # Container image definition
├── launch.sh                # Docker + Cloudflare Tunnel launcher
├── package.json             # Root npm workspace and scripts
├── package-lock.json
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx           # Main React application
│       ├── main.tsx          # Frontend entry point
│       └── style.css
├── server/
│   ├── package.json
│   └── src/
│       └── index.ts          # Express and Socket.IO server
├── config/
│   ├── add_anime.py          # Interactive AnimeThemes configuration helper
│   └── anime-list.json       # Configured anime pool
└── data/
    └── animethemes-cache.json
```

## Scripts

Run these commands from the repository root unless noted otherwise.

| Command | Description |
| --- | --- |
| `npm install` | Install dependencies for the npm workspaces |
| `npm run dev` | Start frontend and backend in development mode |
| `npm run build` | Build the frontend and compile the backend |
| `npm start` | Start the compiled backend |
| `./launch.sh` | Start Docker production mode and a Cloudflare Quick Tunnel |
| `./launch.sh dev` | Start Docker development mode and a Cloudflare Quick Tunnel |
| `python3 config/add_anime.py` | Search for and add anime to the configuration |

After building, the backend starts from `server/dist/index.js`. The production Docker image builds the frontend and serves the application through the backend container.

## AnimeThemes API and media

Anime metadata and opening-theme information come from the AnimeThemes GraphQL API:

```text
https://graphql.animethemes.moe/
```

The application relies on the availability of AnimeThemes and its media hosts for theme information and playback. If the external service or a media source is unavailable, some anime entries or audio may not load as expected.

## Notes

- This project is intended for private games with friends.
- No user registration is required.
- Player preferences are stored locally in the browser.
- The backend manages rooms, players, game state, and scoring.
- The AnimeThemes service and anime rights holders are independent of this project.
- This project is not affiliated with AnimeThemes or any anime publisher.

## License

Copyright (C) 2026 Clément CHOLLET

This project is open source and can be self-hosted by anyone under the terms of the GNU Affero General Public License v3.0.

However, independently hosted instances are not operated or controlled by the original developer.

If you play on a third-party instance, its operator is responsible for its data collection, storage, processing, and privacy practices.

Do not assume that third-party instances follow the same privacy practices as the original instance. Always check who operates the service before sharing personal information.
