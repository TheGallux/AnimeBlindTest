import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { randomUUID, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ============================================================
// TYPES
// ============================================================

type Mode = "first" | "everyone";
type Phase = "lobby" | "between" | "playing" | "finished";

type Player = {
    id: string;
    reconnectToken: string;
    socketId: string;
    name: string;
    score: number;
    connected: boolean;
    guessed: boolean;
    guessesUsed: number;
};

type Theme = {
    anime: string;
    animeSlug: string;
    franchise: string;
    title: string;
    artist: string;
    url: string;
    start: number;
    imageUrl: string | null;
};

type AnimeData = {
    name: string;
    themes: Theme[];
    imageUrl: string | null;
};

type AnimeConfigEntry = {
    alternative_names: string[];
    slugs: string[];
};

type AnimeConfig = Record<string, AnimeConfigEntry>;

type AppConfig = {
    selection: {
        strategy: string;
        openingStrategy: string;
    };
    anime: AnimeConfig[];
};

type Room = {
    code: string;
    hostId: string;
    players: Map<string, Player>;
    phase: Phase;
    mode: Mode;
    totalRounds: number;
    duration: number;
    round: number;
    theme?: Theme;
    deadline?: number;
    timer?: ReturnType<typeof setTimeout>;
    used: Set<string>;
    lastAnime?: string;
    answers: Record<string, string>;
    reflectionTime: number;
    maxGuesses: number;
    usedFranchises: Set<string>;
    roundWinners: string[];
};

// ============================================================
// SERVER SETUP
// ============================================================

const app = express();

app.use(cors({ origin: true }));
app.use(express.json());

const http = createServer(app);

const io = new Server(http, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const rooms = new Map<string, Room>();

const here = path.dirname(fileURLToPath(import.meta.url));

const configPath = path.resolve(
    here,
    "../../config/anime-list.json"
);

const cachePath = path.resolve(
    here,
    "../../data/animethemes-cache.json"
);

const GRAPHQL_URL = "https://graphql.animethemes.moe/";

// ============================================================
// ANIMETHEMES CACHE AND SHARED STATE
// ============================================================

const cache = new Map<string, AnimeData>();

const franchiseThemes = new Map<string, Theme[]>();

let animeReady = false;

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function loadAnimeCache() {
    try {
        if (!fs.existsSync(cachePath)) {
            console.log("[AnimeThemes] No cache file found. Starting fresh.");
            return;
        }

        const raw = JSON.parse(
            fs.readFileSync(cachePath, "utf8")
        );

        for (const [slug, data] of Object.entries(raw)) {
            if (
                data &&
                typeof data === "object" &&
            Array.isArray((data as AnimeData).themes)
            ) {
                cache.set(slug, data as AnimeData);
            }
        }

        console.log(
            `[AnimeThemes] Loaded ${cache.size} cached anime.`
        );

    } catch (error) {
        console.error(
            "[AnimeThemes] Could not load cache:",
            error
        );
    }
}

function saveAnimeCache() {
    try {
        fs.mkdirSync(path.dirname(cachePath), {
            recursive: true
        });

        const data = Object.fromEntries(cache);

        const temporaryPath = `${cachePath}.tmp`;

        fs.writeFileSync(
            temporaryPath,
            JSON.stringify(data, null, 2),
            "utf8"
        );

        fs.renameSync(temporaryPath, cachePath);

    } catch (error) {
        console.error(
            "[AnimeThemes] Could not save cache:",
            error
        );
    }
}

loadAnimeCache();

// ============================================================
// CONFIGURATION
// ============================================================

let appConfig: AppConfig = {
    selection: {
        strategy: "uniform_anime",
        openingStrategy: "random"
    },
    anime: []
};

let animeConfig: AnimeConfig = {};

try {
    const raw = JSON.parse(
        fs.readFileSync(configPath, "utf8")
    );

    if (!raw || typeof raw !== "object") {
        throw new Error("Config must be a JSON object.");
    }

    if (!Array.isArray(raw.anime)) {
        throw new Error('Config property "anime" must be an array.');
    }

    if (!raw.selection || typeof raw.selection !== "object") {
        throw new Error('Config property "selection" must be an object.');
    }

    // Populate the shared animeConfig variable.
    animeConfig = {};

    for (const group of raw.anime) {
        for (const [franchise, entry] of Object.entries(group)) {
            const configEntry = entry as AnimeConfigEntry;

            if (!Array.isArray(configEntry.slugs)) {
                console.warn(
                    `[Config] Skipping ${franchise}: missing slugs array.`
                );
                continue;
            }

            animeConfig[franchise] = {
                alternative_names: Array.isArray(configEntry.alternative_names)
                    ? configEntry.alternative_names
                    : [],
                    slugs: configEntry.slugs
            };
        }
    }

    appConfig = {
        selection: {
            strategy: raw.selection.strategy ?? "uniform_anime",
            openingStrategy: raw.selection.openingStrategy ?? "random"
        },
        anime: raw.anime
    };

    console.log(
        `[Config] Loaded ${Object.keys(animeConfig).length} franchises.`
    );

    console.log(
        "[Config] Selection strategy:",
        appConfig.selection.strategy
    );

    console.log(
        "[Config] Opening strategy:",
        appConfig.selection.openingStrategy
    );

} catch (error) {
    console.error(
        "[Config] Could not read anime-list.json:",
        error
    );
}

// ============================================================
// UTILITIES
// ============================================================

function isHost(socket: Socket, r: Room): boolean {
    const player = [...r.players.values()].find(
        p => p.socketId === socket.id
    );

    return !!player && player.id === r.hostId;
}

function createPlayer(name: string, socketId: string): Player {
    return {
        id: randomUUID(),
        reconnectToken: randomBytes(32).toString("hex"),
        socketId,
        name,
        score: 0,
        connected: true,
        guessed: false,
        guessesUsed: 0
    };
}

function normalizeAnswer(value: string): string {
    return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function levenshteinDistance(a: string, b: string): number {
    const matrix = Array.from(
        { length: a.length + 1 },
        () => new Array(b.length + 1).fill(0)
    );

    for (let i = 0; i <= a.length; i++) {
        matrix[i][0] = i;
    }

    for (let j = 0; j <= b.length; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }

    return matrix[a.length][b.length];
}

function getAnimeSuggestions(input: string): string[] {
    const query = normalizeAnswer(input);

    if (query.length < 3) {
        return [];
    }

    const results = Object.entries(animeConfig).map(
        ([franchise, entry]) => {
            const names = [
                franchise,
                ...entry.alternative_names
            ];

            let bestScore = Infinity;

            for (const name of names) {
                const normalized = normalizeAnswer(name);

                if (!normalized) continue;

                let score: number;

                if (normalized.startsWith(query)) {
                    // Exact beginning of a name gets priority.
                    score = 0;
                } else if (normalized.includes(query)) {
                    // Matching part of a name comes next.
                    score = 1;
                } else {
                    score = levenshteinDistance(query, normalized);
                }

                bestScore = Math.min(bestScore, score);
            }

            return {
                franchise,
                score: bestScore
            };
        }
    );

    return results
    .filter(result => Number.isFinite(result.score))
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map(result => result.franchise);
}

function isCorrectAnswer(
    guess: string,
    franchise: string
): boolean {
    const normalizedGuess = normalizeAnswer(guess);

    if (!normalizedGuess) {
        return false;
    }

    const alternatives =
        animeConfig[franchise]?.alternative_names ?? [];

    const acceptedNames = [
        franchise,
        ...alternatives
    ];

    return acceptedNames.some(
        name => normalizeAnswer(name) === normalizedGuess
    );
}

const roomCode = () =>
    Math.random().toString(36).slice(2, 8).toUpperCase();

const publicRoom = (r: Room) => ({
    code: r.code,
    hostId: r.hostId,
    phase: r.phase,
    mode: r.mode,
    totalRounds: r.totalRounds,
    duration: r.duration,
    round: r.round,
    deadline: r.deadline,
    maxGuesses: r.maxGuesses,

    players: [...r.players.values()].map(p => ({
        id: p.id,
        name: p.name,
        score: p.score,
        connected: p.connected,
        guessed: p.guessed,
        guessesUsed: p.guessesUsed
    }))
});

function emitRoom(r: Room) {
    io.to(r.code).emit("room:update", publicRoom(r));
}

function error(socket: Socket, message: string) {
    socket.emit("app:error", message);
}

function errorForRoom(r: Room, message: string) {
    io.to(r.code).emit("app:error", message);
}

// ============================================================
// ANIMETHEMES GRAPHQL
// ============================================================

async function fetchAnime(slug: string): Promise<AnimeData> {
    const cached = cache.get(slug);

    if (
        cached &&
        Object.prototype.hasOwnProperty.call(cached, "imageUrl")
    ) {
        return cached;
    }

    const query = `
    query AnimeBySlug($slug: String!) {
        anime(slug: $slug) {
            title {
                romaji
                english
                native
            }

            images {
                nodes {
                    facet
                    link
                }
            }

            animethemes {
                type
                sequence

                song {
                    title {
                        romaji
                        native
                    }
                }

                animethemeentries {
                    videos {
                        nodes {
                            link
                            resolution
                        }
                    }
                }
            }
        }
    }
    `;

    const payload = JSON.stringify({
        query,
        variables: { slug }
    });

    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const response = await fetch(GRAPHQL_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: payload,
                signal: AbortSignal.timeout(30000)
            });

            if (
                response.status === 429 ||
                response.status >= 500
            ) {
                if (attempt === maxAttempts) {
                    throw new Error(
                        `AnimeThemes HTTP ${response.status}`
                    );
                }

                const retryAfter = Number(
                    response.headers.get("retry-after")
                );

                const delay =
                    Number.isFinite(retryAfter) && retryAfter > 0
                        ? retryAfter * 1000
                        : 3000 * attempt;

                        console.warn(
                            `[AnimeThemes] HTTP ${response.status} for ${slug}. ` +
                                `Retrying in ${delay / 1000}s...`
                        );

                        await sleep(delay);
                        continue;
            }

            if (!response.ok) {
                throw new Error(
                    `AnimeThemes HTTP ${response.status}`
                );
            }

            const json: any = await response.json();

            if (json.errors?.length) {
                throw new Error(
                    json.errors
                    .map((e: any) => e.message)
                    .join("; ")
                );
            }

            const anime = json.data?.anime;

            if (!anime) {
                console.warn(
                    `[AnimeThemes] Anime not found: ${slug}`
                );

                const empty: AnimeData = {
                    name: slug,
                    themes: [],
                    imageUrl: null
                };

                cache.set(slug, empty);
                saveAnimeCache();

                return empty;
            }

            const animeName =
                anime.title?.english ||
                anime.title?.romaji ||
                anime.title?.native ||
                slug;

            const imageUrl: string | null = anime.images?.nodes?.[0]?.link ?? null;

            const themes: Theme[] = [];

            for (const theme of anime.animethemes ?? []) {
                // Only openings.
                if (theme.type !== "OP") {
                    continue;
                }

                const videos = (
                    theme.animethemeentries ?? []
                )
                .flatMap((entry: any) =>
                         entry.videos?.nodes ?? []
                        )
                        .filter((video: any) => video.link);

                        if (videos.length === 0) {
                            continue;
                        }

                        // Prefer the highest resolution.
                        const video = [...videos].sort(
                            (a: any, b: any) =>
                                (b.resolution ?? 0) -
                                (a.resolution ?? 0)
                        )[0];

                        themes.push({
                            anime: animeName,
                            animeSlug: slug,
                            franchise: "",
                            title:
                                theme.song?.title?.romaji ||
                                theme.song?.title?.native ||
                                `Opening ${theme.sequence ?? ""}`,
                            artist: "",
                            url: video.link,
                            start: 0
                        });
            }

            const result: AnimeData = {
                name: animeName,
                themes,
                imageUrl
            };

            cache.set(slug, result);

            // Persist each successful response immediately.
            saveAnimeCache();

            console.log(
                `[AnimeThemes] ${animeName}: ${themes.length} openings found.`
            );

            return result;

        } catch (e) {
            if (attempt === maxAttempts) {
                throw e;
            }

            const delay = 2000 * attempt;

            console.warn(
                `[AnimeThemes] Failed ${slug}: ${String(e)}. ` +
                    `Retrying in ${delay / 1000}s...`
            );

            await sleep(delay);
        }
    }

    throw new Error(`Could not load anime: ${slug}`);
}

