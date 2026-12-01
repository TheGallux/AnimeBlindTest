import {useEffect,useRef,useState} from "react";
import {io,Socket} from "socket.io-client";
type Player={id:string;name:string;score:number;connected:boolean;guessed:boolean; guesssUsed: number};
type Room={code:string;hostId:string;phase:"lobby"|"between"|"playing"|"finished";mode:"first"|"everyone";totalRounds:number;duration:number;round:number;deadline?:number;players:Player[]; maxGuesses: number};
export default function App(){
    const socketRef=useRef<Socket|null>(null),audioRef=useRef<HTMLAudioElement>(null);
    const soundContextRef = useRef<AudioContext | null>(null);
    const [name,setName]=useState(""),[code,setCode]=useState(""),[room,setRoom]=useState<Room|null>(null),[isHost,setIsHost]=useState(false);
    const [mode,setMode]=useState<"first"|"everyone">("first"),[rounds,setRounds]=useState(10),[duration,setDuration]=useState(10);
    const [guess,setGuess]=useState(""),[notice,setNotice]=useState(""),[answer,setAnswer]=useState(""),[openingTitle,setOpeningTitle]=useState(""),[mediaUrl,setMediaUrl]=useState("");
    const [reflectionTime, setReflectionTime] = useState(30);
    const [timeLeft,setTimeLeft]=useState(30),[clipDuration,setClipDuration]=useState(10);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [activeSuggestion, setActiveSuggestion] = useState(-1);
    const [maxGuesses, setMaxGuesses] = useState(0);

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

    useEffect(() => {
        const unlockAudio = () => {
            if (!soundContextRef.current) {
                soundContextRef.current = new AudioContext();
            }

            if (soundContextRef.current.state === "suspended") {
                void soundContextRef.current.resume();
            }
        };

        window.addEventListener("pointerdown", unlockAudio);

        return () => {
            window.removeEventListener("pointerdown", unlockAudio);
        };
    }, []);

    useEffect(() => {
        const saved = localStorage.getItem("animeBlindTestSettings");

        if (!saved) return;

        try {
            const settings = JSON.parse(saved);

            if (settings.name) setName(settings.name);
            if (settings.mode) setMode(settings.mode);
            if (settings.rounds) setRounds(settings.rounds);
            if (settings.duration) setDuration(settings.duration);
            if (settings.reflectionTime) setReflectionTime(settings.reflectionTime);
            if (settings.maxGuesses) setMaxGuesses(settings.maxGuesses);

        } catch {
            localStorage.removeItem("animeBlindTestSettings");
        }
    }, []);

    useEffect(() => {
        localStorage.setItem(
            "animeBlindTestSettings",
            JSON.stringify({
                name,
                mode,
                rounds,
                duration,
                reflectionTime,
                maxGuesses
            })
        );
    }, [name, mode, rounds, duration, reflectionTime, maxGuesses]);

    useEffect(() => {
        if (guess.trim().length < 3) {
            setSuggestions([]);
            setActiveSuggestion(-1);
            return;
        }

        const timer = setTimeout(() => {
            socketRef.current?.emit("autocomplete:search", {
                query: guess
            });
        }, 200);

        return () => clearTimeout(timer);
    }, [guess]);

    const selectSuggestion = (value: string) => {
        setGuess(value);
        setSuggestions([]);
        setActiveSuggestion(-1);
    };

    const handleGuessKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>
) => {
    if (e.key === "ArrowDown" && suggestions.length > 0) {
        e.preventDefault();

        setActiveSuggestion(current =>
            current >= suggestions.length - 1
                ? 0
                : current + 1
        );
    }

    if (e.key === "ArrowUp" && suggestions.length > 0) {
        e.preventDefault();

        setActiveSuggestion(current =>
            current <= 0
                ? suggestions.length - 1
                : current - 1
        );
    }

    if (
        e.key === "Enter" &&
        activeSuggestion >= 0 &&
        suggestions[activeSuggestion]
    ) {
        e.preventDefault();
        selectSuggestion(suggestions[activeSuggestion]);
    }

    if (e.key === "Escape") {
        setSuggestions([]);
        setActiveSuggestion(-1);
    }
};

    useEffect(()=>{
        const s=io();

        s.on("autocomplete:results", (results: string[]) => {
            setSuggestions(results);
            setActiveSuggestion(-1);
        });

        s.on("guess:activity", ({ correct }: { correct: boolean }) => {
            playGuessSound(correct);
        });

        s.on("connect", () => {
            console.log("[Socket.IO] Connected:", s.id);
            setNotice("");
        });

        s.on("connect_error", (err) => {
            console.error("[Socket.IO] Connection failed:", err.message);
            setNotice("Server connection failed. Please refresh.");
        });

        socketRef.current=s;
        s.on("room:joined",({room:r,isHost:h})=>{setRoom(r);setIsHost(h);setNotice("");setAnswer("");});
        s.on("room:update",(r:Room)=>setRoom(r));
        s.on("app:error",(m:string)=>setNotice(m));
        s.on("round:started",({round,totalRounds,deadline,duration}:any)=>{setAnswer("");setOpeningTitle("");setGuess("");setClipDuration(duration||10);setNotice(`Round ${round} of ${totalRounds}`);setTimeLeft(Math.max(0,Math.ceil((deadline-Date.now())/1000)));});
        s.on("media:play",({url}:any)=>{setMediaUrl(url);});
        s.on("media:replay",({url}:any)=>{
            if(audioRef.current){
                audioRef.current.src=url;
                audioRef.current.currentTime=0;
                void audioRef.current.play().catch(()=>setNotice("Audio playback failed."));
            }
        });
        s.on("round:ended",({answer:a,themeTitle,final}:any)=>{
            setGuess("");
            setSuggestions([]);

            setActiveSuggestion(-1);
            setAnswer(a);
            setOpeningTitle(themeTitle||"");
            setNotice(final?"Game finished!":"Round finished — waiting for the host.");
        });
        s.on("guess:result",({correct,message}:any)=>{setNotice(message);if(correct)setGuess("");});
        s.on("host:disconnected",()=>setNotice("The host disconnected."));
        return()=>{s.disconnect();};
    },[]);
    useEffect(()=>{if(!room?.deadline||room.phase!=="playing")return;const t=setInterval(()=>setTimeLeft(Math.max(0,Math.ceil(((room.deadline||0)-Date.now())/1000))),200);return()=>clearInterval(t);},[room?.deadline,room?.phase]);
    useEffect(()=>{
        if(mediaUrl&&audioRef.current){
            audioRef.current.src=mediaUrl;
            audioRef.current.currentTime=0;
            void audioRef.current.play().catch(()=>{
                setNotice("Your browser blocked audio autoplay.");
            });
        }
    },[mediaUrl]);
    const create = () => {
        if (!name.trim()) return setNotice("Choose a username first.");

        socketRef.current?.emit("room:create", {
            name,
            mode,
            totalRounds: rounds,
            duration,
            reflectionTime,
            maxGuesses
        });
    };
    const join=()=>{if(!name.trim())return setNotice("Choose a username first.");socketRef.current?.emit("room:join",{name,code});};
    const submit=(e:React.FormEvent)=>{e.preventDefault();socketRef.current?.emit("guess:submit",{guess});setSuggestions([]);
setActiveSuggestion(-1);};
    const leave=()=>{window.location.reload();};
    const me=room?.players.find(p=>p.id===socketRef.current?.id);
    const sorted=[...(room?.players||[])].sort((a,b)=>b.score-a.score);
    return <main className="shell">
        <header><div className="brand"><span className="brand-icon">音</span><div><b>OP BLIND TEST</b><small>ANIME OPENING PARTY</small></div></div><span className="pill">PRIVATE ROOMS · NO ACCOUNTS</span></header>
        {!room?<section className="home">
            <div className="hero"><div className="eyebrow">🎧 THE ULTIMATE ANIME QUIZ</div><h1>How well do you<br/><em>know your OPs?</em></h1><p>Create a private room, invite your friends, and prove your anime knowledge.</p></div>
            <div className="panel setup"><label>Your username</label><input value={name} onChange={e=>setName(e.target.value)} maxLength={20} placeholder="e.g. senpai42"/>
                <div className="divider"/><h3>Create a room</h3>
                <label>Game mode</label><div className="modegrid"><button className={mode==="first"?"choice active":"choice"} onClick={()=>setMode("first")}><b>⚡ First to guess</b><small>First correct answer wins the round.</small></button><button className={mode==="everyone"?"choice active":"choice"} onClick={()=>setMode("everyone")}><b>👥 Everyone guesses</b><small>Everyone can score before time runs out.</small></button></div>
                <div className="row"><div><label>Number of rounds</label><select value={rounds} onChange={e=>setRounds(+e.target.value)}>{[5,10,15,20,25,30,40,50].map(n=><option key={n}>{n}</option>)}</select></div><div><label>Excerpt duration</label><select value={duration} onChange={e=>setDuration(+e.target.value)}>{[1,3,5,10,15,20,30,45,60].map(n=><option value={n}>{n}s</option>)}</select></div></div>
                <div className="row"><div>
                    <label>Reflection time</label>
                    <select
                        value={reflectionTime}
                        onChange={e => setReflectionTime(Number(e.target.value))}
                    >
                        {[10, 15, 20, 30, 45, 60].map(seconds => (
                            <option key={seconds} value={seconds}>
                                {seconds} seconds
                            </option>
                        ))}
                    </select>
                </div><div>
                    <label>
                        Maximum guesses per player
                    </label>

                        <select
                            value={maxGuesses}
                            onChange={e => setMaxGuesses(Number(e.target.value))}
                        >
                            <option value={0}>Unlimited</option>
                            <option value={1}>1 guess</option>
                            <option value={2}>2 guesses</option>
                            <option value={3}>3 guesses</option>
                            <option value={5}>5 guesses</option>
                            <option value={10}>10 guesses</option>
                            <option value={20}>20 guesses</option>
                        </select>
                </div></div>
                <button className="primary full" onClick={create}>Create private room <span>→</span></button>
                <div className="divider"/><h3>Join a room</h3><div className="joinrow"><input value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={6} placeholder="ROOM CODE"/><button className="secondary" onClick={join}>Join room</button></div>
                {notice&&<p className="notice">{notice}</p>}
            </div>
        </section>:<section className="game">
            <div className="gamebar"><div><span className="eyebrow">ROOM CODE</span><strong className="roomcode">{room.code}</strong><button className="copy" onClick={()=>navigator.clipboard?.writeText(room.code)}>Copy</button></div><div className="roundcount">{room.phase==="lobby"?"LOBBY":room.phase==="finished"?"FINAL RESULTS":`ROUND ${room.round} / ${room.totalRounds}`}</div><button className="quiet" onClick={leave}>Leave room ↗</button></div>
            {room.phase==="lobby"?<div className="panel lobby"><div className="eyebrow">THE CREW IS ASSEMBLING</div><h2>Waiting for players<span className="dot">.</span></h2><p>Share the room code with your friends to invite them.</p><div className="players">{room.players.map(p=><div className="player" key={p.id}><span className="avatar">{p.name.slice(0,1).toUpperCase()}</span><b>{p.name}</b>{p.id===room.hostId&&<span className="hosttag">HOST</span>}</div>)}</div>{isHost?<button className="primary" onClick={()=>socketRef.current?.emit("game:start")}>Start game <span>→</span></button>:<p className="muted">The host will start the game when everyone is ready.</p>}</div>:
            <><div className="playgrid"><div className="panel stage"><div className="stagehead"><span className="eyebrow">{room.phase==="finished"?"THAT'S A WRAP":room.phase==="playing"?"NOW PLAYING":"ROUND COMPLETE"}</span><span className="timer">{room.phase==="playing"?`${timeLeft}s`:"—"}</span></div><div className="disc"><div className="discinner">♪</div></div><h2>{room.phase==="playing"?"Name that anime!":room.phase==="finished"?"Game over!":"Nice round."}</h2><p>{room.phase==="playing"?"Listen to the opening and guess the anime title.":room.phase==="finished"?"Here are the final scores.":"Waiting for the host to start the next round."}</p>
                <audio
                    ref={audioRef}
                    onTimeUpdate={e=>{
                        const a=e.currentTarget;
                        if(a.currentTime>=clipDuration){
                            a.pause();
                            a.currentTime=0;
                        }
                    }}
                />
                <div className="volume-control">
                    <span>🔈</span>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        defaultValue="0.7"
                        onChange={e => {
                            if (audioRef.current) {
                                audioRef.current.volume = Number(e.target.value);
                            }
                        }}
                    />
                    <span>🔊</span>
                </div>
                {isHost && room.phase === "playing" && (
                    <div className="host-controls">
                        <button
                            className="secondary replay"
                            onClick={() => socketRef.current?.emit("game:replay")}
                        >
                            ↻ Replay excerpt from start
                        </button>

                        <button
                            className="skip-button"
                            onClick={() => socketRef.current?.emit("round:skip")}
                        >
                            Skip round
                        </button>
                    </div>
                )}
                {room.phase === "playing" && (
    <form className="guessform" onSubmit={submit}>
        <div className="autocomplete">
            <input
                type="text"
                value={guess}
                onChange={e => setGuess(e.target.value)}
                onKeyDown={handleGuessKeyDown}
                placeholder="Type the anime name..."
                autoComplete="off"
                disabled={!!me?.guessed}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={suggestions.length > 0}
            />

            {suggestions.length > 0 && !me?.guessed && (
                <div className="autocomplete-dropdown" role="listbox">
                    {suggestions.map((suggestion, index) => (
                        <button
                            key={suggestion}
                            type="button"
                            className={
                                index === activeSuggestion
                                    ? "autocomplete-option active"
                                    : "autocomplete-option"
                            }
                            role="option"
                            aria-selected={index === activeSuggestion}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => selectSuggestion(suggestion)}
                        >
                            {suggestion}
                        </button>
                    ))}
                </div>
            )}
        </div>

        <button
            className="primary"
            type="submit"
            disabled={!!me?.guessed || !guess.trim()}
        >
            Guess
        </button>
    </form>
)}
                {me?.guessed&&room.phase==="playing"&&<div className="success">✓ Correct — you've scored this round!</div>}
                {answer&&(
                    <div className="answer">
                        <small>THE ANSWER</small>
                        <b>{answer}</b>
                        {openingTitle&&<p>Opening: {openingTitle}</p>}
                    </div>
                )}
                {notice&&<p className="notice">{notice}</p>}
                {isHost&&room.phase==="between"&&<button className="primary next" onClick={()=>socketRef.current?.emit("round:next")}>Next round <span>→</span></button>}
                {isHost && room.phase === "finished" && (
                    <button
                        className="primary next"
                        onClick={() => socketRef.current?.emit("game:restart")}
                    >
                        Play again <span>↻</span>
                    </button>
                )}
                </div>
<aside className="panel scoreboard">
    <div className="scorehead">
        <div>
            <span className="eyebrow">LIVE RANKING</span>
            <h3>Players</h3>
        </div>
        <span className="count">{room.players.length}</span>
    </div>

    {sorted.map((p, i) => (
        <div className="scoreplayer" key={p.id}>
            <span className="rank">{i + 1}</span>
            <span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span>

            <div className="scoreidentity">
                <b>{p.name}{p.id === room.hostId ? " ✦" : ""}</b>

                <small>
                    {p.connected
                        ? (p.guessed && room.phase === "playing" ? "GUESSED" : "CONNECTED")
                        : "DISCONNECTED"}
                </small>

                {room.maxGuesses > 0 && room.phase === "playing" && (
                    <small>
                        {Math.max(0, room.maxGuesses - (p.guessesUsed ?? 0))} guesses left
                    </small>
                )}
            </div>

            <strong>{p.score}</strong>
        </div>
    ))}
</aside>
</div>
</>
            }
            </section>}
            <footer><span>OP BLIND TEST</span><span>Made for anime nights with friends.</span></footer>
                </main>
}
