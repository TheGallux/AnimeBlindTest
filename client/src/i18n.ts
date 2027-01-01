// ============================================================
// INTERFACE TRANSLATIONS
//
// English is the source: every key is defined in `en`, and TypeScript
// refuses to compile if `fr` is missing one. Use {name} for values.
// ============================================================

export type Lang = "en" | "fr";

export type Params = Record<string, string | number>;

export const LANG_KEY = "animeBlindTestLang";

const en = {
    // Header
    tagline: "ANIME OPENING PARTY",
    pill: "PRIVATE ROOMS · NO ACCOUNTS",
    language: "Language",

    // Home
    heroEyebrow: "🎧 THE ULTIMATE ANIME QUIZ",
    heroTitle1: "How well do you",
    heroTitle2: "know your OPs?",
    heroText:
        "Create a private room, invite your friends, and prove your anime knowledge.",
    username: "Your username",
    usernamePlaceholder: "e.g. senpai42",

    inviteEyebrow: "🎟 YOU'RE INVITED",
    inviteText: "Room {code} is waiting for you.",
    inviteJoin: "Join room {code}",
    inviteDismiss: "Create my own room instead",

    createRoomTitle: "Create a room",
    gameMode: "Game mode",
    modeFirst: "⚡ First to guess",
    modeFirstText: "First correct answer wins the round.",
    modeEveryone: "👥 Everyone guesses",
    modeEveryoneText: "Everyone can score before time runs out.",

    rounds: "Number of rounds",
    excerptDuration: "Excerpt duration",
    reflectionTime: "Reflection time",
    maxGuesses: "Maximum guesses per player",
    unlimited: "Unlimited",
    seconds: "{n} seconds",
    secondsShort: "{n}s",
    oneGuess: "1 guess",
    manyGuesses: "{n} guesses",

    randomStart: "🎲 Random start point",
    randomStartOn: "Each excerpt starts at a random moment.",
    randomStartOff: "Each excerpt starts at the beginning.",
    speedPoints: "⏱ Speed points",
    speedPointsOn: "Faster answers score more, up to the excerpt length.",
    speedPointsOff: "Every correct answer is worth 1 point.",

    hints: "💡 Hints",
    hintsOn: "The name appears as blanks, then reveals letters.",
    hintsOff: "No hints.",
    hintDelay: "First hint after",
    hintInterval: "New letter every",

    createPrivateRoom: "Create private room",
    joinRoomTitle: "Join a room",
    roomCodePlaceholder: "ROOM CODE",
    joinRoom: "Join room",

    // Room header
    roomCode: "ROOM CODE",
    copy: "Copy",
    copied: "Copied ✓",
    copyInvite: "Copy invite link",
    lobbyLabel: "LOBBY",
    finalResults: "FINAL RESULTS",
    roundCount: "ROUND {n} / {total}",
    leaveRoom: "Leave room ↗",

    // Final leaderboard
    gameOver: "GAME OVER",
    finalLeaderboard: "🏆 Final Leaderboard",
    winner: "WINNER",
    player: "PLAYER",
    playAgain: "Play again",

    // Lobby
    crewAssembling: "THE CREW IS ASSEMBLING",
    waitingForPlayers: "Waiting for players",
    shareCode: "Share the room code with your friends to invite them.",
    hostTag: "HOST",
    removePlayer: "Remove player",
    confirmRemove: "Remove {name} from the room?",
    startGame: "Start game",
    waitingForHost: "The host will start the game when everyone is ready.",

    summaryFirst: "First to guess",
    summaryEveryone: "Everyone guesses",
    summaryRounds: "{n} rounds",
    summaryExcerpt: "{n}s excerpts",
    summaryAnswer: "{n}s to answer",
    summaryRandom: "random start",
    summarySpeed: "speed points",
    summaryHints: "hints",

    // Stage
    nowPlaying: "NOW PLAYING",
    getReady: "GET READY",
    roundComplete: "ROUND COMPLETE",
    nameThatAnime: "Name that anime!",
    downloadingOpening: "Downloading the opening...",
    niceRound: "Nice round.",
    listenPrompt: "Listen to the opening and guess the anime title.",
    waitingNextRound: "Waiting for the host to start the next round.",
    playOpening: "▶ Play opening",
    replayExcerpt: "↻ Replay excerpt from start",
    skipRound: "Skip round",
    guessPlaceholder: "Type the anime name...",
    guessButton: "Guess",
    youScored: "✓ Correct - you've scored this round!",

    winnerOne: "🏆 ROUND WINNER",
    winnerMany: "🏆 ROUND WINNERS",
    nobodyGotIt: "Nobody got it this round.",
    theAnswer: "THE ANSWER",
    opening: "OPENING",
    artworkAlt: "{answer} artwork",

    preloadDownloading: "Downloading opening... {n}%",
    preloadReady: "✓ Opening downloaded",
    preloadFailed: "Download failed",
    preloadPreparing: "Preparing opening...",
    playersReady: "{ready} / {total} players ready",
    retryDownload: "Retry download",

    showLeaderboard: "Show leaderboard 🏆",
    waitingDownloads: "Waiting for downloads ({ready}/{total})",
    startRound: "Start round →",
    nextRound: "Next round →",

    // Scoreboard
    liveRanking: "LIVE RANKING",
    players: "Players",
    statusDisconnected: "DISCONNECTED",
    statusGuessed: "GUESSED",
    statusDownloading: "DOWNLOADING",
    statusConnected: "CONNECTED",
    guessLeftOne: "{n} guess left",
    guessLeftMany: "{n} guesses left",

    // Footer
    footerMade: "Made for anime nights with friends.",
    sourceCode: "Source code",

    // Notices
    chooseUsername: "Choose a username first.",
    reconnecting: "Reconnecting to your room...",
    serverFailed: "Server connection failed. Please refresh.",
    roundOf: "Round {round} of {total}",
    gameFinished: "Game finished!",
    roundFinished: "Round finished - waiting for the host.",
    hostDisconnected: "The host disconnected.",
    notDownloaded: "The opening wasn't downloaded. Leave and rejoin the room.",
    clickPlayStart: "Click Play opening to start the audio.",
    clickPlayEnable: "Click Play opening to enable music.",
    unableToPlay: "Unable to play this opening."
};