// ============================================================
// PRELOAD ANIME
// ============================================================

async function preloadAnime() {
    const entries = Object.entries(animeConfig);

    // Extract slugs from each franchise entry.
    const allSlugs = [
        ...new Set(
            entries.flatMap(([, entry]) =>
                            entry.slugs.filter(
                                slug =>
                                    typeof slug === "string" &&
                                    slug.trim().length > 0
            )
                           )
        )
    ];

    console.log(
        `[AnimeThemes] Preparing ${allSlugs.length} anime ` +
            `across ${entries.length} franchises.`
    );

    let loaded = 0;
    let failed = 0;

    // Requests are deliberately sequential to avoid HTTP 429.
    for (const slug of allSlugs) {
        try {
            await fetchAnime(slug);
            loaded++;

        } catch (e) {
            failed++;

            console.error(
                `[AnimeThemes] Could not load ${slug}:`,
                e
            );
        }

        console.log(
            `[AnimeThemes] Progress: ${loaded + failed}/${allSlugs.length}`
        );

        await sleep(50);
    }

    // Build the opening pools for each franchise.
    franchiseThemes.clear();

    for (const [franchise, entry] of entries) {
        const themes: Theme[] = [];

        for (const slug of entry.slugs) {
            const data = cache.get(slug);

            if (!data) {
                continue;
            }

            for (const theme of data.themes) {
                themes.push({
                    ...theme,
                    anime: franchise,
                    franchise,
                    imageUrl: data.imageUrl
                });
            }
        }

        // Prevent duplicate video URLs within a franchise.
        const uniqueThemes = [
            ...new Map(
                themes.map(theme => [
                    theme.url,
                    theme
                ])
            ).values()
        ];

        franchiseThemes.set(
            franchise,
            uniqueThemes
        );

        console.log(
            `[AnimeThemes] ${franchise}: ${uniqueThemes.length} openings.`
        );
    }

    const playable = [...franchiseThemes.values()]
    .filter(themes => themes.length > 0)
    .length;

    animeReady = true;

    console.log(
        `[AnimeThemes] Ready. ` +
            `${loaded} loaded, ${failed} failed, ` +
            `${playable} playable franchises.`
    );
}

