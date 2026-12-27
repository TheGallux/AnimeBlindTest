import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";

// How many upcoming clips are prepared in advance.
const PRELOAD_AHEAD = 3;

// ============================================================
// TYPES
// ============================================================

type Mode = "first" | "everyone";
type Phase = "lobby" | "loading" | "between" | "playing" | "finished";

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

type QueuedClip = {
    token: string;
    theme: Theme;
    start: number;
    promise: Promise<{ buffer: Buffer; type: string }>;
    ready: Set<string>;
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
    lastAnime?: string;
    reflectionTime: number;
    maxGuesses: number;
    usedFranchises: Set<string>;
    roundWinners: string[];
    queue: QueuedClip[];
    preparing: boolean;
    randomStart: boolean;
    speedScoring: boolean;
    roundStartedAt?: number;
    lastActivity: number;
    closed: boolean;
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

    console.log(
        `[Config] Loaded ${Object.keys(animeConfig).length} franchises.`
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

function tokenize(value: string): string[] {
    return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

// Smallest edit distance between `query` and ANY substring of `text`.
function approxSubstringDistance(query: string, text: string): number {
    let prev: number[] = new Array(text.length + 1).fill(0);

    for (let i = 1; i <= query.length; i++) {
        const curr: number[] = [i];

        for (let j = 1; j <= text.length; j++) {
            const cost = query[i - 1] === text[j - 1] ? 0 : 1;

            curr[j] = Math.min(
                prev[j] + 1,
                curr[j - 1] + 1,
                prev[j - 1] + cost
            );
        }

        prev = curr;
    }

    return Math.min(...prev);
}

// Every query word must be the start of a different title word.
function wordPrefixMatch(queryTokens: string[], nameTokens: string[]): boolean {
    const used = new Set<number>();

    return queryTokens.every(q => {
        const index = nameTokens.findIndex(
            (t, i) => !used.has(i) && t.startsWith(q)
        );

        if (index === -1) return false;

        used.add(index);
        return true;
    });
}

function getAnimeSuggestions(input: string): string[] {
    const queryTokens = tokenize(input);
    const query = queryTokens.join("");

    if (query.length < 3) {
        return [];
    }

    // Loose cap so pure gibberish doesn't return 5 random titles.
    // Remove this line (and the check below) to always show 5.
    const maxDistance = Math.ceil(query.length / 2);

    const results: {
        franchise: string;
        distance: number;
        rank: number;
        length: number;
    }[] = [];

    for (const [franchise, entry] of Object.entries(animeConfig)) {
        let best:
            | { distance: number; rank: number; length: number }
        | undefined;

        for (const name of [franchise, ...entry.alternative_names]) {
            const nameTokens = tokenize(name);
            const compact = nameTokens.join("");

            if (!compact) continue;

            const candidate = {
                distance: approxSubstringDistance(query, compact),
                // Tie-breaker: 0 = starts with it, 1 = word starts, 2 = other
                rank: compact.startsWith(query)
                    ? 0
                    : wordPrefixMatch(queryTokens, nameTokens)
                        ? 1
                        : 2,
                        length: compact.length
            };

            if (
                !best ||
                candidate.distance < best.distance ||
            (candidate.distance === best.distance &&
             (candidate.rank < best.rank ||
              (candidate.rank === best.rank &&
               candidate.length < best.length)))
            ) {
                best = candidate;
            }
        }

        if (best && best.distance <= maxDistance) {
            results.push({ franchise, ...best });
        }
    }

    return results
    .sort(
        (a, b) =>
            a.distance - b.distance ||
            a.rank - b.rank ||
            a.length - b.length
    )
    .slice(0, 5)
    .map(result => result.franchise);
}

// Edit distance that also counts swapped neighbours ("naurto") as one typo.
function editDistance(a: string, b: string, limit: number): number {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;

    const d: number[][] = Array.from(
        { length: a.length + 1 },
        () => new Array(b.length + 1).fill(0)
    );

    for (let i = 0; i <= a.length; i++) d[i][0] = i;
    for (let j = 0; j <= b.length; j++) d[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            d[i][j] = Math.min(
                d[i - 1][j] + 1,
                d[i][j - 1] + 1,
                d[i - 1][j - 1] + cost
            );

            if (
                i > 1 && j > 1 &&
                a[i - 1] === b[j - 2] &&
            a[i - 2] === b[j - 1]
            ) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }

    return d[a.length][b.length];
}

// How many typos a name of this length tolerates.
function maxTypos(length: number): number {
    if (length <= 4) return 0;
    if (length <= 8) return 1;
    if (length <= 15) return 2;
    return 3;
}

function isCorrectAnswer(guess: string, franchise: string): boolean {
    const normalizedGuess = normalizeAnswer(guess);

    if (!normalizedGuess) return false;

    let answerBest = Infinity;
    let otherBest = Infinity;

    for (const [name, entry] of Object.entries(animeConfig)) {
        for (const candidate of [name, ...entry.alternative_names]) {
            const normalized = normalizeAnswer(candidate);

            if (!normalized) continue;

            const limit = maxTypos(normalized.length);
            const distance = editDistance(normalizedGuess, normalized, limit);

            if (distance > limit) continue;

            if (name === franchise) {
                answerBest = Math.min(answerBest, distance);
            } else {
                otherBest = Math.min(otherBest, distance);
            }
        }
    }

    // Correct only if the answer is at least as close as any other franchise.
    return answerBest !== Infinity && answerBest <= otherBest;
}

const roomCode = () =>
    Math.random().toString(36).slice(2, 8).toUpperCase();

function allReady(r: Room): boolean {
    const clip = r.queue[0];
    if (!clip) return false;

    const connected = [...r.players.values()].filter(p => p.connected);

    return (
        connected.length > 0 &&
            connected.every(p => clip.ready.has(p.id))
    );
}

const publicRoom = (r: Room) => ({
    code: r.code,
    hostId: r.hostId,
    phase: r.phase,
    mode: r.mode,
    totalRounds: r.totalRounds,
    duration: r.duration,
    round: r.round,
    remainingMs: r.deadline ? Math.max(0, r.deadline - Date.now()) : undefined,
    maxGuesses: r.maxGuesses,
    canLaunch: allReady(r),
    nextId: r.queue[0]?.token ?? null,

    players: [...r.players.values()].map(p => ({
        id: p.id,
        name: p.name,
        score: p.score,
        connected: p.connected,
        guessed: p.guessed,
        guessesUsed: p.guessesUsed,
        ready: r.queue[0]?.ready.has(p.id) ?? false
    }))
});

function emitRoom(r: Room) {
    io.to(r.code).emit("room:update", publicRoom(r));
    r.lastActivity = Date.now();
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

                const videos = (theme.animethemeentries ?? [])
                .flatMap((entry: any) => entry.videos?.nodes ?? [])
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
                    start: 0,
                    imageUrl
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
// MEDIA CLIPS (ffmpeg) AND PRELOAD QUEUE
// ============================================================

async function runFfmpeg(
    url: string,
    seconds: number,
    start: number
): Promise<{ buffer: Buffer; type: string }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);

    try {
        const response = await fetch(url, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: controller.signal
        });

        if (!response.ok || !response.body) {
            throw new Error(`Source HTTP ${response.status}`);
        }

        return await new Promise((resolve, reject) => {
            const ffmpeg = spawn("ffmpeg", [
                "-v", "error",
                "-i", "pipe:0",
                "-ss", String(start),
                "-t", String(seconds),
                "-vn",
                "-c:a", "libmp3lame",
                "-b:a", "128k",
                "-f", "mp3",
                "pipe:1"
            ]);

            const chunks: Buffer[] = [];
            let stderr = "";

            controller.signal.addEventListener("abort", () =>
                                               ffmpeg.kill("SIGKILL")
                                              );

                                              ffmpeg.stdout.on("data", chunk => chunks.push(chunk));
                                              ffmpeg.stderr.on("data", chunk => { stderr += chunk; });
                                              ffmpeg.stdin.on("error", () => {}); // ffmpeg closes stdin early: expected

                                              ffmpeg.on("error", reject);

                                              ffmpeg.on("close", code => {
                                                  if (code === 0 && chunks.length > 0) {
                                                      resolve({ buffer: Buffer.concat(chunks), type: "audio/mpeg" });
                                                  } else {
                                                      reject(new Error(`ffmpeg exited with ${code}: ${stderr}`));
                                                  }

                                                  controller.abort(); // stop downloading the rest of the file
                                              });

                                              Readable.fromWeb(response.body as any)
                                              .on("error", () => {})
                                              .pipe(ffmpeg.stdin);
        });
    } finally {
        clearTimeout(timeout);
    }
}

// Only one clip is prepared at a time, so the CDN never sees parallel requests.
let mediaChain: Promise<unknown> = Promise.resolve();

function limited<T>(job: () => Promise<T>): Promise<T> {
    const run = mediaChain.then(job, job);
    mediaChain = run.catch(() => {});
    return run;
}

function fetchMedia(
    url: string,
    seconds: number,
    start: number
): Promise<{ buffer: Buffer; type: string }> {
    return limited(async () => {
        let currentStart = start;
        let lastError: unknown;

        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const result = await runFfmpeg(url, seconds, currentStart);

                // 128 kbps = 16000 bytes/s. Much shorter means we started past the end.
                const tooShort =
                    currentStart > 0 &&
                    result.buffer.length < seconds * 16000 * 0.6;

                if (tooShort && attempt < 3) {
                    currentStart = Math.floor(currentStart / 2);
                    throw new Error("clip too short, starting earlier");
                }

                console.log(
                    `[Media] OK start=${currentStart}s ` +
                        `size=${Math.round(result.buffer.length / 1024)}KB ${url}`
                );

                return result;
            } catch (e) {
                lastError = e;

                console.warn(
                    `[Media] Attempt ${attempt}/3 (start=${currentStart}s) failed for ${url}: ` +
                        String(e).slice(0, 300)
                );

                await sleep(1500 * attempt);
            }
        }

        throw lastError;
    });
}

