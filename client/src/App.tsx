import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import {
    LANG_KEY,
    detectLanguage,
    translate,
    translateServerMessage,
    type Key,
    type Lang,
    type Params
} from "./i18n";

type Player = {
    id: string;
    name: string;
    score: number;
    connected: boolean;
    guessed: boolean;
    guessesUsed: number;
    ready: boolean;
};

type Room = {
    code: string;
    hostId: string;
    phase: "lobby" | "loading" | "between" | "playing" | "finished";
    canLaunch: boolean;
    nextId: string | null;
    mode: "first" | "everyone";
    totalRounds: number;
    duration: number;
    round: number;
    remainingMs?: number;
    players: Player[];
    maxGuesses: number;
    reflectionTime: number;
    randomStart: boolean;
    speedScoring: boolean;
    hints: boolean;
    hintDelay: number;
    hintInterval: number;
    hint: string | null;
};

type ClipState = {
    url: string;
    status: "loading" | "ready" | "error";
    progress: number;
};

type GameSettings = {
    name: string;
    mode: "first" | "everyone";
    rounds: number;
    duration: number;
    reflectionTime: number;
    maxGuesses: number;
    volume: number;
    randomStart: boolean;
    speedScoring: boolean;
    hints: boolean;
    hintDelay: number;
    hintInterval: number;
};

type Translate = (key: Key, params?: Params) => string;

const RECONNECT_KEY = "animeBlindTestReconnect";
const SETTINGS_KEY = "animeBlindTestSettings";
const SOURCE_URL = "https://github.com/TheGallux/AnimeBlindTest";

const INVITE_PATH = /^\/invite\/([A-Za-z0-9]{6})\/?$/;

function inviteFromLocation(): string {
    const match = window.location.pathname.match(INVITE_PATH);

    return match ? match[1].toUpperCase() : "";
}