// ============================================================
// RANDOM THEME SELECTION
// ============================================================

async function chooseTheme(r: Room): Promise<Theme> {
    if (!animeReady) {
        throw new Error(
            "Anime data is still loading. Please wait a moment."
        );
    }

    // Only franchises with playable openings.
    const playableFranchises = [...franchiseThemes.entries()]
    .filter(([, themes]) => themes.length > 0);

    if (playableFranchises.length === 0) {
        throw new Error("No playable franchises found.");
    }

    // Franchises not yet used in this cycle.
    let available = playableFranchises.filter(
        ([franchise]) => !r.usedFranchises.has(franchise)
    );

    // Start a new cycle when every franchise has appeared.
    if (available.length === 0) {
        r.usedFranchises.clear();

        available = playableFranchises.filter(
            ([franchise]) => franchise !== r.lastAnime
        );

        if (available.length === 0) {
            available = playableFranchises;
        }
    }

    // Avoid consecutive repeats whenever possible.
    if (available.length > 1) {
        available = available.filter(
            ([franchise]) => franchise !== r.lastAnime
        );
    }

    // Select a franchise uniformly.
    const [selectedFranchise, themes] =
        available[Math.floor(Math.random() * available.length)];

    // Select an opening randomly within that franchise.
    const selectedTheme =
        themes[Math.floor(Math.random() * themes.length)];

    r.usedFranchises.add(selectedFranchise);

    return {
        ...selectedTheme,
        anime: selectedFranchise,
        franchise: selectedFranchise
    };
}

