import { describe, it, expect } from "vitest";
import {
    type AnimeConfig,
    ROOM_CODE_LENGTH,
    editDistance,
    getAnimeSuggestions,
    hintOrder,
    isCorrectAnswer,
    maskName,
    maxHintLetters,
    maxTypos,
    normalizeAnswer,
    pickFranchise,
    roomCode,
    sanitizeSettings,
    speedPoints
} from "./logic.js";

const config: AnimeConfig = {
    "To Your Eternity": {
        alternative_names: ["Fumetsu no Anata e"],
        slugs: []
    },
    "Tokyo Ghoul": { alternative_names: [], slugs: [] },
    "Tokyo Ghoul:re": { alternative_names: [], slugs: [] },
    "Naruto": { alternative_names: [], slugs: [] },
    "Bleach": { alternative_names: [], slugs: [] },
    "Attack on Titan": {
        alternative_names: ["Shingeki no Kyojin", "AoT"],
        slugs: []
    }
};

// Small deterministic random generator so the tests never flake.
function seeded(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

describe("normalizeAnswer", () => {
    it("ignores case, spaces and punctuation", () => {
        expect(normalizeAnswer("  Re:Zero ")).toBe("rezero");
        expect(normalizeAnswer("Fate/Zero!")).toBe("fatezero");
    });

    it("folds full-width characters", () => {
        expect(normalizeAnswer("ＮＡＲＵＴＯ")).toBe("naruto");
    });

    it("keeps non-latin letters", () => {
        expect(normalizeAnswer("進撃の巨人")).toBe("進撃の巨人");
    });
});

describe("editDistance", () => {
    it("is 0 for identical strings", () => {
        expect(editDistance("naruto", "naruto", 2)).toBe(0);
    });

    it("counts one substitution, insertion and deletion as 1", () => {
        expect(editDistance("naruto", "naruta", 2)).toBe(1);
        expect(editDistance("naruto", "narut", 2)).toBe(1);
        expect(editDistance("naruto", "narruto", 2)).toBe(1);
    });

    it("counts swapped neighbours as 1", () => {
        expect(editDistance("naruto", "naurto", 2)).toBe(1);
    });

    it("gives up early when the length gap is above the limit", () => {
        expect(editDistance("ab", "abcdefgh", 2)).toBeGreaterThan(2);
    });
});

describe("maxTypos", () => {
    it("grows with the name length", () => {
        expect(maxTypos(3)).toBe(0);
        expect(maxTypos(4)).toBe(0);
        expect(maxTypos(6)).toBe(1);
        expect(maxTypos(12)).toBe(2);
        expect(maxTypos(30)).toBe(3);
    });
});

describe("isCorrectAnswer", () => {
    it("accepts the exact name, ignoring case and punctuation", () => {
        expect(isCorrectAnswer("to your eternity", "To Your Eternity", config)).toBe(true);
        expect(isCorrectAnswer("TO-YOUR ETERNITY!", "To Your Eternity", config)).toBe(true);
    });

    it("accepts alternative names", () => {
        expect(isCorrectAnswer("Fumetsu no Anata e", "To Your Eternity", config)).toBe(true);
        expect(isCorrectAnswer("shingeki no kyojin", "Attack on Titan", config)).toBe(true);
    });

    it("tolerates a typo in a long name", () => {
        expect(isCorrectAnswer("to your eternty", "To Your Eternity", config)).toBe(true);
    });

    it("tolerates swapped letters", () => {
        expect(isCorrectAnswer("naurto", "Naruto", config)).toBe(true);
    });

    it("rejects too many typos", () => {
        expect(isCorrectAnswer("xxxxureternity", "To Your Eternity", config)).toBe(false);
    });

    it("requires short names to be exact", () => {
        expect(isCorrectAnswer("aot", "Attack on Titan", config)).toBe(true);
        expect(isCorrectAnswer("aoz", "Attack on Titan", config)).toBe(false);
    });

    it("rejects a different franchise", () => {
        expect(isCorrectAnswer("bleach", "Naruto", config)).toBe(false);
    });

    it("rejects a guess that exactly names a different, similar franchise", () => {
        // "Tokyo Ghoul" is within 2 typos of "Tokyo Ghoul:re", but it is its own franchise.
        expect(isCorrectAnswer("Tokyo Ghoul", "Tokyo Ghoul:re", config)).toBe(false);
        expect(isCorrectAnswer("Tokyo Ghoul:re", "Tokyo Ghoul:re", config)).toBe(true);
        expect(isCorrectAnswer("Tokyo Ghoul", "Tokyo Ghoul", config)).toBe(true);
    });

    it("rejects empty and punctuation-only guesses", () => {
        expect(isCorrectAnswer("", "Naruto", config)).toBe(false);
        expect(isCorrectAnswer("!!!", "Naruto", config)).toBe(false);
    });
});

describe("getAnimeSuggestions", () => {
    it("returns nothing for very short queries", () => {
        expect(getAnimeSuggestions("na", config)).toEqual([]);
    });

    it("finds titles by prefix", () => {
        expect(getAnimeSuggestions("naru", config)[0]).toBe("Naruto");
    });

    it("finds 'To Your Eternity' from 'yo your'", () => {
        expect(getAnimeSuggestions("yo your", config)[0]).toBe("To Your Eternity");
    });

    it("finds titles with a typo", () => {
        expect(getAnimeSuggestions("narto", config)).toContain("Naruto");
    });

    it("matches alternative names but suggests the main title", () => {
        expect(getAnimeSuggestions("shingeki", config)[0]).toBe("Attack on Titan");
    });

    it("returns nothing for gibberish", () => {
        expect(getAnimeSuggestions("zzzzzzzz", config)).toEqual([]);
    });

    it("never returns more than 5 results", () => {
        const many: AnimeConfig = {};
        for (let i = 0; i < 12; i++) {
            many[`Tokyo Story ${i}`] = { alternative_names: [], slugs: [] };
        }

        expect(getAnimeSuggestions("tokyo", many).length).toBeLessThanOrEqual(5);
    });
});

describe("speedPoints", () => {
    it("starts at the excerpt length", () => {
        expect(speedPoints(10, 0)).toBe(10);
        expect(speedPoints(10, 999)).toBe(10);
    });

    it("loses one point per full second", () => {
        expect(speedPoints(10, 1000)).toBe(9);
        expect(speedPoints(10, 4500)).toBe(6);
    });

    it("never goes below 1", () => {
        expect(speedPoints(10, 10_000)).toBe(1);
        expect(speedPoints(10, 60_000)).toBe(1);
    });

    it("handles fractional durations", () => {
        expect(speedPoints(0.5, 0)).toBe(1);
        expect(speedPoints(2.5, 0)).toBe(3);
    });

    it("ignores negative elapsed time", () => {
        expect(speedPoints(10, -5000)).toBe(10);
    });
});

describe("sanitizeSettings", () => {
    it("falls back to defaults", () => {
        expect(sanitizeSettings({})).toEqual({
            mode: "first",
            totalRounds: 10,
            duration: 10,
            reflectionTime: 30,
            maxGuesses: 0,
            randomStart: false,
            speedScoring: false,
            hints: false,
            hintDelay: 10,
            hintInterval: 3
        });

        expect(sanitizeSettings(undefined).totalRounds).toBe(10);
    });

    it("clamps values to their limits", () => {
        const s = sanitizeSettings({
            totalRounds: 999,
            duration: 100,
            reflectionTime: 5,
            maxGuesses: 99
        });

        expect(s.totalRounds).toBe(50);
        expect(s.duration).toBe(60);
        expect(s.reflectionTime).toBe(10);
        expect(s.maxGuesses).toBe(20);

        expect(sanitizeSettings({ totalRounds: -5 }).totalRounds).toBe(1);
        expect(sanitizeSettings({ duration: 0.1 }).duration).toBe(0.5);
        expect(sanitizeSettings({ reflectionTime: 500 }).reflectionTime).toBe(60);
    });

    it("accepts numeric strings and rejects garbage", () => {
        expect(sanitizeSettings({ totalRounds: "7" }).totalRounds).toBe(7);
        expect(sanitizeSettings({ maxGuesses: "abc" }).maxGuesses).toBe(0);
    });

    it("clamps the hint timings", () => {
        const low = sanitizeSettings({ hintDelay: -4, hintInterval: 0.2 });

        expect(low.hintDelay).toBe(1);
        expect(low.hintInterval).toBe(1);

        const high = sanitizeSettings({ hintDelay: 9999, hintInterval: 9999 });

        expect(high.hintDelay).toBe(120);
        expect(high.hintInterval).toBe(60);
    });

    it("only accepts known modes", () => {
        expect(sanitizeSettings({ mode: "everyone" }).mode).toBe("everyone");
        expect(sanitizeSettings({ mode: "hack" }).mode).toBe("first");
    });

    it("turns flags into booleans", () => {
        const s = sanitizeSettings({ randomStart: 1, speedScoring: 0 });

        expect(s.randomStart).toBe(true);
        expect(s.speedScoring).toBe(false);
    });
});

describe("roomCode", () => {
    it("has the expected length", () => {
        expect(roomCode()).toHaveLength(ROOM_CODE_LENGTH);
    });

    it("avoids look-alike characters", () => {
        for (let i = 0; i < 500; i++) {
            expect(roomCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
        }
    });

    it("does not repeat in practice", () => {
        const codes = new Set<string>();

        for (let i = 0; i < 2000; i++) codes.add(roomCode());

        expect(codes.size).toBeGreaterThanOrEqual(1990);
    });
});

describe("pickFranchise", () => {
    const playable = ["a", "b", "c", "d", "e"];

    it("uses every franchise before repeating one", () => {
        const used = new Set<string>();
        const rng = seeded(1);
        const picks: string[] = [];
        let last: string | undefined;

        for (let i = 0; i < playable.length; i++) {
            last = pickFranchise(playable, used, last, rng);
            picks.push(last);
        }

        expect(new Set(picks).size).toBe(playable.length);
    });

    it("never repeats the same franchise twice in a row", () => {
        const used = new Set<string>();
        const rng = seeded(42);
        let last: string | undefined;

        for (let i = 0; i < 200; i++) {
            const next = pickFranchise(playable, used, last, rng);

            expect(next).not.toBe(last);
            last = next;
        }
    });

    it("works with a single franchise", () => {
        const used = new Set<string>();

        expect(pickFranchise(["only"], used, undefined)).toBe("only");
        expect(pickFranchise(["only"], used, "only")).toBe("only");
    });

    it("throws when nothing is playable", () => {
        expect(() => pickFranchise([], new Set(), undefined)).toThrow();
    });
});


describe("hints", () => {
    it("hides every letter but keeps spaces", () => {
        expect(maskName("ONE PIECE", new Set())).toBe("___ _____");
    });

    it("reveals the chosen positions", () => {
        expect(maskName("ONE PIECE", new Set([0, 4]))).toBe("O__ P____");
    });

    it("keeps punctuation visible", () => {
        expect(maskName("Fate/Zero", new Set())).toBe("____/____");
        expect(maskName("Re:Zero", new Set())).toBe("__:____");
        expect(maskName("K-On!", new Set())).toBe("_-__!");
    });

    it("hides digits too", () => {
        expect(maskName("Mob Psycho 100", new Set())).toBe("___ ______ ___");
    });

    it("handles characters outside the basic plane", () => {
        expect(maskName("𠮷野家", new Set())).toBe("___");
        expect(maskName("𠮷野家", new Set([1]))).toBe("_野_");
    });

    it("orders only the letter positions, each once", () => {
        const order = hintOrder("ONE PIECE", seeded(7));

        expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
    });

    it("is reproducible with the same random source", () => {
        expect(hintOrder("Attack on Titan", seeded(3)))
            .toEqual(hintOrder("Attack on Titan", seeded(3)));
    });

    it("never reveals the whole name", () => {
        for (let total = 0; total <= 60; total++) {
            const limit = maxHintLetters(total);

            expect(limit).toBeLessThanOrEqual(total);
            if (total > 0) expect(limit).toBeLessThan(total);
        }

        expect(maxHintLetters(8)).toBe(4);
        expect(maxHintLetters(1)).toBe(0);
        expect(maxHintLetters(2)).toBe(1);
    });
});
