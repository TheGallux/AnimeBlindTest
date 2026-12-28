import { randomInt } from "node:crypto";

// ============================================================
// TYPES
// ============================================================

export type Mode = "first" | "everyone";

export type AnimeConfigEntry = {
    alternative_names: string[];
    slugs: string[];
};

export type AnimeConfig = Record<string, AnimeConfigEntry>;

export type RoomSettings = {
    mode: Mode;
    totalRounds: number;
    duration: number;
    reflectionTime: number;
    maxGuesses: number;
    randomStart: boolean;
    speedScoring: boolean;
    hints: boolean;
    hintDelay: number;
    hintInterval: number;
};

// ============================================================
// ROOM CODES
// ============================================================

// 32 symbols, without the look-alikes I, O, 0 and 1.
const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const ROOM_CODE_LENGTH = 6;

// 32^6 is about a billion codes, drawn from a cryptographic generator.
export function roomCode(): string {
    let code = "";

    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }

    return code;
}

// ============================================================
// SETTINGS
// ============================================================

// Turns untrusted client input into valid room settings.
export function sanitizeSettings(input: any): RoomSettings {
    const s = input ?? {};

    return {
        mode: s.mode === "everyone" ? "everyone" : "first",
        totalRounds: Math.max(1, Math.min(50, Number(s.totalRounds) || 10)),
        duration: Math.max(0.5, Math.min(60, Number(s.duration) || 10)),
        reflectionTime: Math.max(10, Math.min(60, Number(s.reflectionTime) || 30)),
        maxGuesses: Math.max(0, Math.min(20, Number(s.maxGuesses) || 0)),
        randomStart: !!s.randomStart,
        speedScoring: !!s.speedScoring,
        hints: !!s.hints,
        hintDelay: Math.max(1, Math.min(120, Number(s.hintDelay) || 10)),
        hintInterval: Math.max(1, Math.min(60, Number(s.hintInterval) || 3))
    };
}

// ============================================================
// SCORING
// ============================================================

// Starts at the excerpt length, loses 1 point per second, never below 1.
export function speedPoints(duration: number, elapsedMs: number): number {
    const elapsed = Math.max(0, Math.floor(elapsedMs / 1000));

    return Math.max(1, Math.ceil(duration) - elapsed);
}

// ============================================================
// TEXT MATCHING
// ============================================================

export function normalizeAnswer(value: string): string {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
}

export function tokenize(value: string): string[] {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .split(" ")
        .filter(Boolean);
}

// Edit distance that also counts swapped neighbours ("naurto") as one typo.
// Returns limit + 1 as soon as the strings are certainly too far apart.
export function editDistance(a: string, b: string, limit: number): number {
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
export function maxTypos(length: number): number {
    if (length <= 4) return 0;
    if (length <= 8) return 1;
    if (length <= 15) return 2;
    return 3;
}

export function isCorrectAnswer(
    guess: string,
    franchise: string,
    config: AnimeConfig
): boolean {
    const normalizedGuess = normalizeAnswer(guess);

    if (!normalizedGuess) return false;

    let answerBest = Infinity;
    let otherBest = Infinity;

    for (const [name, entry] of Object.entries(config)) {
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

// ============================================================
// AUTOCOMPLETE
// ============================================================

// Smallest edit distance between `query` and ANY substring of `text`.
export function approxSubstringDistance(query: string, text: string): number {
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
export function wordPrefixMatch(
    queryTokens: string[],
    nameTokens: string[]
): boolean {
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

export function getAnimeSuggestions(
    input: string,
    config: AnimeConfig
): string[] {
    const queryTokens = tokenize(input);
    const query = queryTokens.join("");

    if (query.length < 3) {
        return [];
    }

    // Loose cap so pure gibberish doesn't return 5 random titles.
    const maxDistance = Math.ceil(query.length / 2);

    const results: {
        franchise: string;
        distance: number;
        rank: number;
        length: number;
    }[] = [];

    for (const [franchise, entry] of Object.entries(config)) {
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

// ============================================================
// HINTS
// ============================================================

// At most this share of the letters is ever revealed, so the hint
// never gives the whole answer away.
export const HINT_MAX_REVEALED_RATIO = 0.6;

// Letters and digits are hidden; spaces and punctuation stay visible.
export function isHintLetter(char: string): boolean {
    return /[\p{L}\p{N}]/u.test(char);
}

// The positions of the hidden characters, in a random reveal order.
export function hintOrder(
    name: string,
    rng: () => number = Math.random
): number[] {
    const positions: number[] = [];

    Array.from(name).forEach((char, index) => {
        if (isHintLetter(char)) positions.push(index);
    });

    // Fisher-Yates shuffle
    for (let i = positions.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));

        [positions[i], positions[j]] = [positions[j], positions[i]];
    }

    return positions;
}

export function maxHintLetters(total: number): number {
    return Math.floor(total * HINT_MAX_REVEALED_RATIO);
}

// "ONE PIECE" with nothing revealed becomes "___ _____".
export function maskName(name: string, revealed: ReadonlySet<number>): string {
    return Array.from(name)
        .map((char, index) =>
            !isHintLetter(char) || revealed.has(index) ? char : "_"
        )
        .join("");
}

// ============================================================
// FRANCHISE SELECTION
// ============================================================

// Picks a franchise that has not appeared in this cycle, never the same
// one twice in a row (when there is a choice), and records it in `used`.
export function pickFranchise(
    playable: string[],
    used: Set<string>,
    last: string | undefined,
    rng: () => number = Math.random
): string {
    if (playable.length === 0) {
        throw new Error("No playable franchises found.");
    }

    let available = playable.filter(franchise => !used.has(franchise));

    // Start a new cycle when every franchise has appeared.
    if (available.length === 0) {
        used.clear();

        available = playable.filter(franchise => franchise !== last);

        if (available.length === 0) {
            available = playable;
        }
    }

    // Avoid consecutive repeats whenever possible.
    if (available.length > 1) {
        available = available.filter(franchise => franchise !== last);
    }

    const choice = available[Math.floor(rng() * available.length)];

    used.add(choice);

    return choice;
}
