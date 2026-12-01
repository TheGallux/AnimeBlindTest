# 🎵 Anime Opening Blind Test

A private multiplayer anime opening quiz where you and your friends compete to identify anime franchises from their opening themes.

Built with React, TypeScript, Node.js, Express and Socket.IO, using the [AnimeThemes API](https://animethemes.moe/) for music data.

## ✨ Features

- **Private multiplayer rooms** — Create a room and invite friends using a room code.
- **No registration required** — Players join with a username.
- **Two game modes:**
  - **First to guess:** The first player to guess correctly wins the round.
  - **Everyone guesses:** All players can submit guesses and earn points.
- **Customizable games:**
  - Number of rounds.
  - Music excerpt duration.
  - Time to think.
  - Maximum guesses per player.
- **Anime franchise selection** — Configure which anime franchises are eligible.
- **Random opening selection** — Franchises are selected randomly, avoiding repeats until the available pool has been used.
- **Audio controls** — Adjust volume and replay the current opening.
- **Autocomplete** — Get suggestions while typing your answer.
- **Reconnection support** — Players can reconnect after a temporary disconnection.
- **Live leaderboard** — Track scores throughout the game.
- **Play again** — Start another game in the same room.
- **Local settings** — Player preferences are saved in the browser.

## 🛠️ Tech Stack

### Frontend
- React
- TypeScript
- Vite
- Socket.IO Client

### Backend
- Node.js
- Express
- TypeScript
- Socket.IO

### Data
- [AnimeThemes API](https://animethemes.moe/)
- AnimeThemes GraphQL API

## 📋 Requirements

- Node.js 18 or newer.
- npm.
- Git (optional).

## 🚀 Installation

Clone the repository:

```bash
git clone TheGallux/AnimeBlindTest
cd AnimeBlindTest
```

Install dependencies:

```bash
npm install
```

Install frontend dependencies:

```bash
cd client
npm install
```

Install backend dependencies:

```bash
cd ../server
npm install
```

## ⚙️ Configuration

Anime selection is configured locally.

Edit the configuration file in the project to specify which anime franchises are available.

Each franchise can contain:
- Alternative names.
- AnimeThemes slugs corresponding to its different seasons or adaptations.

Example:

```json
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
```

The application uses this configuration to determine which franchises can appear in a game.

## ▶️ Running the Application

Start the backend:

```bash
cd server
npm run dev
```

In another terminal, start the frontend:

```bash
cd client
npm run dev
```

Open the application:

```text
http://localhost:5173
```

The backend runs on port `3001`, while Vite serves the frontend on port `5173`.

## 🌍 Playing With Friends (Cloudflare Tunnel)

The application can be shared over the internet without opening ports on your router.

Install [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

```bash
cloudflared tunnel --url http://localhost:5173
```

Cloudflare will generate a public URL similar to:

```text
https://example.trycloudflare.com
```

Share this URL with your friends.

**Important:** Quick Tunnels generate a temporary URL. The URL may change when the tunnel restarts.

Anyone who obtains the URL may be able to access the application. Do not treat a room code as a security boundary.

## 🎮 How to Play

1. Open the website.
2. Enter a username.
3. Create a room or join an existing room using its code.
4. The host configures the game settings.
5. The host starts the game.
6. Listen to the opening and guess the anime franchise.
7. Earn points by answering correctly.
8. Check the leaderboard when the game ends.

Only the host can control certain game actions, including starting rounds and managing the game.

## 📁 Project Structure

```text
.
├── client/
│   ├── src/
│   │   ├── App.tsx
│   │   └── ...
│   ├── package.json
│   └── vite.config.ts
│
├── server/
│   ├── src/
│   │   └── index.ts
│   └── package.json
│
├── config/
│   └── ...
│
└── README.md
```

## 🔌 AnimeThemes API

The application retrieves anime opening information through the AnimeThemes GraphQL API:

```text
https://graphql.animethemes.moe/
```

The API provides:
- Anime titles.
- Opening theme names.
- Song information.
- Audio/video source URLs.

The application uses the available media sources for audio playback.

Media availability depends on the AnimeThemes service and its hosting infrastructure.

## ⚠️ Notes

- This project is intended for private use with friends.
- No user registration is required.
- Player settings are stored locally in the browser.
- The backend manages rooms, players, game state and scoring.
- Audio availability depends on external AnimeThemes servers.
- This project is not affiliated with AnimeThemes or the anime publishers.
