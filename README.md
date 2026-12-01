# Anime Blind Test

A private, no-registration multiplayer anime-opening quiz. React + TypeScript frontend, Express + Socket.IO server.

## Requirements
- Node.js 20+
- npm

## Run locally
```bash
npm install
npm run dev
```
Open http://localhost:5173 in multiple browser tabs to test multiplayer.

## Configure anime
Edit `config/anime-list.json`. Use AnimeThemes anime slugs. The server selects an eligible anime uniformly, then selects one of its openings uniformly. Anime without playable theme videos are skipped.

```json
{
  "selection": { "strategy": "uniform_anime", "openingStrategy": "random" },
  "anime": ["naruto", "bleach", "death-note"]
}
```

The API currently queries AnimeThemes' public JSON:API. Data is cached in memory by the server for the lifetime of the process. Review the provider's current API terms and media hosting policies before public deployment.

## Game rules
- Host creates a private room and shares its 6-character code.
- Players join with display names; no accounts.
- Host chooses mode, rounds, and excerpt duration.
- Host starts each round. No guesses are accepted between rounds.
- First-to-guess: first correct answer ends the round.
- Everyone-guesses: each player can score once; round ends when all connected players have guessed correctly or the timer expires.
- The host can replay the excerpt from the same start position. Replay does not extend the round timer.
- The server is authoritative for answers, points, and round state.

## Notes / limitations
- AnimeThemes media may be served as video files; browser playback support and cross-origin behavior depend on the provider's current media configuration.
- Browsers require a user gesture before autoplay with sound. Players should interact with the page before the first round.
- Rooms and scores are in memory. Restarting the server clears rooms.
- This is an MVP, not hardened for untrusted public traffic. Add persistent storage, rate limits, HTTPS, and deployment-specific origin configuration before wider release.
