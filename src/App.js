import React, { useState, useEffect, useCallback } from "react";
import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  collection,
  onSnapshot,
  deleteDoc,
  getDocs,
} from "firebase/firestore";

// --- YOUR Firebase Configuration ---
const firebaseConfig = {
  apiKey: "AIzaSyBBbm02ZOSdextVcKeU3MPbIg2oy7Ms58w",
  authDomain: "guessing-game-6fe79.firebaseapp.com",
  projectId: "guessing-game-6fe79",
  storageBucket: "guessing-game-6fe79.firebasestorage.app",
  messagingSenderId: "339254879693",
  appId: "1:339254879693:web:2986af6dc866c5d4f79084",
  measurementId: "G-6JD7L2PH0T",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = "my-guessing-experiment";

// --- Game Constants ---
const MIN_GUESS = 0;
const MAX_GUESS = 100;
const DEFAULT_FRACTION = 2 / 3;
const HOST_KEY = "gametheory2026"; // <-- Use this password to access the Host Dashboard

const DEFAULT_STATE = {
  phase: "collecting",
  results: null,
  fraction: DEFAULT_FRACTION,
  round: 1,
  history: [],
  sessionId: "initial",
};

function computeResults(guesses, fraction) {
  if (guesses.length === 0) return null;
  const avg = guesses.reduce((s, g) => s + g.guess, 0) / guesses.length;
  const target = avg * fraction;
  const withDist = guesses.map((g) => ({
    ...g,
    dist: Math.abs(g.guess - target),
  }));
  const minDist = Math.min(...withDist.map((g) => g.dist));
  const winners = withDist
    .filter((g) => Math.abs(g.dist - minDist) < 0.0001)
    .map((g) => g.id);
  return {
    avg: Math.round(avg * 100) / 100,
    target: Math.round(target * 100) / 100,
    fraction,
    winners,
    ranked: withDist.sort((a, b) => a.dist - b.dist),
  };
}

// --- Views ---

function ParticipantView({ user }) {
  const [name, setName] = useState("");
  const [guess, setGuess] = useState(50);
  const [submitted, setSubmitted] = useState(false);
  const [myEntry, setMyEntry] = useState(null);
  const [gameState, setGameState] = useState(DEFAULT_STATE);
  const [loading, setLoading] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (!user) return;

    // Listen to personal profile for restores
    const profileRef = doc(
      db,
      "artifacts",
      appId,
      "users",
      user.uid,
      "profile",
      "current"
    );
    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.name) setName(data.name);
          if (data.entry) {
            setMyEntry(data.entry);
            setSubmitted(true);
            setName(data.entry.name);
          } else {
            setMyEntry(null);
            setSubmitted(false);
          }
        }
        setRestored(true);
      },
      (err) => console.error("Profile sync error", err)
    );

    // Listen to global game state
    const stateRef = doc(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "gameState",
      "current"
    );
    const unsubState = onSnapshot(
      stateRef,
      (snap) => {
        if (snap.exists()) {
          setGameState(snap.data());
        } else {
          setGameState(DEFAULT_STATE);
        }
      },
      (err) => console.error("Game state sync error", err)
    );

    return () => {
      unsubProfile();
      unsubState();
    };
  }, [user]);

  useEffect(() => {
    if (!restored || !gameState || !myEntry || !user) return;

    const clearEntry = async () => {
      const profileRef = doc(
        db,
        "artifacts",
        appId,
        "users",
        user.uid,
        "profile",
        "current"
      );
      if (
        myEntry.sessionId &&
        gameState.sessionId &&
        myEntry.sessionId !== gameState.sessionId
      ) {
        await setDoc(profileRef, { role: "participant" }, { merge: false });
        setGuess(50);
      } else if (
        gameState.round > myEntry.round &&
        gameState.phase === "collecting"
      ) {
        await setDoc(
          profileRef,
          { role: "participant", name: myEntry.name },
          { merge: false }
        );
        setGuess(50);
      }
    };
    clearEntry();
  }, [gameState, myEntry, restored, user]);

  const handleSubmit = async () => {
    if (!name.trim() || !user) return;
    setLoading(true);

    const entry = {
      id: user.uid,
      name: name.trim(),
      guess: Number(guess),
      round: gameState.round || 1,
      sessionId: gameState.sessionId || "initial",
      ts: new Date().toISOString(),
    };

    const guessRef = doc(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "guesses",
      user.uid
    );
    await setDoc(guessRef, entry);

    const profileRef = doc(
      db,
      "artifacts",
      appId,
      "users",
      user.uid,
      "profile",
      "current"
    );
    await setDoc(
      profileRef,
      { role: "participant", name: entry.name, entry },
      { merge: true }
    );

    setLoading(false);
  };

  const results = gameState.results;
  const iWon = results && myEntry && results.winners.includes(myEntry.id);
  const myRank =
    results && myEntry
      ? results.ranked.findIndex((r) => r.id === myEntry.id) + 1
      : null;
  const myDist =
    results && myEntry
      ? results.ranked.find((r) => r.id === myEntry.id)?.dist
      : null;

  if (!submitted) {
    return (
      <div style={S.container}>
        <div style={S.card}>
          <div
            style={{ ...S.headerIcon, animation: "spin 8s linear infinite" }}
          >
            🎯
          </div>
          <div style={S.roundBadge}>ROUND {gameState.round || 1}</div>
          <h1 style={S.title}>The Guessing Game</h1>
          <p style={S.subtitle}>
            Pick a number between <strong>0</strong> and <strong>100</strong>.
            The winner is whoever is closest to{" "}
            <strong>⅔ of the average</strong> of all guesses.
          </p>
          <div style={S.rulesBox}>
            <p style={S.rule}>🎲 Everyone picks a number 0–100</p>
            <p style={S.rule}>➗ We compute ⅔ of the average</p>
            <p style={S.rule}>🎯 Closest guess wins</p>
            <p style={S.rule}>
              🧠 But remember — everyone else is thinking the same thing...
            </p>
          </div>

          {gameState.history && gameState.history.length > 0 && (
            <div style={S.historyBox}>
              <p style={S.historyTitle}>📜 Previous Rounds</p>
              {gameState.history.map((h) => (
                <div key={h.round} style={S.historyRow}>
                  <span style={S.histRound}>R{h.round}</span>
                  <span style={S.histDetail}>
                    avg {h.avg} → target{" "}
                    <strong style={{ color: "#B794F6" }}>{h.target}</strong>
                  </span>
                  <span style={S.histWinner}>
                    🏆 {h.winnerNames.join(", ")}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={S.field}>
            <label style={S.label}>Your Name</label>
            <input
              style={S.input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your name"
              maxLength={30}
            />
          </div>

          <div style={S.field}>
            <label style={S.label}>
              Your Guess: <span style={S.guessHl}>{guess}</span>
            </label>
            <input
              type="range"
              min={MIN_GUESS}
              max={MAX_GUESS}
              value={guess}
              onChange={(e) => setGuess(Number(e.target.value))}
              style={S.slider}
            />
            <div style={S.sliderTicks}>
              <span>0</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>

          <div style={S.numberDisplay}>
            <span style={S.bigNumber}>{guess}</span>
          </div>

          <button
            style={{ ...S.submitBtn, opacity: name.trim() ? 1 : 0.5 }}
            onClick={handleSubmit}
            disabled={!name.trim() || loading}
          >
            {loading ? "Submitting..." : "Lock In My Guess 🔒"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={S.container}>
      <div style={S.card}>
        <div style={S.badge}>✓ GUESS SUBMITTED · ROUND {myEntry.round}</div>
        <h1 style={S.title}>The Guessing Game</h1>
        <div style={S.myGuessBox}>
          <p style={S.myName}>{myEntry.name}</p>
          <p style={S.myGuessVal}>{myEntry.guess}</p>
          <p style={{ fontSize: 13, color: "#888" }}>Your guess</p>
        </div>

        {gameState.phase === "collecting" && (
          <div style={S.waitRow}>
            <div style={S.dot} />
            <p style={S.waitText}>Waiting for everyone to guess...</p>
          </div>
        )}

        {results && (
          <>
            <div style={S.resultBanner}>
              <div style={S.resultStat}>
                <span style={S.resultLbl}>Average</span>
                <span style={S.resultVal}>{results.avg}</span>
              </div>
              <div style={{ ...S.resultStat, ...S.targetStat }}>
                <span style={S.resultLbl}>Target</span>
                <span style={S.resultVal}>{results.target}</span>
              </div>
              <div style={S.resultStat}>
                <span style={S.resultLbl}>Your distance</span>
                <span style={S.resultVal}>{myDist?.toFixed(2)}</span>
              </div>
            </div>

            <div
              style={{
                ...S.statusCard,
                borderColor: iWon ? "#B794F6" : "#444",
                background: iWon
                  ? "rgba(183,148,246,0.08)"
                  : "rgba(255,255,255,0.02)",
              }}
            >
              <p style={S.statusEmoji}>
                {iWon ? "🏆" : myRank <= 3 ? "🥉" : "📊"}
              </p>
              <p style={S.statusMsg}>
                {iWon
                  ? `YOU WON! ${
                      results.winners.length > 1
                        ? `(tied with ${results.winners.length - 1} other${
                            results.winners.length > 2 ? "s" : ""
                          })`
                        : ""
                    }`
                  : `You finished #${myRank} out of ${results.ranked.length}`}
              </p>
            </div>

            <h3 style={S.sectionTitle}>Full Rankings</h3>
            <div style={S.rankList}>
              {results.ranked.slice(0, 15).map((r, i) => (
                <div
                  key={r.id}
                  style={{
                    ...S.rankRow,
                    background:
                      r.id === myEntry.id
                        ? "rgba(183,148,246,0.12)"
                        : "rgba(255,255,255,0.03)",
                    border: results.winners.includes(r.id)
                      ? "1px solid #B794F6"
                      : "1px solid transparent",
                  }}
                >
                  <span style={S.rankPos}>{i === 0 ? "🏆" : `#${i + 1}`}</span>
                  <span style={S.rankName}>
                    {r.name}
                    {r.id === myEntry.id ? " (you)" : ""}
                  </span>
                  <span style={S.rankGuess}>{r.guess}</span>
                  <span style={S.rankDist}>±{r.dist.toFixed(2)}</span>
                </div>
              ))}
              {results.ranked.length > 15 && (
                <p
                  style={{
                    textAlign: "center",
                    fontSize: 12,
                    color: "#666",
                    marginTop: 8,
                  }}
                >
                  ...and {results.ranked.length - 15} more
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function HostView({ user }) {
  const [guesses, setGuesses] = useState([]);
  const [gameState, setGameState] = useState(DEFAULT_STATE);
  const [confirmReset, setConfirmReset] = useState(false);
  const [fraction, setFraction] = useState(DEFAULT_FRACTION);

  useEffect(() => {
    if (!user) return;

    const stateRef = doc(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "gameState",
      "current"
    );
    const unsubState = onSnapshot(
      stateRef,
      (snap) => {
        if (snap.exists()) {
          const s = snap.data();
          setGameState(s);
          if (s.fraction) setFraction(s.fraction);
        }
      },
      (err) => console.error("Host state sync error", err)
    );

    const guessesRef = collection(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "guesses"
    );
    const unsubGuesses = onSnapshot(
      guessesRef,
      (snap) => {
        const currentRound = gameState.round || 1;
        const currentSession = gameState.sessionId || "initial";
        const g = snap.docs
          .map((d) => d.data())
          .filter(
            (docData) =>
              docData.round === currentRound &&
              docData.sessionId === currentSession
          );
        setGuesses(g);
      },
      (err) => console.error("Host guesses sync error", err)
    );

    return () => {
      unsubState();
      unsubGuesses();
    };
  }, [user, gameState.round, gameState.sessionId]);

  const reveal = async () => {
    const results = computeResults(guesses, fraction);
    const newState = { ...gameState, phase: "results", results, fraction };
    await setDoc(
      doc(db, "artifacts", appId, "public", "data", "gameState", "current"),
      newState
    );
  };

  const hide = async () => {
    const newState = {
      ...gameState,
      phase: "collecting",
      results: null,
      fraction,
    };
    await setDoc(
      doc(db, "artifacts", appId, "public", "data", "gameState", "current"),
      newState
    );
  };

  const startNextRound = async () => {
    const results = gameState.results;
    if (!results) return;
    const winnerNames = results.ranked
      .filter((r) => results.winners.includes(r.id))
      .map((r) => r.name);

    const historyEntry = {
      round: gameState.round,
      avg: results.avg,
      target: results.target,
      fraction: results.fraction,
      winnerNames,
      numPlayers: results.ranked.length,
    };

    const newHistory = [...(gameState.history || []), historyEntry];
    const newState = {
      ...gameState,
      phase: "collecting",
      results: null,
      round: (gameState.round || 1) + 1,
      history: newHistory,
    };

    await setDoc(
      doc(db, "artifacts", appId, "public", "data", "gameState", "current"),
      newState
    );
    await clearGuesses();
  };

  const resetGame = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);

    const freshState = { ...DEFAULT_STATE, sessionId: Date.now().toString(36) };
    await setDoc(
      doc(db, "artifacts", appId, "public", "data", "gameState", "current"),
      freshState
    );
    await clearGuesses();
    setFraction(DEFAULT_FRACTION);
  };

  const clearGuesses = async () => {
    const guessesRef = collection(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "guesses"
    );
    const snap = await getDocs(guessesRef);
    const deletions = snap.docs.map((d) => deleteDoc(d.ref));
    await Promise.all(deletions);
  };

  const avg = guesses.length
    ? guesses.reduce((s, g) => s + g.guess, 0) / guesses.length
    : 0;
  const target = avg * fraction;
  const min = guesses.length ? Math.min(...guesses.map((g) => g.guess)) : 0;
  const max = guesses.length ? Math.max(...guesses.map((g) => g.guess)) : 0;

  const buckets = Array(11).fill(0);
  guesses.forEach((g) => {
    const idx = g.guess === 100 ? 10 : Math.floor(g.guess / 10);
    buckets[idx]++;
  });
  const maxBucket = Math.max(...buckets, 1);

  return (
    <div style={S.container}>
      <div style={{ ...S.card, maxWidth: 860 }}>
        <div
          style={{ ...S.roundBadge, display: "inline-block", marginBottom: 8 }}
        >
          ROUND {gameState.round || 1}
        </div>
        <h1 style={S.title}>🎯 Host Dashboard — The Guessing Game</h1>

        <div style={S.statsRow}>
          <div style={S.stat}>
            <span style={S.statNum}>{guesses.length}</span>
            <span style={S.statLbl}>Players</span>
          </div>
          <div style={S.stat}>
            <span style={S.statNum}>{avg.toFixed(1)}</span>
            <span style={S.statLbl}>Average</span>
          </div>
          <div style={{ ...S.stat, background: "rgba(183,148,246,0.1)" }}>
            <span style={{ ...S.statNum, color: "#B794F6" }}>
              {target.toFixed(1)}
            </span>
            <span style={S.statLbl}>Target</span>
          </div>
          <div style={S.stat}>
            <span style={S.statNum}>
              {min}–{max}
            </span>
            <span style={S.statLbl}>Range</span>
          </div>
        </div>

        {guesses.length > 0 && (
          <div style={S.histSection}>
            <h3 style={S.sectionTitle}>Guess Distribution</h3>
            <div style={S.histContainer}>
              {buckets.map((count, i) => {
                const lo = i * 10;
                const hi = i === 10 ? 100 : i * 10 + 9;
                const isTargetBucket =
                  gameState.phase === "results" && target >= lo && target <= hi;
                return (
                  <div key={i} style={S.histCol}>
                    <div
                      style={{
                        ...S.histBar,
                        height: `${(count / maxBucket) * 100}%`,
                        background: isTargetBucket
                          ? "linear-gradient(180deg, #B794F6 0%, #805AD5 100%)"
                          : "linear-gradient(180deg, #6B46C1 0%, #553C9A 100%)",
                        opacity: count > 0 ? 1 : 0.15,
                      }}
                    >
                      {count > 0 && <span style={S.histCount}>{count}</span>}
                    </div>
                    <span style={S.histLabel}>
                      {i === 10 ? "100" : `${lo}s`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div style={S.controls}>
          <button style={{ ...S.ctrlBtn, color: "#4ECDC4" }} disabled>
            🟢 Live Sync Active
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ fontSize: 13, color: "#aaa" }}>Fraction:</label>
            <select
              value={fraction}
              onChange={async (e) => {
                const newFrac = Number(e.target.value);
                setFraction(newFrac);
                await setDoc(
                  doc(
                    db,
                    "artifacts",
                    appId,
                    "public",
                    "data",
                    "gameState",
                    "current"
                  ),
                  { ...gameState, fraction: newFrac },
                  { merge: true }
                );
              }}
              style={S.select}
              disabled={gameState.phase === "results"}
            >
              <option value={1 / 3}>1/3</option>
              <option value={1 / 2}>1/2</option>
              <option value={2 / 3}>2/3 (classic)</option>
              <option value={3 / 4}>3/4</option>
              <option value={1}>1 (full avg)</option>
              <option value={1.5}>1.5 (reversed!)</option>
            </select>
          </div>

          {gameState.phase === "collecting" && guesses.length >= 1 && (
            <button
              style={{ ...S.ctrlBtn, background: "#B794F6", color: "#000" }}
              onClick={reveal}
            >
              🎯 Reveal Results
            </button>
          )}
          {gameState.phase === "results" && (
            <>
              <button
                style={{
                  ...S.ctrlBtn,
                  background: "#4ECDC4",
                  color: "#000",
                  fontWeight: 700,
                }}
                onClick={startNextRound}
              >
                ▶ Start Round {(gameState.round || 1) + 1}
              </button>
              <button
                style={{ ...S.ctrlBtn, background: "#FFE66D", color: "#000" }}
                onClick={hide}
              >
                ↩ Hide Results
              </button>
            </>
          )}
          <button
            style={{
              ...S.ctrlBtn,
              background: confirmReset ? "#FF3030" : "#FF6B6B",
            }}
            onClick={resetGame}
          >
            {confirmReset ? "⚠ Click again to confirm" : "🗑 Reset All"}
          </button>
        </div>

        {gameState.history && gameState.history.length > 0 && (
          <div style={S.historyBox}>
            <p style={S.historyTitle}>📜 Round History</p>
            {gameState.history.map((h) => (
              <div key={h.round} style={S.historyRow}>
                <span style={S.histRound}>R{h.round}</span>
                <span style={S.histDetail}>
                  {h.numPlayers} players · avg {h.avg} → target{" "}
                  <strong style={{ color: "#B794F6" }}>{h.target}</strong>
                </span>
                <span style={S.histWinner}>🏆 {h.winnerNames.join(", ")}</span>
              </div>
            ))}
          </div>
        )}

        {gameState.phase === "collecting" && (
          <>
            <h3 style={S.sectionTitle}>All Guesses ({guesses.length})</h3>
            {guesses.length === 0 ? (
              <p style={S.emptyText}>No guesses yet. Share the link!</p>
            ) : (
              <div style={S.guessGrid}>
                {guesses.map((g) => (
                  <div key={g.id} style={S.guessTile}>
                    <span style={S.tileName}>{g.name}</span>
                    <span style={S.tileVal}>{g.guess}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {gameState.phase === "results" && gameState.results && (
          <>
            <div style={S.revealBanner}>
              <div style={S.revealItem}>
                <span style={S.revealLbl}>Average</span>
                <span style={S.revealVal}>{gameState.results.avg}</span>
              </div>
              <div style={S.revealOp}>×</div>
              <div style={S.revealItem}>
                <span style={S.revealLbl}>Fraction</span>
                <span style={S.revealVal}>
                  {fraction === 2 / 3
                    ? "⅔"
                    : fraction === 1 / 3
                    ? "⅓"
                    : fraction === 1 / 2
                    ? "½"
                    : fraction === 3 / 4
                    ? "¾"
                    : fraction.toFixed(2)}
                </span>
              </div>
              <div style={S.revealOp}>=</div>
              <div style={{ ...S.revealItem, color: "#B794F6" }}>
                <span style={S.revealLbl}>Target</span>
                <span style={{ ...S.revealVal, color: "#B794F6" }}>
                  {gameState.results.target}
                </span>
              </div>
            </div>

            <h3 style={S.sectionTitle}>
              🏆 Winner{gameState.results.winners.length > 1 ? "s" : ""}
            </h3>
            <div style={S.winnersBox}>
              {gameState.results.ranked
                .filter((r) => gameState.results.winners.includes(r.id))
                .map((w) => (
                  <div key={w.id} style={S.winnerCard}>
                    <span style={{ fontSize: 32 }}>🏆</span>
                    <p style={S.winnerName}>{w.name}</p>
                    <p style={S.winnerGuess}>Guessed {w.guess}</p>
                    <p style={S.winnerDist}>Only {w.dist.toFixed(2)} away</p>
                  </div>
                ))}
            </div>

            <h3 style={{ ...S.sectionTitle, marginTop: 24 }}>Full Rankings</h3>
            <div style={S.rankList}>
              {gameState.results.ranked.map((r, i) => (
                <div
                  key={r.id}
                  style={{
                    ...S.rankRow,
                    border: gameState.results.winners.includes(r.id)
                      ? "1px solid #B794F6"
                      : "1px solid transparent",
                    background: gameState.results.winners.includes(r.id)
                      ? "rgba(183,148,246,0.12)"
                      : "rgba(255,255,255,0.03)",
                  }}
                >
                  <span style={S.rankPos}>{i === 0 ? "🏆" : `#${i + 1}`}</span>
                  <span style={S.rankName}>{r.name}</span>
                  <span style={S.rankGuess}>{r.guess}</span>
                  <span style={S.rankDist}>±{r.dist.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [hostInput, setHostInput] = useState("");
  const [hostErr, setHostErr] = useState(false);
  const [roleLoaded, setRoleLoaded] = useState(false);

  useEffect(() => {
    if (!auth) return;
    const initAuth = async () => {
      try {
        await signInAnonymously(auth);
      } catch (e) {
        console.error("Auth error", e);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      const profileRef = doc(
        db,
        "artifacts",
        appId,
        "users",
        user.uid,
        "profile",
        "current"
      );
      const snap = await getDoc(profileRef);
      if (snap.exists() && snap.data().role) {
        setRole(snap.data().role);
      }
      setRoleLoaded(true);
    };
    fetchProfile();
  }, [user]);

  const pickRole = async (r) => {
    setRole(r);
    if (user) {
      const profileRef = doc(
        db,
        "artifacts",
        appId,
        "users",
        user.uid,
        "profile",
        "current"
      );
      await setDoc(profileRef, { role: r }, { merge: true });
    }
  };

  const tryHost = () => {
    if (hostInput.trim().toLowerCase() === HOST_KEY) pickRole("host");
    else {
      setHostErr(true);
      setTimeout(() => setHostErr(false), 1200);
    }
  };

  if (!user || !roleLoaded)
    return (
      <div style={S.container}>
        <div style={{ ...S.headerIcon, animation: "spin 2s linear infinite" }}>
          ⏳
        </div>
      </div>
    );

  if (role === "participant") return <ParticipantView user={user} />;
  if (role === "host") return <HostView user={user} />;

  return (
    <div style={S.container}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Outfit:wght@300;400;600;700;800&display=swap');
        @keyframes spin { from{transform:rotate(0)} to{transform:rotate(360deg)} }
        @keyframes pulse { 0%,100%{transform:scale(1);opacity:.7} 50%{transform:scale(1.3);opacity:1} }
        @keyframes shake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-5px)} 75%{transform:translateX(5px)} }
        input[type=range]{-webkit-appearance:none;appearance:none;height:8px;border-radius:4px;background:linear-gradient(90deg,#553C9A,#B794F6);outline:none}
        input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:24px;height:24px;border-radius:50%;background:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)}
      `}</style>
      <div style={S.card}>
        <div style={{ ...S.headerIcon, animation: "spin 10s linear infinite" }}>
          🎯
        </div>
        <h1 style={S.title}>The Guessing Game</h1>
        <p style={S.subtitle}>
          The classic Keynesian game of guessing what others will guess. How
          deep does your reasoning go?
        </p>

        <button
          style={S.participantBtn}
          onClick={() => pickRole("participant")}
        >
          <span style={{ fontSize: 24, marginRight: 12 }}>🙋</span>
          <span>
            <span
              style={{
                fontSize: 17,
                fontWeight: 700,
                fontFamily: "'Outfit',sans-serif",
              }}
            >
              I'm a Player
            </span>
            <span
              style={{
                display: "block",
                fontSize: 13,
                opacity: 0.7,
                marginTop: 2,
                fontFamily: "'Outfit',sans-serif",
              }}
            >
              Submit my guess
            </span>
          </span>
        </button>

        <div style={S.hostSection}>
          <p
            style={{
              fontSize: 13,
              color: "#777",
              textAlign: "center",
              marginBottom: 8,
            }}
          >
            Host Access
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              style={{
                ...S.input,
                flex: 1,
                padding: "10px 14px",
                fontSize: 14,
                ...(hostErr
                  ? { borderColor: "#FF6B6B", animation: "shake 0.3s" }
                  : {}),
              }}
              type="password"
              placeholder="Host key"
              value={hostInput}
              onChange={(e) => setHostInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && tryHost()}
            />
            <button style={S.hostArrow} onClick={tryHost}>
              →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const S = {
  container: {
    minHeight: "100vh",
    background:
      "linear-gradient(160deg, #0f0a1e 0%, #1e1338 40%, #2d1b4e 100%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    fontFamily: "'Outfit',sans-serif",
    color: "#eee",
  },
  card: {
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 20,
    padding: "40px 32px",
    maxWidth: 540,
    width: "100%",
    backdropFilter: "blur(20px)",
    boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
  },
  headerIcon: {
    fontSize: 48,
    textAlign: "center",
    marginBottom: 8,
    display: "inline-block",
    width: "100%",
  },
  title: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 24,
    fontWeight: 700,
    textAlign: "center",
    margin: "0 0 8px",
    background: "linear-gradient(135deg, #B794F6, #F6AD55)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
  },
  subtitle: {
    textAlign: "center",
    color: "#aaa",
    fontSize: 15,
    lineHeight: 1.5,
    margin: "0 0 28px",
  },
  badge: {
    textAlign: "center",
    fontFamily: "'Space Mono',monospace",
    fontSize: 13,
    letterSpacing: 2,
    color: "#B794F6",
    marginBottom: 12,
  },
  rulesBox: {
    background: "rgba(255,255,255,0.04)",
    borderRadius: 12,
    padding: "16px 20px",
    marginBottom: 28,
  },
  rule: { fontSize: 14, margin: "6px 0", color: "#ccc" },
  field: { marginBottom: 20 },
  label: {
    display: "block",
    fontSize: 14,
    fontWeight: 600,
    color: "#bbb",
    marginBottom: 8,
  },
  guessHl: {
    fontFamily: "'Space Mono',monospace",
    color: "#B794F6",
    fontSize: 20,
  },
  input: {
    width: "100%",
    padding: "12px 16px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.15)",
    background: "rgba(255,255,255,0.06)",
    color: "#fff",
    fontSize: 16,
    fontFamily: "'Outfit',sans-serif",
    outline: "none",
    boxSizing: "border-box",
  },
  slider: { width: "100%", cursor: "pointer" },
  sliderTicks: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: 12,
    color: "#888",
    marginTop: 4,
  },
  numberDisplay: {
    textAlign: "center",
    padding: "16px",
    marginBottom: 24,
    background: "rgba(183,148,246,0.08)",
    borderRadius: 12,
    border: "1px solid rgba(183,148,246,0.2)",
  },
  bigNumber: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 56,
    fontWeight: 800,
    background: "linear-gradient(135deg, #B794F6, #F6AD55)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
  },
  submitBtn: {
    width: "100%",
    padding: 14,
    borderRadius: 12,
    border: "none",
    background: "linear-gradient(135deg, #B794F6, #805AD5)",
    color: "#fff",
    fontSize: 16,
    fontWeight: 700,
    fontFamily: "'Outfit',sans-serif",
    cursor: "pointer",
  },
  participantBtn: {
    width: "100%",
    padding: "18px 20px",
    borderRadius: 14,
    border: "none",
    background: "linear-gradient(135deg, #B794F6, #805AD5)",
    color: "#fff",
    cursor: "pointer",
    marginBottom: 16,
    textAlign: "left",
    display: "flex",
    alignItems: "center",
  },
  hostSection: {
    borderTop: "1px solid rgba(255,255,255,0.08)",
    paddingTop: 16,
    marginTop: 8,
  },
  hostArrow: {
    padding: "10px 16px",
    borderRadius: 8,
    border: "none",
    background: "rgba(255,255,255,0.1)",
    color: "#fff",
    fontSize: 16,
    cursor: "pointer",
  },
  myGuessBox: { textAlign: "center", marginBottom: 24 },
  myName: { fontSize: 20, fontWeight: 700, marginBottom: 4 },
  myGuessVal: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 56,
    fontWeight: 800,
    background: "linear-gradient(135deg, #B794F6, #F6AD55)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    margin: "4px 0",
  },
  waitRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    justifyContent: "center",
    padding: 16,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    background: "#B794F6",
    animation: "pulse 1.5s infinite",
  },
  waitText: { color: "#aaa", fontSize: 14 },
  resultBanner: {
    display: "flex",
    gap: 8,
    marginBottom: 16,
    background: "rgba(255,255,255,0.03)",
    borderRadius: 12,
    padding: 12,
  },
  resultStat: { flex: 1, textAlign: "center", padding: "8px" },
  targetStat: {
    background: "rgba(183,148,246,0.12)",
    borderRadius: 8,
    border: "1px solid rgba(183,148,246,0.3)",
  },
  resultLbl: { display: "block", fontSize: 11, color: "#888", marginBottom: 4 },
  resultVal: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 20,
    fontWeight: 800,
    color: "#eee",
  },
  statusCard: {
    borderRadius: 14,
    border: "2px solid #444",
    padding: 24,
    textAlign: "center",
    marginBottom: 16,
  },
  statusEmoji: { fontSize: 44, margin: "0 0 12px" },
  statusMsg: { fontWeight: 600, fontSize: 16, lineHeight: 1.5 },
  sectionTitle: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 14,
    color: "#ccc",
    marginBottom: 12,
  },
  rankList: { display: "flex", flexDirection: "column", gap: 4 },
  rankRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderRadius: 8,
    fontSize: 14,
    transition: "all 0.2s",
  },
  rankPos: { width: 40, fontWeight: 700, color: "#888" },
  rankName: { flex: 1, fontWeight: 600 },
  rankGuess: {
    fontFamily: "'Space Mono',monospace",
    fontWeight: 700,
    color: "#B794F6",
    width: 50,
    textAlign: "right",
  },
  rankDist: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 12,
    color: "#777",
    width: 70,
    textAlign: "right",
  },
  statsRow: {
    display: "flex",
    gap: 12,
    marginBottom: 24,
    justifyContent: "center",
    flexWrap: "wrap",
  },
  stat: {
    background: "rgba(255,255,255,0.05)",
    borderRadius: 12,
    padding: "14px 20px",
    textAlign: "center",
    flex: 1,
    minWidth: 100,
    maxWidth: 160,
  },
  statNum: {
    display: "block",
    fontSize: 24,
    fontWeight: 800,
    fontFamily: "'Space Mono',monospace",
    color: "#F6AD55",
  },
  statLbl: { fontSize: 12, color: "#888" },
  controls: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
    marginBottom: 24,
    alignItems: "center",
  },
  ctrlBtn: {
    padding: "10px 18px",
    borderRadius: 8,
    border: "none",
    background: "rgba(255,255,255,0.1)",
    color: "#fff",
    fontSize: 13,
    fontWeight: 600,
    fontFamily: "'Outfit',sans-serif",
    cursor: "pointer",
  },
  select: {
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid rgba(255,255,255,0.15)",
    background: "rgba(255,255,255,0.06)",
    color: "#fff",
    fontSize: 13,
    fontFamily: "'Outfit',sans-serif",
    cursor: "pointer",
    outline: "none",
  },
  emptyText: { color: "#777", fontSize: 14, textAlign: "center", padding: 24 },
  guessGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: 8,
    maxHeight: 350,
    overflowY: "auto",
  },
  guessTile: {
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 10,
    padding: "10px 14px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tileName: { fontWeight: 600, fontSize: 14 },
  tileVal: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 18,
    fontWeight: 700,
    color: "#B794F6",
  },
  histSection: { marginBottom: 24 },
  histContainer: {
    display: "flex",
    gap: 4,
    height: 120,
    alignItems: "flex-end",
  },
  histCol: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    height: "100%",
  },
  histBar: {
    width: "100%",
    borderRadius: "4px 4px 0 0",
    transition: "height 0.3s, background 0.3s",
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "center",
    minHeight: 2,
  },
  histCount: { fontSize: 11, fontWeight: 700, color: "#fff", marginTop: 2 },
  histLabel: { fontSize: 10, color: "#777", marginTop: 4 },
  revealBanner: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: "20px",
    background: "rgba(183,148,246,0.08)",
    borderRadius: 14,
    border: "1px solid rgba(183,148,246,0.2)",
    marginBottom: 20,
    flexWrap: "wrap",
  },
  revealItem: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  },
  revealLbl: { fontSize: 11, color: "#888", marginBottom: 4 },
  revealVal: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 28,
    fontWeight: 800,
  },
  revealOp: {
    fontSize: 24,
    color: "#555",
    fontFamily: "'Space Mono',monospace",
  },
  winnersBox: {
    display: "flex",
    gap: 12,
    flexWrap: "wrap",
    justifyContent: "center",
    marginBottom: 8,
  },
  winnerCard: {
    background:
      "linear-gradient(135deg, rgba(183,148,246,0.15), rgba(246,173,85,0.1))",
    border: "2px solid #B794F6",
    borderRadius: 14,
    padding: "16px 24px",
    textAlign: "center",
    minWidth: 180,
  },
  winnerName: { fontSize: 18, fontWeight: 700, margin: "8px 0 4px" },
  winnerGuess: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 15,
    color: "#B794F6",
    fontWeight: 700,
  },
  winnerDist: { fontSize: 12, color: "#888", marginTop: 4 },
  roundBadge: {
    textAlign: "center",
    fontFamily: "'Space Mono',monospace",
    fontSize: 11,
    letterSpacing: 2,
    color: "#F6AD55",
    background: "rgba(246,173,85,0.1)",
    border: "1px solid rgba(246,173,85,0.3)",
    borderRadius: 20,
    padding: "4px 14px",
    display: "block",
    width: "fit-content",
    margin: "0 auto 10px",
    fontWeight: 700,
  },
  historyBox: {
    background: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.08)",
    borderRadius: 12,
    padding: "14px 18px",
    marginBottom: 24,
  },
  historyTitle: {
    fontFamily: "'Space Mono',monospace",
    fontSize: 12,
    color: "#888",
    marginBottom: 8,
    letterSpacing: 1,
  },
  historyRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 0",
    borderBottom: "1px solid rgba(255,255,255,0.05)",
    fontSize: 13,
    flexWrap: "wrap",
  },
  histRound: {
    fontFamily: "'Space Mono',monospace",
    fontWeight: 700,
    color: "#F6AD55",
    width: 30,
  },
  histDetail: { flex: 1, color: "#bbb", minWidth: 180 },
  histWinner: { color: "#ccc", fontSize: 12 },
};
