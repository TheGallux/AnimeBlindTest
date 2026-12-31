# 🎵 Anime Opening Blind Test

A private, multiplayer anime opening quiz for playing with friends. Create a room, invite other players, listen to anime openings, and compete to identify the anime behind each theme.

The application uses a React + TypeScript frontend and a Node.js + Express + Socket.IO backend. Anime and opening-theme information is retrieved from the [AnimeThemes GraphQL API](https://graphql.animethemes.moe/). Audio clips are cut with FFmpeg and cached on disk.

## Features

**Rooms and players**

- **Private multiplayer rooms** — Create a room and let up to 12 friends join with its 6-character room code (random, and without look-alike characters such as `0`/`O` or `1`/`I`).
- **Host tools** — The host can change the game settings from the lobby without recreating the room, and can remove players.
- **Reconnection support** — Players can reconnect after a temporary disconnection or a page reload.
- **Automatic cleanup** — Rooms are closed after 5 minutes with nobody connected, or after 2 hours without activity.
- **Play again** — Start another game in the same room.
- **Invite links** — /invite/<code\> opens the app with the room code filled in.

**Gameplay**

- **Two game modes** — *First to guess* ends the round at the first correct answer; *Everyone guesses* lets every player score before time runs out.
- **Typo-tolerant answers** — Alternative names are accepted, and small typos or swapped letters are forgiven. The tolerance grows with the length of the title, and a guess that exactly names a different franchise is never accepted.
- **Answer suggestions** — Autocomplete finds titles by prefix, by the start of each word, or approximately, and also searches alternative names.
- **Random start point (optional)** — Excerpts can start at a random moment of the opening instead of the beginning.
- **Speed points (optional)** — A correct answer is worth the excerpt length in points, minus one per elapsed second, with a minimum of 1.
- **Hints (optional)** — After a delay, the title appears as blanks (`ONE PIECE` becomes `___ _____`), then a random letter is revealed at a regular interval. At most 60% of the letters are ever shown.
- **Live scores and leaderboard** — Follow player scores during the game and see the final ranking at the end.
- **Audio controls** — Adjust the volume, and let the host replay the excerpt or skip a round.

**Under the hood**

- **Preloading** — The next openings are prepared in advance and downloaded by every player before the round starts. The host cannot launch a round until all connected players are ready.
- **Audio cache** — Each opening is extracted once and stored locally, so later clips are cut instantly from disk.
- **Mobile-friendly layout** — The interface adapts to phones and small screens.
- **Local player settings** — Player preferences are stored in the browser.

## Game settings

| Setting | Values |
| --- | --- |
| Game mode | First to guess, Everyone guesses |
| Number of rounds | 5 to 50 |
| Excerpt duration | 0.5 to 60 seconds |
| Reflection time | 10 to 60 seconds |
| Maximum guesses per player | Unlimited, or 1 to 20 |
| Random start point | On / off |
| Speed points | On / off |
| Hints | On / off, with the delay before the first hint (3 to 30 s) and the interval between letters (1 to 10 s) |

The host chooses these when creating the room and can change them again in the lobby (for example after clicking *Play again*).

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | React 18, TypeScript, Vite |
| Realtime communication | Socket.IO |
| Backend | Node.js, Express, TypeScript |
| Anime and theme data | AnimeThemes GraphQL API |
| Audio processing | FFmpeg |
| Tests | Vitest |
| Containerization | Docker, Docker Compose |

## Requirements

For local development:

- Node.js 20.12 or newer (the Docker image uses Node 22)
- npm
- FFmpeg with MP3 support (`libmp3lame`), available on your `PATH`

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

The first time an opening is played, the server downloads and extracts its audio, so the first rounds of a fresh install are slower. See [Audio cache](#audio-cache).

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

**How openings are picked:** every franchise appears once before any franchise repeats, the same franchise never comes up twice in a row, and the opening is chosen randomly among the franchise's openings. The `selection` block is currently not used by the game logic.

**How answers are matched:** a guess is correct when it matches the franchise name or one of its alternative names, ignoring case, spaces and punctuation. Names of 5 to 8 letters tolerate 1 typo, 9 to 15 letters tolerate 2, and longer names tolerate 3. Names of 4 letters or fewer must be exact, so give short abbreviations as alternative names.

### Add anime with the helper script

The optional interactive helper searches AnimeThemes and adds selected anime slugs and alternative titles to the configuration file:

```bash
python3 config/add_anime.py
```

The helper requires `curl` and access to the AnimeThemes GraphQL API. It updates `config/anime-list.json` and avoids adding duplicate slugs or alternative names.

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | Port of the backend |
| `AUDIO_CACHE_DIR` | `data/audio` | Where extracted opening audio is stored |
| `AUDIO_CACHE_MAX_MB` | `2000` | Size limit of the audio cache |
| `NODE_ENV` | `production` in Docker | When set to `development`, the backend no longer serves the built frontend |
| `API_TARGET` | `http://localhost:3001` | Backend address used by the Vite proxy (set automatically in the Docker development setup) |

## Audio cache

To keep rounds fast and to avoid repeatedly contacting the media host:

1. The first time an opening is needed, the server downloads it once and extracts the whole audio track as a 128 kbps MP3 (about 1.5 MB) into `data/audio/`.
2. Every clip after that is cut from the local file. Random start points use the real length of the track.
3. When the cache grows beyond `AUDIO_CACHE_MAX_MB`, the least recently used files are removed first.

The next three openings are prepared while the current round is being played, and every player downloads them before the host can launch the round. A disconnected player does not block the game.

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

The backend serves the built frontend, so a single port is enough. Useful commands:

```bash
# Follow application logs
docker compose logs -f

# Stop and remove containers
docker compose down
```

The Compose configuration mounts `./config` and `./data` into the container. This keeps your anime configuration editable on the host and preserves the AnimeThemes cache and the audio cache across container rebuilds and restarts. After editing `config/anime-list.json`, run `docker compose restart`.

### Development mode

The development Compose override starts the backend with TypeScript watch mode and the frontend with Vite hot reload:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

The development frontend is available at http://localhost:5173. In this mode, http://localhost:3001 only serves the API and sockets, so always use the port 5173 page while developing. Each time the backend restarts after a code change, all rooms are lost because they live in memory.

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

`NODE_ENV=dev ./launch.sh` also selects development mode. The script checks that Docker, Docker Compose, `cloudflared`, and `curl` are available, waits for the application to become healthy, then starts the tunnel. Press `Ctrl+C` to stop the tunnel and containers.

In production mode, the tunnel points to the backend on port `3001`. In development mode, it points to the Vite frontend on port `5173`.

Cloudflare Quick Tunnel URLs are temporary and may change when the script is restarted. Anyone who has the public URL may be able to access the application; do not treat a room code as a security boundary.

## Tests

```bash
npm test --workspace=server
```

The tests cover answer matching and typo tolerance, autocomplete, speed points, settings validation, room codes, franchise selection, hints, and the audio cache. The audio cache tests run a real FFmpeg against a small local file and are skipped automatically when FFmpeg is not installed.

The testable logic lives in `server/src/logic.ts` and the audio cache in `server/src/media.ts`; `server/src/index.ts` only wires them to the server and sockets.

## Project structure

```text
.
├── docker-compose.dev.yml    # Development Compose overrides
├── docker-compose.yml        # Production Compose configuration
├── Dockerfile                # Container image definition (includes FFmpeg)
├── .dockerignore
├── .gitignore
├── launch.sh                 # Docker + Cloudflare Tunnel launcher
├── LICENSE
├── package.json              # Root npm workspace and scripts
├── package-lock.json
├── README.md
├── client/
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx           # Main React application
│       ├── main.tsx          # Frontend entry point
│       └── style.css
├── config/
│   ├── add_anime.py          # Interactive AnimeThemes configuration helper
│   └── anime-list.json       # Configured anime pool
├── data/
│   ├── animethemes-cache.json  # Cached AnimeThemes metadata
│   └── audio/                  # Cached opening audio (generated)
└── server/
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── index.ts          # Express and Socket.IO server
        ├── logic.ts          # Answer matching, scoring, hints, settings, room codes
        ├── logic.test.ts
        ├── media.ts          # Audio extraction, cache and clip cutting
        └── media.test.ts
```

## Scripts

Run these commands from the repository root unless noted otherwise.

| Command | Description |
| --- | --- |
| `npm install` | Install dependencies for the npm workspaces |
| `npm run dev` | Start frontend and backend in development mode |
| `npm run build` | Build the frontend and compile the backend |
| `npm start` | Start the compiled backend |
| `npm test --workspace=server` | Run the unit tests |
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

## Troubleshooting

- **The server logs `AnimeThemes HTTP 403`.** The API sits behind Cloudflare bot protection, which can refuse requests that do not look like a regular client. Keep a backup of `data/animethemes-cache.json`: anime already in that file are loaded from disk and need no request, so the app keeps working while the API is unreachable.
- **The first rounds are slow.** The audio cache is empty, and each opening is downloaded once. They are instant afterwards.
- **Changes to the frontend do not show up in development.** Make sure you opened the Vite page (port 5173, or the tunnel URL of a `./launch.sh dev` run), not port 3001.
- **Nothing plays at the start of a round.** Browsers block audio until you interact with the page. A *Play opening* button appears in that case.
- **`npm test` fails with a `node:crypto` error.** Your Node.js version is too old for Vitest. Use Node.js 20.12 or newer.

## Notes

- This project is intended for private games with friends.
- No user registration is required.
- Player preferences are stored locally in the browser.
- The backend manages rooms, players, game state, hints, and scoring.
- The AnimeThemes service and anime rights holders are independent of this project.
- This project is not affiliated with AnimeThemes or any anime publisher.

## License

Copyright (C) 2026 Clément CHOLLET

This project is open source and can be self-hosted by anyone under the terms of the GNU Affero General Public License v3.0. See the [LICENSE](LICENSE) file for the full text. A link to the source code is shown in the footer of the application.

However, independently hosted instances are not operated or controlled by the original developer.

If you play on a third-party instance, its operator is responsible for its data collection, storage, processing, and privacy practices.

Do not assume that third-party instances follow the same privacy practices as the original instance. Always check who operates the service before sharing personal information.