// ============================================================
// GAME LOGIC
// ============================================================

function clearTimer(r: Room) {
    if (r.timer) {
        clearTimeout(r.timer);
        r.timer = undefined;
    }
}

function finishRound(r: Room) {
    clearTimer(r);

    // Keep the final round in "between" until the host
    // explicitly chooses to show the leaderboard.
    r.phase = "between";
    r.deadline = undefined;

    io.to(r.code).emit("round:ended", {
        answer: r.theme?.anime,
        themeTitle: r.theme?.title,
        imageUrl: r.theme?.imageUrl ?? null,
        round: r.round,
        final: r.round >= r.totalRounds,
        winners: r.roundWinners,
    });

    emitRoom(r);
}

function everyoneIsOutOfGuesses(r: Room): boolean {
    const connectedPlayers = [...r.players.values()].filter(
        player => player.connected
    );

    return (
        connectedPlayers.length > 0 &&
            connectedPlayers.every(
                player =>
                    player.guessed ||
                    (r.maxGuesses > 0 &&
                     player.guessesUsed >= r.maxGuesses)
        )
    );
}

async function startRound(r: Room) {
    if (
        r.phase === "playing" ||
        r.phase === "finished"
    ) {
        return;
    }

    try {
        r.theme = await chooseTheme(r);

        r.lastAnime = r.theme.franchise;

        r.round++;
        r.answers = {};
        r.roundWinners = [];

        for (const p of r.players.values()) {
            p.guessed = false;
            p.guessesUsed = 0;
        }

        r.phase = "playing";
        r.deadline = Date.now() + r.reflectionTime * 1000;

        io.to(r.code).emit("round:started", {
            round: r.round,
            totalRounds: r.totalRounds,
            mode: r.mode,
            duration: r.duration,
            deadline: r.deadline
        });

        // Media URL is sent only while the round is playing.
        io.to(r.code).emit("media:play", {
            url: r.theme.url,
            start: r.theme.start,
            duration: r.duration
        });

        r.timer = setTimeout(
            () => finishRound(r),
            r.reflectionTime * 1000
        );

        emitRoom(r);

    } catch (e) {
        r.phase = "between";

        errorForRoom(r, String(e));

        emitRoom(r);
    }
}