export type Key = keyof typeof en;

const fr: Record<Key, string> = {
    // Header
    tagline: "SOIRÉE OPENINGS ANIME",
    pill: "SALONS PRIVÉS · SANS COMPTE",
    language: "Langue",

    // Home
    heroEyebrow: "🎧 LE QUIZ ANIME ULTIME",
    heroTitle1: "Connaissez-vous bien",
    heroTitle2: "vos openings\u00A0?",
    heroText:
        "Créez un salon privé, invitez vos amis et prouvez vos connaissances en animes.",
    username: "Votre pseudo",
    usernamePlaceholder: "ex. senpai42",

    inviteEyebrow: "🎟 INVITATION",
    inviteText: "Le salon {code} vous attend.",
    inviteJoin: "Rejoindre le salon {code}",
    inviteDismiss: "Créer mon propre salon",

    createRoomTitle: "Créer un salon",
    gameMode: "Mode de jeu",
    modeFirst: "⚡ Premier à trouver",
    modeFirstText: "La première bonne réponse remporte la manche.",
    modeEveryone: "👥 Tout le monde joue",
    modeEveryoneText: "Tout le monde peut marquer avant la fin du temps.",

    rounds: "Nombre de manches",
    excerptDuration: "Durée de l'extrait",
    reflectionTime: "Temps de réflexion",
    maxGuesses: "Essais maximum par joueur",
    unlimited: "Illimité",
    seconds: "{n} secondes",
    secondsShort: "{n} s",
    oneGuess: "1 essai",
    manyGuesses: "{n} essais",

    randomStart: "🎲 Départ aléatoire",
    randomStartOn: "Chaque extrait démarre à un moment aléatoire.",
    randomStartOff: "Chaque extrait démarre au début.",
    speedPoints: "⏱ Points de rapidité",
    speedPointsOn:
        "Les réponses rapides rapportent plus, jusqu'à la durée de l'extrait.",
    speedPointsOff: "Chaque bonne réponse vaut 1 point.",

    hints: "💡 Indices",
    hintsOn: "Le titre apparaît en tirets, puis des lettres se dévoilent.",
    hintsOff: "Aucun indice.",
    hintDelay: "Premier indice après",
    hintInterval: "Nouvelle lettre toutes les",

    createPrivateRoom: "Créer un salon privé",
    joinRoomTitle: "Rejoindre un salon",
    roomCodePlaceholder: "CODE DU SALON",
    joinRoom: "Rejoindre",

    // Room header
    roomCode: "CODE DU SALON",
    copy: "Copier",
    copied: "Copié ✓",
    copyInvite: "Copier le lien d'invitation",
    lobbyLabel: "SALLE D'ATTENTE",
    finalResults: "RÉSULTATS FINAUX",
    roundCount: "MANCHE {n} / {total}",
    leaveRoom: "Quitter le salon ↗",

    // Final leaderboard
    gameOver: "PARTIE TERMINÉE",
    finalLeaderboard: "🏆 Classement final",
    winner: "GAGNANT",
    player: "JOUEUR",
    playAgain: "Rejouer",

    // Lobby
    crewAssembling: "L'ÉQUIPE SE RASSEMBLE",
    waitingForPlayers: "En attente de joueurs",
    shareCode: "Partagez le code du salon avec vos amis pour les inviter.",
    hostTag: "HÔTE",
    removePlayer: "Retirer le joueur",
    confirmRemove: "Retirer {name} du salon\u00A0?",
    startGame: "Lancer la partie",
    waitingForHost: "L'hôte lancera la partie quand tout le monde sera prêt.",

    summaryFirst: "Premier à trouver",
    summaryEveryone: "Tout le monde joue",
    summaryRounds: "{n} manches",
    summaryExcerpt: "extraits de {n} s",
    summaryAnswer: "{n} s pour répondre",
    summaryRandom: "départ aléatoire",
    summarySpeed: "points de rapidité",
    summaryHints: "indices",

    // Stage
    nowPlaying: "EN COURS",
    getReady: "PRÉPAREZ-VOUS",
    roundComplete: "MANCHE TERMINÉE",
    nameThatAnime: "Quel est cet anime\u00A0?",
    downloadingOpening: "Téléchargement de l'opening...",
    niceRound: "Belle manche.",
    listenPrompt: "Écoutez l'opening et devinez le titre de l'anime.",
    waitingNextRound: "En attente de l'hôte pour lancer la manche suivante.",
    playOpening: "▶ Lancer l'opening",
    replayExcerpt: "↻ Rejouer l'extrait depuis le début",
    skipRound: "Passer la manche",
    guessPlaceholder: "Tapez le nom de l'anime...",
    guessButton: "Valider",
    youScored: "✓ Bravo, vous avez marqué cette manche\u00A0!",

    winnerOne: "🏆 GAGNANT DE LA MANCHE",
    winnerMany: "🏆 GAGNANTS DE LA MANCHE",
    nobodyGotIt: "Personne n'a trouvé cette manche.",
    theAnswer: "LA RÉPONSE",
    opening: "OPENING",
    artworkAlt: "Illustration de {answer}",

    preloadDownloading: "Téléchargement de l'opening... {n}\u00A0%",
    preloadReady: "✓ Opening téléchargé",
    preloadFailed: "Échec du téléchargement",
    preloadPreparing: "Préparation de l'opening...",
    playersReady: "{ready} / {total} joueurs prêts",
    retryDownload: "Réessayer le téléchargement",

    showLeaderboard: "Voir le classement 🏆",
    waitingDownloads: "En attente des téléchargements ({ready}/{total})",
    startRound: "Lancer la manche →",
    nextRound: "Manche suivante →",

    // Scoreboard
    liveRanking: "CLASSEMENT EN DIRECT",
    players: "Joueurs",
    statusDisconnected: "DÉCONNECTÉ",
    statusGuessed: "A TROUVÉ",
    statusDownloading: "TÉLÉCHARGEMENT",
    statusConnected: "CONNECTÉ",
    guessLeftOne: "{n} essai restant",
    guessLeftMany: "{n} essais restants",

    // Footer
    footerMade: "Conçu pour les soirées anime entre amis.",
    sourceCode: "Code source",

    // Notices
    chooseUsername: "Choisissez d'abord un pseudo.",
    reconnecting: "Reconnexion à votre salon...",
    serverFailed: "Connexion au serveur impossible. Rechargez la page.",
    roundOf: "Manche {round} sur {total}",
    gameFinished: "Partie terminée\u00A0!",
    roundFinished: "Manche terminée - en attente de l'hôte.",
    hostDisconnected: "L'hôte s'est déconnecté.",
    notDownloaded:
        "L'opening n'a pas été téléchargé. Quittez puis rejoignez le salon.",
    clickPlayStart: "Cliquez sur « Lancer l'opening » pour démarrer le son.",
    clickPlayEnable: "Cliquez sur « Lancer l'opening » pour activer la musique.",
    unableToPlay: "Impossible de lire cet opening."
};