export default function App() {
    // --------------------------------------------------
    // Refs
    // --------------------------------------------------

    const socketRef = useRef<Socket | null>(null);
    const audioRef = useRef<HTMLAudioElement>(null);
    const soundContextRef = useRef<AudioContext | null>(null);
    const guessInputRef = useRef<HTMLInputElement>(null);

    // Downloaded clips waiting to be played: clip id -> object URL.
    const pendingMediaRef = useRef<Map<string, string>>(new Map());
    // Clip ids currently being downloaded (avoids duplicate downloads).
    const inflightRef = useRef<Set<string>>(new Set());
    const currentMediaRef = useRef<string | null>(null);

    // --------------------------------------------------
    // State
    // --------------------------------------------------

    const [lang, setLang] = useState<Lang>(detectLanguage);

    const [name, setName] = useState("");
    const [code, setCode] = useState(inviteFromLocation);
    const [inviteCode, setInviteCode] = useState(inviteFromLocation);
    const [copied, setCopied] = useState<"" | "code" | "link">("");
    const [volume, setVolume] = useState(0.3);

    const [myId, setMyId] = useState("");
    const [room, setRoom] = useState<Room | null>(null);
    const [isHost, setIsHost] = useState(false);

    const [mode, setMode] = useState<"first" | "everyone">("first");
    const [rounds, setRounds] = useState(50);
    const [duration, setDuration] = useState(30);
    const [reflectionTime, setReflectionTime] = useState(30);
    const [maxGuesses, setMaxGuesses] = useState(1);
    const [randomStart, setRandomStart] = useState(false);
    const [speedScoring, setSpeedScoring] = useState(false);
    const [hints, setHints] = useState(false);
    const [hintDelay, setHintDelay] = useState(10);
    const [hintInterval, setHintInterval] = useState(3);

    const [localDeadline, setLocalDeadline] = useState<number | null>(null);
    const [guess, setGuess] = useState("");
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [activeSuggestion, setActiveSuggestion] = useState(-1);
    const [roundWinners, setRoundWinners] = useState<string[]>([]);

    const [settingsLoaded, setSettingsLoaded] = useState(false);

    const [notice, setNotice] = useState("");
    const [answer, setAnswer] = useState("");
    const [openingTitle, setOpeningTitle] = useState("");
    const [answerImage, setAnswerImage] = useState("");

    const [mediaUrl, setMediaUrl] = useState("");
    const [timeLeft, setTimeLeft] = useState(30);
    const [clipDuration, setClipDuration] = useState(10);

    const [audioNeedsGesture, setAudioNeedsGesture] = useState(false);

    const [clips, setClips] = useState<Record<string, ClipState>>({});

    // --------------------------------------------------
    // Translation
    // --------------------------------------------------

    // Socket handlers are registered once, so they read the language
    // through a ref to always see the current one.
    const langRef = useRef<Lang>(lang);
    langRef.current = lang;

    const t: Translate = (key, params) => translate(lang, key, params);
    const tr: Translate = (key, params) => translate(langRef.current, key, params);

    const changeLanguage = (next: Lang) => {
        setLang(next);

        try {
            localStorage.setItem(LANG_KEY, next);
        } catch {
            // Storage unavailable: the choice just won't be remembered.
        }
    };

    useEffect(() => {
        document.documentElement.lang = lang;
    }, [lang]);

    // --------------------------------------------------
    // Derived values
    // --------------------------------------------------

    const me = room?.players.find(player => player.id === myId);

    const sortedPlayers = [...(room?.players ?? [])].sort(
        (a, b) => b.score - a.score
    );

    const connectedPlayers = room?.players.filter(p => p.connected) ?? [];
    const readyCount = connectedPlayers.filter(p => p.ready).length;
    const isFinalBetween =
        room?.phase === "between" && room.round >= room.totalRounds;
    const preparingNext = room?.phase === "loading" ||
        (room?.phase === "between" && !isFinalBetween);
    const nextClip = room?.nextId ? clips[room.nextId] : undefined;

    const guessesLabel = (n: number) =>
        n === 1 ? t("oneGuess") : t("manyGuesses", { n });

    const unlockAudio = async () => {
        try {
            if (!soundContextRef.current) {
                soundContextRef.current = new AudioContext();
            }

            if (soundContextRef.current.state === "suspended") {
                await soundContextRef.current.resume();
            }

            console.log("[Audio] Successfully unlocked");
            return true;
        } catch (error) {
            console.error("[Audio] Unlock failed:", error);
            return false;
        }
    };

    // --------------------------------------------------
    // Audio notification sounds
    // --------------------------------------------------

    const playGuessSound = (correct: boolean) => {
        const ctx = soundContextRef.current;

        if (!ctx || ctx.state !== "running") return;

        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();

        oscillator.connect(gain);
        gain.connect(ctx.destination);

        const now = ctx.currentTime;

        oscillator.type = correct ? "sine" : "square";

        oscillator.frequency.setValueAtTime(
            correct ? 660 : 180,
            now
        );

        if (correct) {
            oscillator.frequency.setValueAtTime(880, now + 0.12);
        }

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.2, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

        oscillator.start(now);
        oscillator.stop(now + 0.32);
    };

    // --------------------------------------------------
    // Audio volume control
    // --------------------------------------------------

    useEffect(() => {
        const audio = audioRef.current;

        if (!audio) return;

        audio.volume = volume;
    }, [volume, mediaUrl, room?.phase]);

    // --------------------------------------------------
    // Load and save settings
    // --------------------------------------------------

    useEffect(() => {
        const saved = localStorage.getItem(SETTINGS_KEY);

        if (saved) {
            try {
                const settings = JSON.parse(saved) as Partial<GameSettings>;

                if (settings.name !== undefined) setName(settings.name);
                if (settings.mode) setMode(settings.mode);
                if (settings.rounds !== undefined) setRounds(settings.rounds);
                if (settings.duration !== undefined) setDuration(settings.duration);

                if (settings.reflectionTime !== undefined) {
                    setReflectionTime(settings.reflectionTime);
                }

                if (settings.maxGuesses !== undefined) {
                    setMaxGuesses(settings.maxGuesses);
                }

                if (settings.volume !== undefined) {
                    setVolume(Math.max(0, Math.min(1, settings.volume)));
                }
                if (settings.randomStart !== undefined) setRandomStart(settings.randomStart);
                if (settings.speedScoring !== undefined) setSpeedScoring(settings.speedScoring);
                if (settings.hints !== undefined) setHints(settings.hints);
                if (settings.hintDelay !== undefined) setHintDelay(settings.hintDelay);
                if (settings.hintInterval !== undefined) setHintInterval(settings.hintInterval);
            } catch (error) {
                console.error("[Settings] Failed to load:", error);
                localStorage.removeItem(SETTINGS_KEY);
            }
        }

        setSettingsLoaded(true);
    }, []);

    useEffect(() => {
        if (!settingsLoaded) return;

        const settings: GameSettings = {
            name,
            mode,
            rounds,
            duration,
            reflectionTime,
            maxGuesses,
            volume,
            randomStart,
            speedScoring,
            hints,
            hintDelay,
            hintInterval
        };

        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

        console.log("[Settings] Saved:", settings);
    }, [
        settingsLoaded,
        name,
        mode,
        rounds,
        duration,
        reflectionTime,
        maxGuesses,
        volume,
        randomStart,
        speedScoring,
        hints,
        hintDelay,
        hintInterval
    ]);

    const settingsPatch = (patch: Record<string, unknown>) =>
        socketRef.current?.emit("room:settings", patch);

    const kickPlayer = (id: string, playerName: string) => {
        if (window.confirm(t("confirmRemove", { name: playerName }))) {
            socketRef.current?.emit("player:kick", { playerId: id });
        }
    };

    const copyText = (text: string, kind: "code" | "link") => {
        void navigator.clipboard?.writeText(text);
        setCopied(kind);
        window.setTimeout(() => setCopied(""), 1500);
    };

    // --------------------------------------------------
    // Autocomplete
    // --------------------------------------------------

    useEffect(() => {
        if (guess.trim().length < 3 || room?.phase !== "playing") {
            setSuggestions([]);
            setActiveSuggestion(-1);
            return;
        }

        socketRef.current?.emit("autocomplete:search", {
            query: guess
        });
    }, [guess, room?.phase]);

    const hasGuessed = !!me?.guessed;

    useEffect(() => {
        if (room?.phase === "playing" && !hasGuessed) {
            guessInputRef.current?.focus();
        }
    }, [room?.phase, room?.round, hasGuessed]);

    const selectSuggestion = (value: string) => {
        setGuess(value);
        setSuggestions([]);
        setActiveSuggestion(-1);
    };

    const handleGuessKeyDown = (
        event: React.KeyboardEvent<HTMLInputElement>
    ) => {
        if (event.key === "ArrowDown" && suggestions.length > 0) {
            event.preventDefault();

            setActiveSuggestion(current =>
                current >= suggestions.length - 1 ? 0 : current + 1
            );
        }

        if (event.key === "ArrowUp" && suggestions.length > 0) {
            event.preventDefault();

            setActiveSuggestion(current =>
                current <= 0 ? suggestions.length - 1 : current - 1
            );
        }

        if (
            event.key === "Enter" &&
            activeSuggestion >= 0 &&
            suggestions[activeSuggestion]
        ) {
            event.preventDefault();
            selectSuggestion(suggestions[activeSuggestion]);
        }

        if (event.key === "Escape") {
            setSuggestions([]);
            setActiveSuggestion(-1);
        }
    };

    // --------------------------------------------------
    // Clip preloading
    // --------------------------------------------------

    const preloadMedia = async (url: string, id: string, attempt = 1) => {
        // Already downloaded (e.g. after a socket reconnect): just confirm it.
        if (pendingMediaRef.current.has(id)) {
            socketRef.current?.emit("media:ready", { id });
            return;
        }

        // Already downloading: don't start a second download.
        if (inflightRef.current.has(id)) return;

        inflightRef.current.add(id);

        const update = (patch: Partial<ClipState>) =>
            setClips(c => {
                const current: ClipState =
                    c[id] ?? { url, status: "loading", progress: 0 };

                return { ...c, [id]: { ...current, ...patch } };
            });

        update({ status: "loading", progress: 0 });

        try {
            const response = await fetch(url);

            if (!response.ok || !response.body) {
                throw new Error(`HTTP ${response.status}`);
            }

            const total = Number(response.headers.get("content-length")) || 0;
            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let received = 0;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                chunks.push(value);
                received += value.length;

                if (total) {
                    update({ progress: Math.round((received / total) * 100) });
                }
            }

            const blob = new Blob(chunks as BlobPart[], {
                type: response.headers.get("content-type") || "audio/mpeg"
            });

            pendingMediaRef.current.set(id, URL.createObjectURL(blob));

            update({ status: "ready", progress: 100 });
            socketRef.current?.emit("media:ready", { id });
        } catch (error) {
            console.error(`[Preload] Failed (attempt ${attempt}):`, error);

            if (attempt < 3) {
                setTimeout(() => void preloadMedia(url, id, attempt + 1), 1500 * attempt);
            } else {
                update({ status: "error" });
            }
        } finally {
            inflightRef.current.delete(id);
        }
    };

    const retryPreload = (id: string) => {
        const clip = clips[id];
        if (clip) void preloadMedia(clip.url, id);
    };

    const applyRoom = (next: Room) => {
        setRoom(next);
        setLocalDeadline(
            next.remainingMs != null ? Date.now() + next.remainingMs : null
        );
    };

    // --------------------------------------------------
    // Socket.IO connection
    // --------------------------------------------------

    useEffect(() => {
        const socket = io();

        socketRef.current = socket;

        socket.on("connect", () => {
            console.log("[Socket.IO] Connected:", socket.id);

            const saved = localStorage.getItem(RECONNECT_KEY);
            const invite = inviteFromLocation();

            if (saved) {
                try {
                    const credentials = JSON.parse(saved);

                    if (invite && String(credentials.code).toUpperCase() !== invite) {
                        // The link points to another room: leave the old session behind.
                        localStorage.removeItem(RECONNECT_KEY);
                        setNotice("");
                    } else {
                        socket.emit("player:reconnect", credentials);
                        setNotice(tr("reconnecting"));
                    }
                } catch {
                    localStorage.removeItem(RECONNECT_KEY);
                }
            } else {
                setNotice("");
            }
        });

        socket.on("connect_error", error => {
            console.error("[Socket.IO] Connection failed:", error.message);
            setNotice(tr("serverFailed"));
        });

        socket.on("autocomplete:results", (results: string[]) => {
            setSuggestions(results);
            setActiveSuggestion(-1);
        });

        socket.on("guess:activity", ({ correct }: { correct: boolean }) => {
            playGuessSound(correct);
        });

        socket.on(
            "room:joined",
            ({
                room: joinedRoom,
                isHost: host,
                reconnectToken,
                playerId
            }: {
                room: Room;
                isHost: boolean;
                reconnectToken: string;
                playerId: string;
            }) => {
                applyRoom(joinedRoom);
                setIsHost(host);
                setMyId(playerId);
                setInviteCode("");
                window.history.replaceState(null, "", "/");
                setNotice("");
                setAnswer("");
                setOpeningTitle("");
                setAnswerImage("");
                setGuess("");

                localStorage.setItem(
                    RECONNECT_KEY,
                    JSON.stringify({
                        code: joinedRoom.code,
                        reconnectToken
                    })
                );
            }
        );

        socket.on("room:update", (updatedRoom: Room) => {
            applyRoom(updatedRoom);
        });

        socket.on("app:error", (message: string) => {
            setNotice(translateServerMessage(langRef.current, message));
        });

        socket.on(
            "round:started",
            ({ round, totalRounds, remainingMs, duration: clipLength }: any) => {
                setAnswer("");
                setOpeningTitle("");
                setAnswerImage("");

                setGuess("");
                setSuggestions([]);
                setActiveSuggestion(-1);

                setClipDuration(clipLength || 10);

                setNotice(tr("roundOf", { round, total: totalRounds }));

                setTimeLeft(Math.ceil(remainingMs / 1000));
            }
        );

        socket.on("media:preload", ({ url, id }: { url: string; id: string }) => {
            void preloadMedia(url, id);
        });

        socket.on("media:play", ({ id }: { id: string }) => {
            const objectUrl = pendingMediaRef.current.get(id);

            if (!objectUrl) {
                setNotice(tr("notDownloaded"));
                return;
            }

            pendingMediaRef.current.delete(id);

            if (currentMediaRef.current) {
                URL.revokeObjectURL(currentMediaRef.current);
            }

            currentMediaRef.current = objectUrl;

            setClips(c => {
                const { [id]: _removed, ...rest } = c;
                return rest;
            });

            setMediaUrl(objectUrl);
        });

        socket.on("media:replay", () => {
            const audio = audioRef.current;
            if (!audio) return;

            audio.currentTime = 0;

            void audio.play()
                .then(() => setAudioNeedsGesture(false))
                .catch(error => {
                    console.error("[Audio] Replay failed:", error);
                    setAudioNeedsGesture(true);
                    setNotice(tr("clickPlayStart"));
                });
        });

        socket.on(
            "round:ended",
            ({
                answer: revealedAnswer,
                themeTitle,
                imageUrl,
                final,
                winners
            }: {
                answer: string;
                themeTitle: string;
                imageUrl: string | null;
                final: boolean;
                winners: string[];
            }) => {
                setGuess("");
                setSuggestions([]);
                setActiveSuggestion(-1);
                setRoundWinners(winners ?? []);

                setAnswer(revealedAnswer);
                setOpeningTitle(themeTitle || "");
                setAnswerImage(imageUrl || "");

                setNotice(
                    final
                        ? tr("gameFinished")
                        : tr("roundFinished")
                );
            }
        );

        socket.on(
            "guess:result",
            ({
                correct,
                message
            }: {
                correct: boolean;
                message: string;
            }) => {
                setNotice(translateServerMessage(langRef.current, message));

                if (correct) {
                    setGuess("");
                    setSuggestions([]);
                    setActiveSuggestion(-1);
                }
                else {
                    setTimeout(() => {
                        guessInputRef.current?.focus();
                    }, 50);
                }
            }
        );

        socket.on("session:expired", (message: string) => {
            localStorage.removeItem(RECONNECT_KEY);
            setRoom(null);
            setNotice(translateServerMessage(langRef.current, message));
        });

        socket.on("host:disconnected", () => {
            setNotice(tr("hostDisconnected"));
        });

        return () => {
            socket.disconnect();
            socketRef.current = null;
        };
    }, []);

    // --------------------------------------------------
    // Round timer
    // --------------------------------------------------

    useEffect(() => {
        if (!localDeadline || room?.phase !== "playing") return;

        const tick = () =>
            setTimeLeft(
                Math.max(0, Math.ceil((localDeadline - Date.now()) / 1000))
            );

        tick();
        const timer = window.setInterval(tick, 200);

        return () => window.clearInterval(timer);
    }, [localDeadline, room?.phase]);

    // --------------------------------------------------
    // Audio playback
    // --------------------------------------------------

    useEffect(() => {
        if (!mediaUrl || room?.phase !== "playing") return;

        const audio = audioRef.current;
        if (!audio) return;

        audio.src = mediaUrl;
        audio.currentTime = 0;

        void audio.play()
            .then(() => {
                setAudioNeedsGesture(false);
                console.log("[Audio] Playback started");
            })
            .catch(error => {
                console.error("[Audio] Playback failed:", error);

                setAudioNeedsGesture(true);
                setNotice(tr("clickPlayEnable"));
            });
    }, [mediaUrl, room?.phase]);

    // --------------------------------------------------
    // Actions
    // --------------------------------------------------

    const createRoom = () => {
        if (!name.trim()) {
            setNotice(t("chooseUsername"));
            return;
        }

        void unlockAudio();

        socketRef.current?.emit("room:create", {
            name: name.trim(),
            mode,
            totalRounds: rounds,
            duration,
            reflectionTime,
            maxGuesses,
            randomStart,
            speedScoring,
            hints,
            hintDelay,
            hintInterval
        });
    };

    const joinRoom = () => {
        if (!name.trim()) {
            setNotice(t("chooseUsername"));
            return;
        }

        void unlockAudio();

        socketRef.current?.emit("room:join", {
            name: name.trim(),
            code: code.trim().toUpperCase()
        });
    };

    const joinInvite = () => {
        if (!name.trim()) {
            setNotice(t("chooseUsername"));
            return;
        }

        void unlockAudio();

        socketRef.current?.emit("room:join", {
            name: name.trim(),
            code: inviteCode
        });
    };

    const dismissInvite = () => {
        setInviteCode("");
        setCode("");
        window.history.replaceState(null, "", "/");
    };

    const submitGuess = (event: React.FormEvent) => {
        event.preventDefault();

        setSuggestions([]);
        setActiveSuggestion(-1);

        if (!guess.trim()) return;

        socketRef.current?.emit("guess:submit", {
            guess: guess.trim()
        });
    };

    const leaveRoom = () => {
        localStorage.removeItem(RECONNECT_KEY);
        window.location.reload();
    };

    const replayAudio = () => {
        socketRef.current?.emit("game:replay");
    };

    const skipRound = () => {
        socketRef.current?.emit("round:skip");
    };

    const nextRound = () => {
        socketRef.current?.emit("round:next");
    };

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Enter" || event.isComposing || event.repeat) {
                return;
            }

            if (
                (room?.phase === "between" || room?.phase === "loading") &&
                isHost
            ) {
                event.preventDefault();
                event.stopPropagation();

                if (room.phase === "between" && room.round >= room.totalRounds) {
                    socketRef.current?.emit("game:show-leaderboard");
                } else if (room.canLaunch) {
                    socketRef.current?.emit("round:next");
                }
            }
        };

        window.addEventListener("keydown", handleKeyDown, true);

        return () => {
            window.removeEventListener("keydown", handleKeyDown, true);
        };
    }, [room, isHost]);

    const restartGame = () => {
        socketRef.current?.emit("game:restart");
    };

    // --------------------------------------------------
    // Reusable pieces
    // --------------------------------------------------

    const renderFinalLeaderboard = () => (
        <div className="panel final-leaderboard">
            <span className="eyebrow">{t("gameOver")}</span>
            <h2>{t("finalLeaderboard")}</h2>

            {sortedPlayers.map((player, index) => (
                <div
                    className={`final-player rank-${index + 1}`}
                    key={player.id}
                >
                    <span className="final-rank">
                        {index === 0 ? "🏆" : `#${index + 1}`}
                    </span>

                    <span className="avatar">
                        {player.name.slice(0, 1).toUpperCase()}
                    </span>

                    <div className="final-identity">
                        <b>{player.name}</b>
                        <small>
                            {index === 0 ? t("winner") : t("player")}
                        </small>
                    </div>

                    <strong>{player.score}</strong>
                </div>
            ))}

            {isHost && (
                <button className="primary" onClick={restartGame}>
                    {t("playAgain")} <span>↻</span>
                </button>
            )}
        </div>
    );

    const renderLobbySettings = () => {
        if (!room) return null;

        if (!isHost) {
            const parts = [
                room.mode === "first" ? t("summaryFirst") : t("summaryEveryone"),
                t("summaryRounds", { n: room.totalRounds }),
                t("summaryExcerpt", { n: room.duration }),
                t("summaryAnswer", { n: room.reflectionTime })
            ];

            if (room.randomStart) parts.push(t("summaryRandom"));
            if (room.speedScoring) parts.push(t("summarySpeed"));
            if (room.hints) parts.push(t("summaryHints"));

            return <p className="muted">{parts.join(" · ")}</p>;
        }

        return (
            <div className="lobby-settings">
                <div className="modegrid">
                    <button
                        type="button"
                        className={room.mode === "first" ? "choice active" : "choice"}
                        onClick={() => settingsPatch({ mode: "first" })}
                    >
                        <b>{t("modeFirst")}</b>
                    </button>

                    <button
                        type="button"
                        className={room.mode === "everyone" ? "choice active" : "choice"}
                        onClick={() => settingsPatch({ mode: "everyone" })}
                    >
                        <b>{t("modeEveryone")}</b>
                    </button>
                </div>

                <div className="row">
                    <div>
                        <label>{t("rounds")}</label>
                        <select
                            value={room.totalRounds}
                            onChange={e => settingsPatch({ totalRounds: Number(e.target.value) })}
                        >
                            {[5, 10, 15, 20, 25, 30, 40, 50].map(n => (
                                <option key={n} value={n}>{n}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label>{t("excerptDuration")}</label>
                        <select
                            value={room.duration}
                            onChange={e => settingsPatch({ duration: Number(e.target.value) })}
                        >
                            {[0.5, 1, 3, 5, 10, 15, 20, 30, 45, 60].map(n => (
                                <option key={n} value={n}>{t("secondsShort", { n })}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="row">
                    <div>
                        <label>{t("reflectionTime")}</label>
                        <select
                            value={room.reflectionTime}
                            onChange={e => settingsPatch({ reflectionTime: Number(e.target.value) })}
                        >
                            {[10, 15, 20, 30, 45, 60].map(n => (
                                <option key={n} value={n}>{t("seconds", { n })}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label>{t("maxGuesses")}</label>
                        <select
                            value={room.maxGuesses}
                            onChange={e => settingsPatch({ maxGuesses: Number(e.target.value) })}
                        >
                            <option value={0}>{t("unlimited")}</option>
                            {[1, 2, 3, 5, 10, 20].map(n => (
                                <option key={n} value={n}>{guessesLabel(n)}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="modegrid">
                    <button
                        type="button"
                        className={room.randomStart ? "choice active" : "choice"}
                        aria-pressed={room.randomStart}
                        onClick={() => settingsPatch({ randomStart: !room.randomStart })}
                    >
                        <b>{t("randomStart")}</b>
                    </button>

                    <button
                        type="button"
                        className={room.speedScoring ? "choice active" : "choice"}
                        aria-pressed={room.speedScoring}
                        onClick={() => settingsPatch({ speedScoring: !room.speedScoring })}
                    >
                        <b>{t("speedPoints")}</b>
                    </button>
                </div>

                <HintSettings
                    t={t}
                    enabled={room.hints}
                    delay={room.hintDelay}
                    interval={room.hintInterval}
                    onEnabled={value => settingsPatch({ hints: value })}
                    onDelay={value => settingsPatch({ hintDelay: value })}
                    onInterval={value => settingsPatch({ hintInterval: value })}
                />
            </div>
        );
    };

    // --------------------------------------------------
    // Main render
    // --------------------------------------------------

    return (
        <main className="shell">
            <header>
                <div className="brand">
                    <span className="brand-icon">音</span>

                    <div>
                        <b>OP BLIND TEST</b>
                        <small>{t("tagline")}</small>
                    </div>
                </div>

                <div className="header-tools">
                    <span className="pill">{t("pill")}</span>

                    <div className="lang" role="group" aria-label={t("language")}>
                        {(["en", "fr"] as Lang[]).map(option => (
                            <button
                                key={option}
                                type="button"
                                className={lang === option ? "active" : ""}
                                aria-pressed={lang === option}
                                onClick={() => changeLanguage(option)}
                            >
                                {option.toUpperCase()}
                            </button>
                        ))}
                    </div>
                </div>
            </header>

            {/* HOME SCREEN */}
            {!room && (
                <section className="home">
                    <div className="hero">
                        <div className="eyebrow">
                            {t("heroEyebrow")}
                        </div>

                        <h1>
                            {t("heroTitle1")}
                            <br />
                            <em>{t("heroTitle2")}</em>
                        </h1>

                        <p>
                            {t("heroText")}
                        </p>
                    </div>

                    <div className="panel setup">
                        <label>{t("username")}</label>

                        <input
                            value={name}
                            onChange={event => setName(event.target.value)}
                            maxLength={20}
                            placeholder={t("usernamePlaceholder")}
                        />

                        {inviteCode && (
                            <div className="invite">
                                <span className="eyebrow">{t("inviteEyebrow")}</span>

                                <p>{t("inviteText", { code: inviteCode })}</p>

                                <button className="primary full" autoFocus onClick={joinInvite}>
                                    {t("inviteJoin", { code: inviteCode })} <span>→</span>
                                </button>

                                <button type="button" className="quiet" onClick={dismissInvite}>
                                    {t("inviteDismiss")}
                                </button>

                                {notice && <p className="notice">{notice}</p>}
                            </div>
                        )}

                        <div className="divider" />

                        <h3>{t("createRoomTitle")}</h3>

                        <label>{t("gameMode")}</label>

                        <div className="modegrid">
                            <button
                                className={
                                    mode === "first"
                                        ? "choice active"
                                        : "choice"
                                }
                                onClick={() => setMode("first")}
                            >
                                <b>{t("modeFirst")}</b>
                                <small>
                                    {t("modeFirstText")}
                                </small>
                            </button>

                            <button
                                className={
                                    mode === "everyone"
                                        ? "choice active"
                                        : "choice"
                                }
                                onClick={() => setMode("everyone")}
                            >
                                <b>{t("modeEveryone")}</b>
                                <small>
                                    {t("modeEveryoneText")}
                                </small>
                            </button>
                        </div>

                        <div className="row">
                            <div>
                                <label>{t("rounds")}</label>

                                <select
                                    value={rounds}
                                    onChange={event =>
                                        setRounds(Number(event.target.value))
                                    }
                                >
                                    {[5, 10, 15, 20, 25, 30, 40, 50].map(n => (
                                        <option key={n} value={n}>
                                            {n}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label>{t("excerptDuration")}</label>

                                <select
                                    value={duration}
                                    onChange={event =>
                                        setDuration(Number(event.target.value))
                                    }
                                >
                                    {[0.5, 1, 3, 5, 10, 15, 20, 30, 45, 60].map(n => (
                                        <option key={n} value={n}>
                                            {t("secondsShort", { n })}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="row">
                            <div>
                                <label>{t("reflectionTime")}</label>

                                <select
                                    value={reflectionTime}
                                    onChange={event =>
                                        setReflectionTime(
                                            Number(event.target.value)
                                        )
                                    }
                                >
                                    {[10, 15, 20, 30, 45, 60].map(seconds => (
                                        <option
                                            key={seconds}
                                            value={seconds}
                                        >
                                            {t("seconds", { n: seconds })}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label>{t("maxGuesses")}</label>

                                <select
                                    value={maxGuesses}
                                    onChange={event =>
                                        setMaxGuesses(
                                            Number(event.target.value)
                                        )
                                    }
                                >
                                    <option value={0}>{t("unlimited")}</option>
                                    {[1, 2, 3, 5, 10, 20].map(n => (
                                        <option key={n} value={n}>
                                            {guessesLabel(n)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="modegrid">
                            <button
                                type="button"
                                className={randomStart ? "choice active" : "choice"}
                                aria-pressed={randomStart}
                                onClick={() => setRandomStart(value => !value)}
                            >
                                <b>{t("randomStart")}</b>
                                <small>
                                    {randomStart
                                        ? t("randomStartOn")
                                        : t("randomStartOff")}
                                </small>
                            </button>

                            <button
                                type="button"
                                className={speedScoring ? "choice active" : "choice"}
                                aria-pressed={speedScoring}
                                onClick={() => setSpeedScoring(value => !value)}
                            >
                                <b>{t("speedPoints")}</b>
                                <small>
                                    {speedScoring
                                        ? t("speedPointsOn")
                                        : t("speedPointsOff")}
                                </small>
                            </button>
                        </div>

                        <HintSettings
                            t={t}
                            enabled={hints}
                            delay={hintDelay}
                            interval={hintInterval}
                            onEnabled={setHints}
                            onDelay={setHintDelay}
                            onInterval={setHintInterval}
                        />

                        <button
                            className="primary full"
                            onClick={createRoom}
                        >
                            {t("createPrivateRoom")} <span>→</span>
                        </button>

                        <div className="divider" />

                        <h3>{t("joinRoomTitle")}</h3>

                        <div className="joinrow">
                            <input
                                value={code}
                                onChange={event =>
                                    setCode(event.target.value.toUpperCase())
                                }
                                maxLength={6}
                                placeholder={t("roomCodePlaceholder")}
                            />

                            <button
                                className="secondary"
                                onClick={joinRoom}
                            >
                                {t("joinRoom")}
                            </button>
                        </div>

                        {notice && !inviteCode && <p className="notice">{notice}</p>}
                    </div>
                </section>
            )}

            {/* ROOM SCREEN */}
            {room && (
                <section className="game">
                    {/* Room header */}
                    <div className="gamebar">
                        <div>
                            <span className="eyebrow">{t("roomCode")}</span>
                            <strong className="roomcode">
                                {room.code}
                            </strong>

                            <button
                                className="copy"
                                onClick={() => copyText(room.code, "code")}
                            >
                                {copied === "code" ? t("copied") : t("copy")}
                            </button>

                            <button
                                className="copy"
                                onClick={() =>
                                    copyText(
                                        `${window.location.origin}/invite/${room.code}`,
                                        "link"
                                    )
                                }
                            >
                                {copied === "link" ? t("copied") : t("copyInvite")}
                            </button>
                        </div>

                        <div className="roundcount">
                            {room.phase === "lobby"
                                ? t("lobbyLabel")
                                : room.phase === "finished"
                                    ? t("finalResults")
                                    : t("roundCount", { n: room.round, total: room.totalRounds })}
                        </div>

                        <button className="quiet" onClick={leaveRoom}>
                            {t("leaveRoom")}
                        </button>
                    </div>

                    {/* FINAL LEADERBOARD */}
                    {room.phase === "finished" && (
                        <section className="final-screen">
                            {renderFinalLeaderboard()}
                        </section>
                    )}

                    {/* LOBBY */}
                    {room.phase === "lobby" && (
                        <div className="panel lobby">
                            <div className="eyebrow">
                                {t("crewAssembling")}
                            </div>

                            <h2>
                                {t("waitingForPlayers")}
                                <span className="dot">.</span>
                            </h2>

                            <p>
                                {t("shareCode")}
                            </p>

                            <div className="players">
                                {room.players.map(player => (
                                    <div className="player" key={player.id}>
                                        <span className="avatar">
                                            {player.name
                                                .slice(0, 1)
                                                .toUpperCase()}
                                        </span>

                                        <b>{player.name}</b>

                                        {isHost && player.id !== room.hostId && (
                                            <button
                                                type="button"
                                                className="quiet"
                                                title={t("removePlayer")}
                                                onClick={() => kickPlayer(player.id, player.name)}
                                            >
                                                ✕
                                            </button>
                                        )}
                                        {player.id === room.hostId && (
                                            <span className="hosttag">
                                                {t("hostTag")}
                                            </span>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {renderLobbySettings()}

                            {isHost ? (
                                <button
                                    className="primary"
                                    onClick={() =>
                                        socketRef.current?.emit("game:start")
                                    }
                                >
                                    {t("startGame")} <span>→</span>
                                </button>
                            ) : (
                                <p className="muted">
                                    {t("waitingForHost")}
                                </p>
                            )}
                        </div>
                    )}

                    {/* ACTIVE GAME */}
                    {(room.phase === "playing" ||
                      room.phase === "loading" ||
                      room.phase === "between") && (
                        <div className="playgrid">
                            <div className="panel stage">
                                <div className="stagehead">
                                    <span className="eyebrow">
                                        {room.phase === "playing"
                                            ? t("nowPlaying")
                                            : room.phase === "loading"
                                                ? t("getReady")
                                                : t("roundComplete")}
                                    </span>

                                    <span className="timer">
                                        {room.phase === "playing"
                                            ? t("secondsShort", { n: timeLeft })
                                            : "-"}
                                    </span>
                                </div>

                                <div className="disc">
                                    <div className="discinner">♪</div>
                                </div>

                                <h2>
                                    {room.phase === "playing"
                                        ? t("nameThatAnime")
                                        : room.phase === "loading"
                                            ? t("downloadingOpening")
                                            : t("niceRound")}
                                </h2>

                                <p>
                                    {room.phase === "playing"
                                        ? t("listenPrompt")
                                        : t("waitingNextRound")}
                                </p>

                                {room.phase === "playing" && room.hint && (
                                    <div className="hint">{room.hint}</div>
                                )}

                                {/* Hidden audio player */}
                                <audio
                                    ref={audioRef}
                                    onTimeUpdate={event => {
                                        const audio = event.currentTarget;

                                        if (
                                            audio.currentTime >= clipDuration
                                        ) {
                                            audio.pause();
                                            audio.currentTime = 0;
                                        }
                                    }}
                                />

                                {/* Volume */}
                                <div className="volume-control">
                                    <span>🔈</span>
                                    <input
                                        id="volume-setting"
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.01"
                                        value={volume}
                                        onChange={event => setVolume(Number(event.target.value))}
                                    />
                                    <span>🔊</span>
                                </div>

                                {/* Fallback activate autoplay */}
                                {audioNeedsGesture && room.phase === "playing" && (
                                    <button
                                        className="primary"
                                        onClick={() => {
                                            const audio = audioRef.current;
                                            if (!audio) return;

                                            void audio.play()
                                                .then(() => {
                                                    setAudioNeedsGesture(false);
                                                    setNotice("");
                                                })
                                                .catch(error => {
                                                    console.error("[Audio] Manual playback failed:", error);
                                                    setNotice(t("unableToPlay"));
                                                });
                                        }}
                                    >
                                        {t("playOpening")}
                                    </button>
                                )}

                                {/* Host controls */}
                                {isHost && room.phase === "playing" && (
                                    <div className="host-controls">
                                        <button
                                            className="secondary replay"
                                            onClick={replayAudio}
                                        >
                                            {t("replayExcerpt")}
                                        </button>

                                        <button
                                            className="skip-button"
                                            onClick={skipRound}
                                        >
                                            {t("skipRound")}
                                        </button>
                                    </div>
                                )}

                                {/* Guess form */}
                                {room.phase === "playing" && (
                                    <form
                                        className="guessform"
                                        onSubmit={submitGuess}
                                    >
                                        <div className="autocomplete">
                                            <input
                                                type="text"
                                                value={guess}
                                                ref={guessInputRef}
                                                onChange={event =>
                                                    setGuess(event.target.value)
                                                }
                                                onKeyDown={handleGuessKeyDown}
                                                placeholder={t("guessPlaceholder")}
                                                autoComplete="off"
                                                disabled={!!me?.guessed}
                                                role="combobox"
                                                aria-autocomplete="list"
                                                aria-expanded={
                                                    suggestions.length > 0
                                                }
                                                autoCapitalize="off"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                enterKeyHint="send"
                                            />

                                            {suggestions.length > 0 &&
                                                !me?.guessed && (
                                                    <div
                                                        className="autocomplete-dropdown"
                                                        role="listbox"
                                                    >
                                                        {suggestions.map(
                                                            (suggestion, index) => (
                                                                <button
                                                                    key={suggestion}
                                                                    type="button"
                                                                    className={
                                                                        index ===
                                                                        activeSuggestion
                                                                            ? "autocomplete-option active"
                                                                            : "autocomplete-option"
                                                                    }
                                                                    role="option"
                                                                    aria-selected={
                                                                        index ===
                                                                        activeSuggestion
                                                                    }
                                                                    onMouseDown={event =>
                                                                        event.preventDefault()
                                                                    }
                                                                    onClick={() =>
                                                                        selectSuggestion(
                                                                            suggestion
                                                                        )
                                                                    }
                                                                >
                                                                    {suggestion}
                                                                </button>
                                                            )
                                                        )}
                                                    </div>
                                                )}
                                        </div>

                                        <button
                                            className="primary"
                                            type="submit"
                                            disabled={
                                                !!me?.guessed ||
                                                !guess.trim()
                                            }
                                        >
                                            {t("guessButton")}
                                        </button>
                                    </form>
                                )}

                                {me?.guessed &&
                                    room.phase === "playing" && (
                                        <div className="success">
                                            {t("youScored")}
                                        </div>
                                    )}

                                {/* Answer and anime artwork are only shown after the round */}
                                {answer && room.phase === "between" && (
                                    <div className="answer">
                                        {answerImage && (
                                            <img
                                                src={answerImage}
                                                alt={t("artworkAlt", { answer })}
                                                className="answer-image"
                                                loading="lazy"
                                            />
                                        )}

                                        <div className="answer-info">
                                            <div className="round-winners">
                                                <small>
                                                    {roundWinners.length > 1
                                                        ? t("winnerMany")
                                                        : t("winnerOne")}
                                                </small>

                                                {roundWinners.length > 0 ? (
                                                    <p>
                                                        <b>{roundWinners.join(", ")}</b>
                                                    </p>
                                                ) : (
                                                    <p>{t("nobodyGotIt")}</p>
                                                )}
                                            </div>

                                            <div>
                                                <small>{t("theAnswer")}</small>
                                                <p><b>{answer}</b></p>
                                            </div>

                                            {openingTitle && (
                                                <div>
                                                    <small>{t("opening")}</small>
                                                    <p>{openingTitle}</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Preload status */}
                                {preparingNext && (
                                    <div className="preload">
                                        <small>
                                            {nextClip?.status === "loading"
                                                ? t("preloadDownloading", { n: nextClip.progress })
                                                : nextClip?.status === "ready"
                                                    ? t("preloadReady")
                                                    : nextClip?.status === "error"
                                                        ? t("preloadFailed")
                                                        : t("preloadPreparing")}
                                        </small>

                                        <p>
                                            {t("playersReady", {
                                                ready: readyCount,
                                                total: connectedPlayers.length
                                            })}
                                        </p>

                                        {nextClip?.status === "error" && room.nextId && (
                                            <button
                                                className="secondary"
                                                onClick={() => retryPreload(room.nextId!)}
                                            >
                                                {t("retryDownload")}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {notice && <p className="notice">{notice}</p>}

                                {/* Host next round button */}
                                {isHost && (room.phase === "between" || room.phase === "loading") && (
                                    <button
                                        className="primary next"
                                        disabled={!isFinalBetween && !room.canLaunch}
                                        onClick={() => {
                                            if (isFinalBetween) {
                                                socketRef.current?.emit("game:show-leaderboard");
                                            } else {
                                                nextRound();
                                            }
                                        }}
                                    >
                                        {isFinalBetween
                                            ? t("showLeaderboard")
                                            : !room.canLaunch
                                                ? t("waitingDownloads", {
                                                    ready: readyCount,
                                                    total: connectedPlayers.length
                                                })
                                                : room.phase === "loading"
                                                    ? t("startRound")
                                                    : t("nextRound")}
                                    </button>
                                )}
                            </div>

                            {/* Live scoreboard */}
                            <aside className="panel scoreboard">
                                <div className="scorehead">
                                    <div>
                                        <span className="eyebrow">
                                            {t("liveRanking")}
                                        </span>
                                        <h3>{t("players")}</h3>
                                    </div>

                                    <span className="count">
                                        {room.players.length}
                                    </span>
                                </div>

                                {sortedPlayers.map((player, index) => (
                                    <div
                                        className="scoreplayer"
                                        key={player.id}
                                    >
                                        <span className="rank">
                                            {index + 1}
                                        </span>

                                        <span className="avatar">
                                            {player.name
                                                .slice(0, 1)
                                                .toUpperCase()}
                                        </span>

                                        <div className="scoreidentity">
                                            <b>
                                                {player.name}
                                                {player.id === room.hostId
                                                    ? " ✦"
                                                    : ""}
                                            </b>

                                            <small>
                                                {!player.connected
                                                    ? t("statusDisconnected")
                                                    : player.guessed && room.phase === "playing"
                                                        ? t("statusGuessed")
                                                        : preparingNext && !player.ready
                                                            ? t("statusDownloading")
                                                            : t("statusConnected")}
                                            </small>

                                            {room.maxGuesses > 0 &&
                                                room.phase === "playing" && (
                                                    <small>
                                                        {(() => {
                                                            const left = Math.max(
                                                                0,
                                                                room.maxGuesses -
                                                                    (player.guessesUsed ?? 0)
                                                            );

                                                            return left === 1
                                                                ? t("guessLeftOne", { n: left })
                                                                : t("guessLeftMany", { n: left });
                                                        })()}
                                                    </small>
                                                )}
                                        </div>

                                        {isHost && player.id !== room.hostId && (
                                            <button
                                                type="button"
                                                className="quiet"
                                                title={t("removePlayer")}
                                                onClick={() => kickPlayer(player.id, player.name)}
                                            >
                                                ✕
                                            </button>
                                        )}

                                        <strong>{player.score}</strong>
                                    </div>
                                ))}
                            </aside>
                        </div>
                    )}
                </section>
            )}

            <footer>
                <span>OP BLIND TEST</span>

                <span>
                    {t("footerMade")}
                    {" · "}
                    <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
                        {t("sourceCode")}
                    </a>
                </span>
            </footer>
        </main>
    );
}

function HintSettings(props: {
    t: Translate;
    enabled: boolean;
    delay: number;
    interval: number;
    onEnabled: (value: boolean) => void;
    onDelay: (value: number) => void;
    onInterval: (value: number) => void;
}) {
    const { t } = props;

    return (
        <>
            <div className="modegrid">
                <button
                    type="button"
                    className={props.enabled ? "choice active" : "choice"}
                    aria-pressed={props.enabled}
                    onClick={() => props.onEnabled(!props.enabled)}
                >
                    <b>{t("hints")}</b>
                    <small>
                        {props.enabled ? t("hintsOn") : t("hintsOff")}
                    </small>
                </button>
            </div>

            {props.enabled && (
                <div className="row">
                    <div>
                        <label>{t("hintDelay")}</label>
                        <select
                            value={props.delay}
                            onChange={e => props.onDelay(Number(e.target.value))}
                        >
                            {[3, 5, 10, 15, 20, 30].map(n => (
                                <option key={n} value={n}>{t("seconds", { n })}</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label>{t("hintInterval")}</label>
                        <select
                            value={props.interval}
                            onChange={e => props.onInterval(Number(e.target.value))}
                        >
                            {[1, 2, 3, 5, 8, 10].map(n => (
                                <option key={n} value={n}>{t("seconds", { n })}</option>
                            ))}
                        </select>
                    </div>
                </div>
            )}
        </>
    );
}