function getRoom(socket: Socket): Room | undefined {
    for (const r of rooms.values()) {
        for (const player of r.players.values()) {
            if (player.socketId === socket.id) {
                return r;
            }
        }
    }

    return undefined;
}

// ============================================================
// SOCKET EVENTS
// ============================================================

io.on("connection", socket => {

    // --------------------------------------------------------
    // CREATE ROOM
    // --------------------------------------------------------

    socket.on(
        "room:create",
        ({ name, mode, totalRounds, duration, reflectionTime, maxGuesses }: any) => {

            const clean = String(name || "")
            .trim()
            .slice(0, 20);

            if (!clean) {
                return error(socket, "Enter a username.");
            }

            let code = roomCode();

            while (rooms.has(code)) {
                code = roomCode();
            }

            const host = createPlayer(clean, socket.id);

            const r: Room = {
                code,
                hostId: host.id,
                players: new Map(),
                phase: "lobby",
                mode: mode === "everyone"
                    ? "everyone"
                    : "first",

                    totalRounds: Math.max(
                        1,
                        Math.min(50, Number(totalRounds) || 10)
                    ),

                    duration: Math.max(
                        1,
                        Math.min(60, Number(duration) || 10)
                    ),

                    round: 0,
                    used: new Set(),
                    answers: {},

                    reflectionTime: Math.min(
                        60,
                        Math.max(10, Number(reflectionTime) || 30)
                    ),

                    maxGuesses: Math.max(0, Math.min(20, Number(maxGuesses) || 0)),
                    usedFranchises: new Set(),
                    roundWinners: [],
            };

            r.players.set(host.id, host);

            rooms.set(code, r);

            socket.join(code);

            socket.emit("room:joined", {
                room: publicRoom(r),
                isHost: true,
                reconnectToken: host.reconnectToken
            });

            emitRoom(r);
        }
    );

    // --------------------------------------------------------
    // JOIN ROOM
    // --------------------------------------------------------

    socket.on(
        "room:join",
        ({ code, name }: any) => {

            const r = rooms.get(
                String(code || "").toUpperCase()
            );

            const clean = String(name || "")
            .trim()
            .slice(0, 20);

            if (!r) {
                return error(socket, "Room not found.");
            }

            if (!clean) {
                return error(socket, "Enter a username.");
            }

            if (
                r.phase !== "lobby" &&
                r.phase !== "between"
            ) {
                return error(
                    socket,
                    "This game is already in progress."
                );
            }

            if (r.players.size >= 12) {
                return error(socket, "Room is full.");
            }

            const player = createPlayer(clean, socket.id);

            r.players.set(player.id, player);

            socket.join(r.code);

            socket.emit("room:joined", {
                room: publicRoom(r),
                isHost: false,
                reconnectToken: player.reconnectToken
            });

            emitRoom(r);
        }
    );

    // --------------------------------------------------------
    // START GAME
    // --------------------------------------------------------

    socket.on("game:start", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(
                socket,
                "Only the host can start the game."
            );
        }

        if (r.phase !== "lobby") {
            return error(
                socket,
                "The game has already started."
            );
        }

        if (!animeReady) {
            return error(
                socket,
                "Anime data is still loading. Please wait."
            );
        }

        if (r.players.size < 1) {
            return error(
                socket,
                "At least one player is required."
            );
        }

        void startRound(r);
    });

    // --------------------------------------------------------
    // NEXT ROUND
    // --------------------------------------------------------

    socket.on("round:next", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(socket, "Only the host can start the next round.");
        }

        if (r.phase !== "between") {
            return error(socket, "The round is not ready to advance.");
        }

        // The final leaderboard has its own separate event.
        if (r.round >= r.totalRounds) {
            return error(socket, "The final round is complete. Show the leaderboard instead.");
        }

        void startRound(r);
    });

    // --------------------------------------------------------
    // SHOW FINAL LEADERBOARD — HOST ONLY
    // --------------------------------------------------------

    socket.on("game:show-leaderboard", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(socket, "Only the host can show the leaderboard.");
        }

        if (
            r.phase !== "between" ||
            r.round < r.totalRounds
        ) {
            return error(socket, "The final round isn't finished yet.");
        }

        r.phase = "finished";

        emitRoom(r);
    });

    // --------------------------------------------------------
    // REPLAY
    // --------------------------------------------------------

    socket.on("game:replay", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(
                socket,
                "Only the host can replay."
            );
        }

        if (
            r.phase !== "playing" ||
            !r.theme
        ) {
            return error(
                socket,
                "No active round to replay."
            );
        }

        io.to(r.code).emit("media:replay", {
            url: r.theme.url,
            start: r.theme.start,
            duration: r.duration
        });
    });

    // --------------------------------------------------------
    // SUBMIT GUESS
    // --------------------------------------------------------

    socket.on(
        "guess:submit",
        ({ guess }: any) => {

            const r = getRoom(socket);

            if (!r || r.phase !== "playing") {
                return;
            }

            const p = [...r.players.values()].find(
                player => player.socketId === socket.id
            );

            if (!p || p.guessed) {
                return;
            }

            const value = String(guess || "")
            .trim()
            .slice(0, 100);

            if (!value) {
                return;
            }

            if (
                r.maxGuesses > 0 &&
                p.guessesUsed >= r.maxGuesses
            ) {
                socket.emit("guess:result", {
                    correct: false,
                    message: "You've used all your guesses for this round."
                });
                return;
            }

            p.guessesUsed++;

            const correct = isCorrectAnswer(value, r.theme!.anime);

            if (!correct) {
                socket.to(r.code).emit("guess:activity", {
                    playerName: p.name,
                    correct: false
                });

                socket.emit("guess:result", {
                    correct: false,
                    message: "Not quite - try again!"
                });

            } else {
                p.guessed = true;
                p.score += 1;
                r.roundWinners.push(p.name);

                socket.to(r.code).emit("guess:activity", {
                    playerName: p.name,
                    correct: true
                });

                socket.emit("guess:result", {
                    correct: true,
                    message: "Correct!"
                });

                io.to(r.code).emit("player:guessed", {
                    playerId: p.id,
                    playerName: p.name
                });
            }

            emitRoom(r);

            // First-correct mode ends as soon as someone answers correctly.
            if (correct && r.mode === "first") {
                finishRound(r);
                return;
            }

            // Both modes end when nobody has any guesses remaining.
            if (everyoneIsOutOfGuesses(r)) {
                finishRound(r);
                return;
            }
        }
    );

    // --------------------------------------------------------
    // DISCONNECT
    // --------------------------------------------------------

    socket.on("disconnect", () => {
        const r = getRoom(socket);

        if (!r) return;

        const player = [...r.players.values()].find(
            p => p.socketId === socket.id
        );

        if (!player) return;

        player.connected = false;

        if (r.hostId === player.id) {
            io.to(r.code).emit("host:disconnected");
        }

        emitRoom(r);

        // Allow five minutes for reconnection.
        setTimeout(() => {
            const current = r.players.get(player.id);

            if (
                current &&
                !current.connected &&
            current.socketId === socket.id
            ) {
                r.players.delete(player.id);

                if (r.hostId === player.id) {
                    // Transfer host to another connected player.
                    const replacement = [...r.players.values()].find(
                        p => p.connected
                    );

                    if (replacement) {
                        r.hostId = replacement.id;
                    }
                }

                if (r.players.size === 0) {
                    clearTimer(r);
                    rooms.delete(r.code);
                } else {
                    emitRoom(r);
                }
            }
        }, 5 * 60 * 1000);
    });

    // --------------------------------------------------------
    // SKIP ROUND — HOST ONLY
    // --------------------------------------------------------

    socket.on("round:skip", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(
                socket,
                "Only the host can skip a round."
            );
        }

        if (r.phase !== "playing") {
            return error(
                socket,
                "There is no active round to skip."
            );
        }

        finishRound(r);
    });

    // --------------------------------------------------------
    // PLAY AGAIN — HOST ONLY
    // --------------------------------------------------------

    socket.on("game:restart", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(socket, "Only the host can restart the game.");
        }

        if (r.phase !== "finished") {
            return error(socket, "The current game isn't finished.");
        }

        clearTimer(r);

        r.phase = "lobby";
        r.round = 0;
        r.used.clear();
        r.usedFranchises.clear();
        r.lastAnime = undefined;
        r.theme = undefined;
        r.deadline = undefined;
        r.answers = {};
        r.roundWinners = [];

        for (const p of r.players.values()) {
            p.score = 0;
            p.guessed = false;
            p.guessesUsed = 0;
        }

        io.to(r.code).emit("game:restarted");
        emitRoom(r);
    });

    // --------------------------------------------------------
    // AUTOCOMPLETE
    // --------------------------------------------------------

    socket.on("autocomplete:search", ({ query }: { query: string }) => {
        const value = String(query || "").trim();

        if (value.length < 3) {
            socket.emit("autocomplete:results", []);
            return;
        }

        const suggestions = getAnimeSuggestions(value);

        socket.emit("autocomplete:results", suggestions);
    });

    // --------------------------------------------------------
    // RECONNECT PLAYER
    // --------------------------------------------------------

    socket.on(
        "player:reconnect",
        ({ code, reconnectToken }: {
            code: string;
            reconnectToken: string;
        }) => {
            const r = rooms.get(
                String(code || "").toUpperCase()
            );

            if (!r) {
                return error(socket, "This room no longer exists.");
            }

            const player = [...r.players.values()].find(
                p => p.reconnectToken === reconnectToken
            );

            if (!player) {
                return error(socket, "Player identity not recognized.");
            }

            // Disconnect an older connection belonging to this player.
            if (player.socketId !== socket.id) {
                const oldSocket = io.sockets.sockets.get(player.socketId);

                if (oldSocket) {
                    oldSocket.disconnect(true);
                }
            }

            // Restore the player's current connection.
            player.socketId = socket.id;
            player.connected = true;

            socket.join(r.code);

            socket.emit("room:joined", {
                room: publicRoom(r),
                isHost: player.id === r.hostId,
                reconnectToken: player.reconnectToken
            });

            emitRoom(r);

            console.log(
                `[Reconnect] ${player.name} reconnected to ${r.code}`
            );
        }
    );
});

// ============================================================
// HEALTH CHECK
// ============================================================

app.get("/health", (_req, res) => {
    res.json({
        ok: true,
        rooms: rooms.size,
        animeReady,
        cachedAnime: cache.size,
        franchises: franchiseThemes.size
    });
});

// ============================================================
// START SERVER
// ============================================================

const PORT = Number(process.env.PORT) || 3001;

http.listen(PORT, () => {
    console.log(
        `Anime Blind Test server listening on ${PORT}`
    );

    void preloadAnime();
});