function sendPreload(socket: Socket, r: Room) {
    for (const clip of r.queue) {
        socket.emit("media:preload", {
            id: clip.token,
            url: `/media/${r.code}/${clip.token}`
        });
    }
}

const OPENING_LENGTH_GUESS = 80; // seconds, most openings are about 90

function pickStart(r: Room, theme: Theme): number {
    if (!r.randomStart) return theme.start;

    const maxStart = Math.max(0, OPENING_LENGTH_GUESS - r.duration);

    return Math.floor(Math.random() * (maxStart + 1));
}

// Starts at the excerpt length, loses 1 point per second, never below 1.
function speedPoints(r: Room): number {
    const elapsed = Math.floor(
        (Date.now() - (r.roundStartedAt ?? Date.now())) / 1000
    );

    return Math.max(1, Math.ceil(r.duration) - elapsed);
}

async function fillQueue(r: Room) {
    if (r.preparing) return;

    r.preparing = true;

    try {
        // Never prepare more clips than there are rounds left.
        while (
            !r.closed &&
            r.queue.length < PRELOAD_AHEAD &&
        r.round + r.queue.length < r.totalRounds
        ) {
            const theme = await chooseTheme(r);
            if (r.closed) break;

            const token = randomBytes(16).toString("hex");
            const start = pickStart(r, theme);

            const promise = fetchMedia(theme.url, r.duration, start);
            promise.catch(() => {});

            r.lastAnime = theme.franchise;
            r.queue.push({ token, theme, start, promise, ready: new Set() });

            io.to(r.code).emit("media:preload", {
                id: token,
                url: `/media/${r.code}/${token}`
            });

            emitRoom(r);

            // Prepare one clip at a time so the soonest one finishes first.
            await promise.catch(() => {});
        }
    } catch (e) {
        errorForRoom(r, String(e));
    } finally {
        r.preparing = false;
    }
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

const ROOM_EMPTY_TTL = 5 * 60 * 1000;      // nobody connected
const ROOM_IDLE_TTL = 2 * 60 * 60 * 1000;  // people connected, nothing happening

function destroyRoom(r: Room, reason: string) {
    if (r.closed) return;
    r.closed = true;

    clearTimer(r);
    r.queue = [];

    io.to(r.code).emit("session:expired", "This room was closed because it was inactive.");
    io.in(r.code).socketsLeave(r.code);

    rooms.delete(r.code);

    console.log(`[Room] ${r.code} closed (${reason}).`);
}

setInterval(() => {
    const now = Date.now();

    for (const r of rooms.values()) {
        const anyConnected = [...r.players.values()].some(p => p.connected);
        const limit = anyConnected ? ROOM_IDLE_TTL : ROOM_EMPTY_TTL;

        if (now - r.lastActivity > limit) {
            destroyRoom(r, anyConnected ? "idle" : "empty");
        }
    }
}, 60 * 1000);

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

function startRound(r: Room) {
    if (r.phase === "playing" || r.phase === "finished") return;

    const clip = r.queue.shift();
    if (!clip) return;

    r.theme = clip.theme;

    r.round++;
    r.roundWinners = [];

    for (const p of r.players.values()) {
        p.guessed = false;
        p.guessesUsed = 0;
    }

    r.phase = "playing";
    r.roundStartedAt = Date.now();
    r.deadline = Date.now() + r.reflectionTime * 1000;

    io.to(r.code).emit("round:started", {
        round: r.round,
        totalRounds: r.totalRounds,
        mode: r.mode,
        duration: r.duration,
        remainingMs: r.reflectionTime * 1000
    });

    io.to(r.code).emit("media:play", {
        id: clip.token,
        duration: r.duration
    });

    r.timer = setTimeout(() => finishRound(r), r.reflectionTime * 1000);

    emitRoom(r);

    void fillQueue(r); // prepare upcoming clips while this round plays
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
        ({ name, mode, totalRounds, duration, reflectionTime, maxGuesses, randomStart, speedScoring }: any) => {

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
                        0.5,
                        Math.min(60, Number(duration) || 10)
                    ),

                    round: 0,

                    reflectionTime: Math.min(
                        60,
                        Math.max(10, Number(reflectionTime) || 30)
                    ),

                    maxGuesses: Math.max(0, Math.min(20, Number(maxGuesses) || 0)),
                    usedFranchises: new Set(),
                    roundWinners: [],
                    queue: [],
                    preparing: false,
                    randomStart: !!randomStart,
                    speedScoring: !!speedScoring,
            };

            r.players.set(host.id, host);

            rooms.set(code, r);

            socket.join(code);

            socket.emit("room:joined", {
                room: publicRoom(r),
                isHost: true,
                reconnectToken: host.reconnectToken,
                playerId: host.id
            });

            emitRoom(r);

            if (animeReady) void fillQueue(r); // first opening is ready before Start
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
                r.phase !== "between" &&
            r.phase !== "loading"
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
                isHost: player.id === r.id,
                reconnectToken: player.reconnectToken,
                playerId: player.id
            });

            sendPreload(socket, r);
            emitRoom(r);
        }
    );

    // --------------------------------------------------------
    // MEDIA READY (client finished downloading a clip)
    // --------------------------------------------------------

    socket.on("media:ready", ({ id }: { id: string }) => {
        const r = getRoom(socket);
        if (!r) return;

        const clip = r.queue.find(c => c.token === id);
        if (!clip) return;

        const p = [...r.players.values()].find(
            pl => pl.socketId === socket.id
        );
        if (!p) return;

        clip.ready.add(p.id);
        emitRoom(r);
    });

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

        r.phase = "loading";
        emitRoom(r);
        void fillQueue(r); // no-op if the queue is already filled
    });

    // --------------------------------------------------------
    // NEXT ROUND
    // --------------------------------------------------------

    socket.on("round:next", () => {
        const r = getRoom(socket);

        if (!r || !isHost(socket, r)) {
            return error(socket, "Only the host can start the next round.");
        }

        if (r.phase !== "between" && r.phase !== "loading") {
            return error(socket, "The round is not ready to advance.");
        }

        // The final leaderboard has its own separate event.
        if (r.phase === "between" && r.round >= r.totalRounds) {
            return error(socket, "The final round is complete. Show the leaderboard instead.");
        }

        if (r.queue.length === 0) {
            void fillQueue(r); // retry if a previous attempt failed
            return error(socket, "Preparing the next opening, try again in a moment.");
        }

        if (!allReady(r)) {
            return error(socket, "Waiting for everyone to finish downloading.");
        }

        startRound(r);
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
                const points = r.speedScoring ? speedPoints(r) : 1;

                p.guessed = true;
                p.score += points;
                r.roundWinners.push(
                    r.speedScoring ? `${p.name} (+${points})` : p.name
                );

                socket.to(r.code).emit("guess:activity", {
                    playerName: p.name,
                    correct: true
                });

                socket.emit("guess:result", {
                    correct: true,
                    message: r.speedScoring ? `Correct! +${points} points` : "Correct!"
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
                    destroyRoom(r, "empty");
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
        r.usedFranchises.clear();
        r.lastAnime = undefined;
        r.theme = undefined;
        r.deadline = undefined;
        r.roundWinners = [];
        r.queue = [];

        for (const p of r.players.values()) {
            p.score = 0;
            p.guessed = false;
            p.guessesUsed = 0;
        }

        io.to(r.code).emit("game:restarted");
        emitRoom(r);

        void fillQueue(r);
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
                return socket.emit("session:expired", "Your previous room no longer exists.");
            }

            const player = [...r.players.values()].find(
                p => p.reconnectToken === reconnectToken
            );

            if (!player) {
                return socket.emit("session:expired", "Your previous room no longer exists.");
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

            // A reload loses downloaded clips: the client re-confirms them.
            for (const clip of r.queue) clip.ready.delete(player.id);

            socket.join(r.code);

            socket.emit("room:joined", {
                room: publicRoom(r),
                isHost: player.id === r.hostId,
                reconnectToken: player.reconnectToken
            });

            sendPreload(socket, r);
            emitRoom(r);

            console.log(
                `[Reconnect] ${player.name} reconnected to ${r.code}`
            );
        }
    );
});

// ============================================================
// MEDIA ROUTE
// ============================================================

app.get("/media/:code/:token", async (req, res) => {
    const r = rooms.get(req.params.code.toUpperCase());
    const clip = r?.queue.find(c => c.token === req.params.token);

    if (!r || !clip) {
        return res.status(404).end();
    }

    try {
        const { buffer, type } = await clip.promise;

        res.setHeader("Content-Type", type);
        res.setHeader("Content-Length", buffer.length);
        res.setHeader("Cache-Control", "no-store");
        res.end(buffer);
    } catch {
        // Let the client's "Retry download" trigger a fresh attempt.
        clip.promise = fetchMedia(clip.theme.url, r.duration, clip.start);
        clip.promise.catch(() => {});
        res.status(502).end();
    }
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

const clientDist = path.resolve(here, "../../client/dist");

if (
    process.env.NODE_ENV !== "development" &&
    fs.existsSync(path.join(clientDist, "index.html"))
) {
    app.use(express.static(clientDist));

    // Anything that isn't an API or socket route gets the app.
    app.use((req, res, next) => {
        if (req.method !== "GET") return next();
        res.sendFile(path.join(clientDist, "index.html"));
    });
}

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