const dictionaries: Record<Lang, Record<Key, string>> = { en, fr };

export function translate(lang: Lang, key: Key, params: Params = {}): string {
    return dictionaries[lang][key].replace(/\{(\w+)\}/g, (_, name: string) =>
        String(params[name] ?? `{${name}}`)
    );
}

export function detectLanguage(): Lang {
    try {
        const saved = localStorage.getItem(LANG_KEY);

        if (saved === "en" || saved === "fr") return saved;
    } catch {
        // Storage unavailable: fall through to the browser language.
    }

    return typeof navigator !== "undefined" &&
        navigator.language?.toLowerCase().startsWith("fr")
        ? "fr"
        : "en";
}

// ============================================================
// SERVER MESSAGES
//
// The server sends its notices in English. They are translated here by
// exact match, and anything unknown is shown as received.
// ============================================================

const serverFr: Record<string, string> = {
    "Enter a username.": "Entrez un pseudo.",
    "Room not found.": "Salon introuvable.",
    "This game is already in progress.": "Cette partie est déjà en cours.",
    "Room is full.": "Le salon est complet.",
    "Too many attempts. Wait a minute.": "Trop de tentatives. Patientez une minute.",

    "Only the host can start the game.": "Seul l'hôte peut lancer la partie.",
    "The game has already started.": "La partie a déjà commencé.",
    "Anime data is still loading. Please wait.":
        "Les données des animes sont en cours de chargement. Patientez.",
    "Anime data is still loading. Please wait a moment.":
        "Les données des animes sont en cours de chargement. Patientez un instant.",
    "No playable franchises found.": "Aucune franchise jouable trouvée.",
    "At least one player is required.": "Il faut au moins un joueur.",

    "Only the host can start the next round.":
        "Seul l'hôte peut lancer la manche suivante.",
    "The round is not ready to advance.":
        "La manche n'est pas prête à passer à la suivante.",
    "The final round is complete. Show the leaderboard instead.":
        "La dernière manche est terminée. Affichez plutôt le classement.",
    "Preparing the next opening, try again in a moment.":
        "Préparation du prochain opening, réessayez dans un instant.",
    "Waiting for everyone to finish downloading.":
        "En attente que tout le monde ait fini de télécharger.",

    "Only the host can show the leaderboard.":
        "Seul l'hôte peut afficher le classement.",
    "The final round isn't finished yet.":
        "La dernière manche n'est pas terminée.",
    "Only the host can replay.": "Seul l'hôte peut rejouer l'extrait.",
    "No active round to replay.": "Aucune manche en cours à rejouer.",
    "Only the host can skip a round.": "Seul l'hôte peut passer une manche.",
    "There is no active round to skip.": "Aucune manche en cours à passer.",
    "Only the host can restart the game.":
        "Seul l'hôte peut relancer la partie.",
    "The current game isn't finished.": "La partie en cours n'est pas terminée.",

    "Only the host can change settings.":
        "Seul l'hôte peut modifier les réglages.",
    "Settings can only be changed in the lobby.":
        "Les réglages ne peuvent être modifiés que dans la salle d'attente.",
    "Only the host can remove players.":
        "Seul l'hôte peut retirer des joueurs.",

    "You've used all your guesses for this round.":
        "Vous avez utilisé tous vos essais pour cette manche.",
    "Not quite - try again!": "Raté, réessayez\u00A0!",
    "Correct!": "Correct\u00A0!",

    "Your previous room no longer exists.": "Votre ancien salon n'existe plus.",
    "This room no longer exists.": "Ce salon n'existe plus.",
    "Player identity not recognized.": "Joueur non reconnu.",
    "This room was closed because it was inactive.":
        "Ce salon a été fermé pour cause d'inactivité.",
    "You were removed from the room by the host.":
        "L'hôte vous a retiré du salon."
};

const serverPatterns: { pattern: RegExp; fr: (match: RegExpMatchArray) => string }[] = [
    {
        pattern: /^Correct! \+(\d+) points$/,
        fr: match => `Correct\u00A0! +${match[1]} points`
    }
];

export function translateServerMessage(lang: Lang, message: string): string {
    if (lang === "en") return message;

    // Errors thrown on the server arrive as "Error: message".
    const clean = message.replace(/^Error: /, "");

    if (serverFr[clean]) return serverFr[clean];

    for (const { pattern, fr: format } of serverPatterns) {
        const match = clean.match(pattern);

        if (match) return format(match);
    }

    return message;
}
