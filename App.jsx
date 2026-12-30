import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from "recharts";
import { Plus, X, ChevronLeft, ChevronRight, Play, Pause, RotateCcw, Settings, Home, BarChart3, Check, Maximize2, Minimize2, Download, Upload, Trash2, Edit2, ChevronDown, Flame, TrendingUp, Trophy, Zap } from "lucide-react";

import pkg from "./package.json";
import { Sheet as Modal, FloatingNav, Transition, CountUp, useKeyboard, MOTION_CSS, ask, confirmAction, notify, DialogHost, useLongPress, SwipeRow, Expand } from "./motion.jsx";

// ---------- Utilities ----------

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

const epley1RM = (weight, reps) => {
  if (!weight || !reps) return 0;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
};

const fmtNum = (n, decimals = 1) => {
  if (n === null || n === undefined || isNaN(n)) return "—";
  const rounded = Math.round(n * Math.pow(10, decimals)) / Math.pow(10, decimals);
  return rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(decimals);
};

const fmtDate = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const fmtDuration = (sec) => {
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const kgToLb = (kg) => kg * 2.20462;
const lbToKg = (lb) => lb / 2.20462;

const haptic = (style = "light") => {
  try {
    if (window.navigator?.vibrate) {
      window.navigator.vibrate(style === "light" ? 30 : style === "medium" ? 60 : 100);
    }
  } catch (_) {}
};

// Week number from the local calendar date (weeks start on Monday). Counting
// in whole days avoids errors when the clocks change.
const weekIndex = (date) => {
  const d = new Date(date);
  const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  return Math.floor((day + 3) / 7); // day 0 (1 Jan 1970) was a Thursday
};

// Consecutive weeks with a non-deload workout, ending this week or last week.
const countStreakWeeks = (workouts, now = new Date()) => {
  const weeks = new Set(workouts.filter((w) => !w.isDeload).map((w) => weekIndex(w.date)));
  let week = weekIndex(now);
  if (!weeks.has(week)) week -= 1;
  let streak = 0;
  while (weeks.has(week)) { streak++; week--; }
  return streak;
};

// ---------- Themes ----------

const THEMES = {
  ember: {
    name: "Ember",
    accent: "#FF6B35",
    accentDim: "#4D2A18",
    accentText: "#1A0E06",
    steel: "#5B7C99",
  },
  crimson: {
    name: "Crimson",
    accent: "#C0392B",
    accentDim: "#3D1010",
    accentText: "#1A0606",
    steel: "#8C6B6B",
  },
  forest: {
    name: "Forest",
    accent: "#1A7A4A",
    accentDim: "#0D3320",
    accentText: "#061A0F",
    steel: "#5B9977",
  },
  lavender: {
    name: "Lavender",
    accent: "#9B59B6",
    accentDim: "#2D1640",
    accentText: "#180B26",
    steel: "#7B6B8C",
  },
  ocean: {
    name: "Ocean",
    accent: "#2980B9",
    accentDim: "#0D2640",
    accentText: "#06121A",
    steel: "#5B7C99",
  },
  hotpink: {
    name: "Hot Pink",
    accent: "#E91E8C",
    accentDim: "#3D0A26",
    accentText: "#1A0612",
    steel: "#8C5B7A",
  },
};

// ---------- Storage ----------

const STORAGE_KEY = "ironlog-data-v1";
const PWA_URL = "https://r6pvkdr52y-png.github.io/IronLog/";

const defaultData = () => ({
  exercises: {},
  templates: {},
  workouts: {},
  settings: { unit: "kg", theme: "ember" },
});

const ACTIVE_KEY = "ironlog-active-v1";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Checks the shape of stored or imported data. Small omissions are filled in;
// anything the app couldn't safely read returns null.
function normaliseData(input) {
  if (!isObj(input)) return null;
  const data = { ...defaultData(), ...input };
  if (![data.exercises, data.templates, data.workouts, data.settings].every(isObj)) return null;
  data.settings = { ...defaultData().settings, ...data.settings };

  const exercises = {};
  for (const [id, ex] of Object.entries(data.exercises)) {
    if (!isObj(ex)) return null;
    const history = ex.history ?? [];
    if (!Array.isArray(history)) return null;
    if (!history.every((h) => isObj(h) && Array.isArray(h.sets) && h.sets.every(isObj))) return null;
    exercises[id] = { ...ex, id, name: String(ex.name || "Unnamed exercise"), history };
  }

  const templates = {};
  for (const [id, t] of Object.entries(data.templates)) {
    if (!isObj(t)) return null;
    const exerciseIds = t.exerciseIds ?? [];
    if (!Array.isArray(exerciseIds)) return null;
    templates[id] = { ...t, id, exerciseIds };
  }

  if (!Object.values(data.workouts).every(isObj)) return null;
  return { ...data, exercises, templates };
}

// Returns { data, unreadable }. When saved data exists but can't be read,
// `unreadable` holds the original text so it is never overwritten.
function loadData() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return { data: defaultData(), unreadable: null };
    const data = normaliseData(JSON.parse(raw));
    if (data) return { data, unreadable: null };
  } catch (e) {
    console.error("Load failed", e);
  }
  return { data: defaultData(), unreadable: raw ?? "" };
}

function loadActiveWorkout() {
  try {
    const w = JSON.parse(localStorage.getItem(ACTIVE_KEY));
    const valid = isObj(w) && w.id && typeof w.startedAt === "number" && Array.isArray(w.entries) &&
      w.entries.every((e) => isObj(e) && Array.isArray(e.sets) && e.sets.every(isObj));
    return valid ? w : null;
  } catch {
    return null;
  }
}

function saveActiveWorkout(workout) {
  try {
    if (workout) localStorage.setItem(ACTIVE_KEY, JSON.stringify(workout));
    else localStorage.removeItem(ACTIVE_KEY);
  } catch (e) {
    console.error("Saving active workout failed", e);
  }
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function saveData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error("Save failed", e);
  }
}

const TABS = [
  { id: "home", label: "Home", icon: Home },
  { id: "library", label: "Library", icon: Flame },
  { id: "graphs", label: "Graphs", icon: BarChart3 },
  { id: "records", label: "Records", icon: Trophy },
  { id: "settings", label: "Settings", icon: Settings },
];

// ---------- Update announcements ----------
// The owner posts an announcement by editing notice.json in the GitHub repo.

const NOTICE_SEEN_KEY = "ironlog-notice-seen";

function useAnnouncement(canShow, onExport) {
  const [notice, setNotice] = useState(null);
  const exportRef = useRef(onExport);
  exportRef.current = onExport;

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("./notice.json", { cache: "no-store" });
        if (!res.ok) return;
        const n = await res.json();
        const text = (v) => (typeof v === "string" ? v.trim() : "");
        const next = { title: text(n?.title) || "Update coming", message: text(n?.message), until: text(n?.until) };
        const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
        const live = next.message && !(next.until && today > next.until);
        if (!cancelled) setNotice(live ? next : null);
      } catch (_) {
        // Offline or a typo in the file: no announcement
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    if (!notice || !canShow || document.querySelector(".dialog-root")) return;
    const key = JSON.stringify([notice.title, notice.message, notice.until]);
    try {
      if (localStorage.getItem(NOTICE_SEEN_KEY) === key) return;
    } catch (_) {}
    ask({ title: notice.title, message: notice.message, actions: [{ label: "Export backup", value: "export" }], cancel: "Got it" })
      .then((choice) => {
        try { localStorage.setItem(NOTICE_SEEN_KEY, key); } catch (_) {}
        if (choice === "export") exportRef.current();
      });
  }, [notice, canShow]);
}

// ---------- Root App ----------

export default function App() {
  const [initial] = useState(loadData);
  const [data, setData] = useState(initial.data);
  const [unreadable, setUnreadable] = useState(initial.unreadable);
  const [tab, setTab] = useState("home");
  const [activeWorkout, setActiveWorkout] = useState(loadActiveWorkout);
  const [finishedSummary, setFinishedSummary] = useState(null);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [viewingExercise, setViewingExercise] = useState(null);
  const [floatingTimer, setFloatingTimer] = useState(null);
  const audioCtxRef = useRef(null);
  const contentRef = useRef(null);
  useKeyboard();

  // Each tab starts at the top
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [tab]);

  const theme = THEMES[data.settings.theme] || THEMES.ember;

  // Keep manifest in sync with saved theme on load
  useEffect(() => {
    const savedTheme = data.settings.theme || "ember";
    const link = document.querySelector("link[rel='manifest']");
    if (link) link.href = `./manifest-${savedTheme}.json`;
    const appleIcon = document.querySelector("link[rel='apple-touch-icon']");
    if (appleIcon) appleIcon.href = `./icon-${savedTheme}-192.png`;
  }, []);

  // Never write over saved data that couldn't be read
  useEffect(() => {
    if (unreadable === null) saveData(data);
  }, [data, unreadable]);

  // Keep the in-progress workout safe across reloads
  useEffect(() => {
    saveActiveWorkout(activeWorkout);
  }, [activeWorkout]);

  const unlockAudio = useCallback(() => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") ctx.resume();
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {
      console.error("unlockAudio failed", e);
    }
  }, []);

  const playAlarm = useCallback(() => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      [0, 0.35, 0.7].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.3, now + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.32);
      });
    } catch (e) {
      console.error("Audio failed", e);
    }
    if (navigator.vibrate) {
      try { navigator.vibrate([200, 100, 200, 100, 400]); } catch (_) {}
    }
  }, []);

  useEffect(() => {
    if (!floatingTimer) return;
    const id = setInterval(() => {
      setFloatingTimer((ft) => {
        if (!ft) return ft;
        const remaining = Math.ceil((ft.endTime - Date.now()) / 1000);
        if (remaining <= 0) {
          playAlarm();
          return null;
        }
        return ft;
      });
    }, 250);
    return () => clearInterval(id);
  }, [floatingTimer, playAlarm]);

  // ---- Data mutation helpers ----
  const updateExercise = (id, patch) => {
    setData((d) => ({ ...d, exercises: { ...d.exercises, [id]: { ...d.exercises[id], ...patch } } }));
  };

  const createExercise = (name, repRangeLow = 6, repRangeHigh = 10, restSeconds = 90) => {
    const id = uid();
    setData((d) => ({
      ...d,
      exercises: {
        ...d.exercises,
        [id]: { id, name, repRangeLow, repRangeHigh, restSeconds, history: [], note: "", notePermanent: false },
      },
    }));
    return id;
  };

  const deleteExercise = (id) => {
    setData((d) => {
      const ex = { ...d.exercises };
      delete ex[id];
      const tmpls = {};
      Object.values(d.templates).forEach((t) => {
        tmpls[t.id] = { ...t, exerciseIds: t.exerciseIds.filter((eid) => eid !== id) };
      });
      return { ...d, exercises: ex, templates: tmpls };
    });
  };

  const saveTemplate = (template) => {
    setData((d) => ({ ...d, templates: { ...d.templates, [template.id]: template } }));
  };

  const deleteTemplate = (id) => {
    setData((d) => {
      const t = { ...d.templates };
      delete t[id];
      return { ...d, templates: t };
    });
  };

  const buildSetsFromHistory = (exercise, deload = false, unit = "kg") => {
    const lastProgressSession = exercise?.history?.filter(h => !h.isDeload).slice(-1)[0];
    if (!lastProgressSession || lastProgressSession.sets.length === 0) {
      return [{ weight: "", reps: "", completed: false, pristine: false }];
    }
    if (deload) {
      const setCount = Math.ceil(lastProgressSession.sets.length / 2);
      const increment = unit === "lb" ? 2.5 : 2.5;
      return Array.from({ length: setCount }, (_, i) => {
        const srcSet = lastProgressSession.sets[i] || lastProgressSession.sets[0];
        const deloadWeight = Math.round(srcSet.weight * 0.65 / increment) * increment;
        return {
          weight: String(deloadWeight),
          reps: String(srcSet.reps),
          completed: false,
          pristine: true,
          lastWeight: deloadWeight,
          lastReps: srcSet.reps,
        };
      });
    }
    return lastProgressSession.sets.map((s) => ({
      weight: String(s.weight),
      reps: String(s.reps),
      completed: false,
      pristine: true,
      lastWeight: s.weight,
      lastReps: s.reps,
    }));
  };

  const startWorkoutFromTemplate = (template) => {
    if (activeWorkout) {
      notify("Workout in progress", `"${activeWorkout.name}" is still going. Finish or discard it before starting another.`);
      setWorkoutMinimised(false);
      return;
    }
    setActiveWorkout({
      id: uid(),
      name: template ? template.name : "Empty Workout",
      fromTemplateId: template ? template.id : null,
      startedAt: Date.now(),
      entries: (template ? template.exerciseIds : []).map((exerciseId) => ({
        exerciseId,
        sets: buildSetsFromHistory(data.exercises[exerciseId]),
      })),
      focusMode: false,
    });
  };

  const finishWorkout = (workout) => {
    const prResults = [];
    const newExercises = { ...data.exercises };
    const isDeload = !!workout.isDeload;

    workout.entries.forEach((entry) => {
      const ex = newExercises[entry.exerciseId];
      if (!ex) return;
      const completedSets = entry.sets.filter((s) => s.completed && s.weight !== "" && s.reps !== "");
      if (completedSets.length === 0) return;

      if (!isDeload) {
        const priorBestWeight = Math.max(0, ...ex.history.filter(h => !h.isDeload).flatMap((h) => h.sets.map((s) => s.weight)));
        const priorBest1RM = Math.max(0, ...ex.history.filter(h => !h.isDeload).flatMap((h) => h.sets.map((s) => epley1RM(s.weight, s.reps))));

        const prs = [];
        completedSets.forEach((s) => {
          const w = parseFloat(s.weight);
          const r = parseInt(s.reps);
          const oneRm = epley1RM(w, r);
          const weightPR = w > priorBestWeight && priorBestWeight > 0;
          const oneRmPR = oneRm > priorBest1RM && priorBest1RM > 0;
          if (weightPR || oneRmPR) {
            prs.push({ exerciseId: entry.exerciseId, exerciseName: ex.name, weight: w, reps: r, weightPR, oneRmPR });
          }
        });
        if (prs.length) {
          const best = prs.reduce((a, b) => (epley1RM(b.weight, b.reps) > epley1RM(a.weight, a.reps) ? b : a));
          prResults.push({ ...best, weightPR: prs.some((p) => p.weightPR), oneRmPR: prs.some((p) => p.oneRmPR) });
        }
      }

      newExercises[entry.exerciseId] = {
        ...ex,
        history: [
          ...ex.history,
          {
            workoutId: workout.id,
            date: new Date().toISOString(),
            isDeload,
            sets: completedSets.map((s) => ({
              weight: parseFloat(s.weight),
              reps: parseInt(s.reps),
              dropWeight: s.dropWeight ? parseFloat(s.dropWeight) : undefined,
              dropReps: s.dropReps ? parseInt(s.dropReps) : undefined,
            })),
          },
        ],
      };
    });

    const finishedAt = Date.now();
    const savedWorkout = {
      id: workout.id,
      name: workout.name,
      date: new Date().toISOString(),
      startedAt: workout.startedAt,
      finishedAt,
      isDeload,
      entries: workout.entries.map((e) => ({
        exerciseId: e.exerciseId,
        sets: e.sets.filter((s) => s.completed && s.weight !== "" && s.reps !== ""),
        note: e.noteWritten ? data.exercises[e.exerciseId]?.note || undefined : e.workoutNote,
      })),
    };

    let templateWasModified = false;
    if (workout.fromTemplateId && data.templates[workout.fromTemplateId]) {
      const tmpl = data.templates[workout.fromTemplateId];
      const tmplIds = tmpl.exerciseIds;
      const workoutIds = workout.entries.map((e) => e.exerciseId);
      // Templates only store the exercise list, so only that is worth asking about
      templateWasModified = tmplIds.join(",") !== workoutIds.join(",");
    }

    // Clear one-time notes after the workout
    const exercisesWithClearedNotes = { ...newExercises };
    workout.entries.forEach((entry) => {
      const ex = exercisesWithClearedNotes[entry.exerciseId];
      if (!ex) return;
      // Older versions stored notes under other names
      const { workoutSessionNote, ...kept } = ex;
      const carried = entry.workoutNote || workoutSessionNote;
      const done = entry.sets.some((set) => set.completed);
      if (entry.noteWritten) exercisesWithClearedNotes[entry.exerciseId] = kept;
      else if (carried) exercisesWithClearedNotes[entry.exerciseId] = { ...kept, note: carried, notePermanent: false };
      else if (done && !ex.notePermanent) exercisesWithClearedNotes[entry.exerciseId] = { ...kept, note: "" };
    });

    setData((d) => ({
      ...d,
      exercises: exercisesWithClearedNotes,
      workouts: { ...d.workouts, [workout.id]: savedWorkout },
    }));

    setFloatingTimer(null);
    setActiveWorkout(null);
    setFinishedSummary({
      workout: savedWorkout,
      prResults,
      durationSec: Math.round((finishedAt - workout.startedAt) / 1000),
      isNewWorkout: !workout.fromTemplateId,
      fromTemplateId: workout.fromTemplateId || null,
      templateWasModified,
      workoutEntries: workout.entries,
    });
  };

  // Changing the default unit never relabels logged weights: exercises with
  // history (or in the current workout) keep the unit they were logged in.
  const setUnit = (unit) => setData((d) => {
    if (unit === d.settings.unit) return d;
    const inWorkout = new Set((activeWorkout?.entries || []).map((e) => e.exerciseId));
    const exercises = {};
    Object.entries(d.exercises).forEach(([id, ex]) => {
      const used = ex.history.length > 0 || inWorkout.has(id);
      exercises[id] = used && !ex.unit ? { ...ex, unit: d.settings.unit } : ex;
    });
    return { ...d, exercises, settings: { ...d.settings, unit } };
  });
  const setTheme = (themeKey) => setData((d) => ({ ...d, settings: { ...d.settings, theme: themeKey } }));

  const exportData = () => {
    downloadText(JSON.stringify(data, null, 2), `ironlog-backup-${new Date().toISOString().slice(0, 10)}.json`);
  };

  const importData = (file) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      let imported = null;
      try {
        const parsed = JSON.parse(e.target.result);
        // Every IronLog export has both of these
        if (isObj(parsed) && isObj(parsed.exercises) && isObj(parsed.templates)) {
          imported = normaliseData(parsed);
        }
      } catch (_) {}
      if (!imported) {
        notify("Can't import that file", "That isn't a readable IronLog backup, so nothing was changed.");
        return;
      }
      const count = (d) => `${Object.keys(d.exercises).length} exercises, ${Object.keys(d.workouts).length} workouts`;
      const current = unreadable === null ? `your current data (${count(data)})` : "the unreadable saved data";
      const inProgress = activeWorkout ? " The workout in progress will be discarded." : "";
      if (!(await confirmAction("Import backup?", `Replace ${current} with this backup (${count(imported)})?${inProgress}`, "Replace", true))) return;
      keepUnreadableCopy();
      setActiveWorkout(null);
      setFloatingTimer(null);
      setData(imported);
      setUnreadable(null);
    };
    reader.readAsText(file);
  };

  // Stash unreadable data under its own key before anything replaces it
  const keepUnreadableCopy = () => {
    if (!unreadable) return;
    try {
      localStorage.setItem(`${STORAGE_KEY}-unreadable-${Date.now()}`, unreadable);
    } catch (e) {
      console.error("Couldn't keep a copy", e);
    }
  };

  const startFresh = async () => {
    if (!(await confirmAction("Start fresh?", "The app will be empty. Save a copy of the old data first.", "Start fresh", true))) return;
    keepUnreadableCopy();
    setUnreadable(null);
  };

  const clearAllData = () => {
    setActiveWorkout(null);
    setFloatingTimer(null);
    setData(defaultData());
  };

  const [workoutMinimised, setWorkoutMinimised] = useState(false);

  // When a workout starts, show it
  useEffect(() => {
    if (activeWorkout) setWorkoutMinimised(false);
  }, [activeWorkout?.id]);

  // Don't interrupt a workout that's on screen
  useAnnouncement(unreadable === null && (!activeWorkout || workoutMinimised) && !finishedSummary, exportData);

  if (unreadable !== null) {
    return (
      <RecoveryScreen
        onDownload={() => downloadText(unreadable, "ironlog-unreadable-data.json")}
        onImport={importData}
        onStartFresh={startFresh}
      />
    );
  }

  return (
    <div className="app-shell" style={{
      "--accent": theme.accent,
      "--accent-dim": theme.accentDim,
      "--accent-text": theme.accentText,
      "--steel": theme.steel,
    }}>
      <style>{GLOBAL_CSS + MOTION_CSS}</style>
      <DialogHost />

      {/* Active workout — hidden when minimised */}
      {activeWorkout && !workoutMinimised && (
        <div className="workout-screen">
        <ActiveWorkoutScreen
          workout={activeWorkout}
          setWorkout={setActiveWorkout}
          exercises={data.exercises}
          unit={data.settings.unit}
          theme={theme}
          updateExercise={updateExercise}
          createExercise={createExercise}
          buildSetsFromHistory={buildSetsFromHistory}
          onFinish={finishWorkout}
          onMinimise={() => setWorkoutMinimised(true)}
          onCancel={async () => {
            if (await confirmAction("Discard workout?", "Nothing will be saved.", "Discard", true)) {
              setFloatingTimer(null);
              setActiveWorkout(null);
            }
          }}
          floatingTimer={floatingTimer}
          setFloatingTimer={setFloatingTimer}
          playAlarm={playAlarm}
          unlockAudio={unlockAudio}
        />
        </div>
      )}

      {/* Main app — shown when workout minimised or no workout */}
      {(!activeWorkout || workoutMinimised) && (
        <div className="app-content" ref={contentRef}>
          {/* Return to workout banner */}
          {activeWorkout && workoutMinimised && (
            <button className="return-to-workout-banner" onClick={() => setWorkoutMinimised(false)}>
              <Zap size={14} />
              <span>{activeWorkout.name} · {fmtDuration(Math.round((Date.now() - activeWorkout.startedAt) / 1000))}</span>
              <ChevronRight size={14} />
            </button>
          )}

          {finishedSummary && (
            <FinishSummaryModal
              summary={finishedSummary}
              exercises={data.exercises}
              unit={data.settings.unit}
              theme={theme}
              onClose={() => setFinishedSummary(null)}
              onSaveAsTemplate={(name) => {
                const tmplId = uid();
                saveTemplate({
                  id: tmplId,
                  name,
                  exerciseIds: finishedSummary.workout.entries.map((e) => e.exerciseId),
                });
                setFinishedSummary(null);
              }}
              onUpdateTemplate={() => {
                if (finishedSummary.fromTemplateId && data.templates[finishedSummary.fromTemplateId]) {
                  const tmpl = data.templates[finishedSummary.fromTemplateId];
                  saveTemplate({
                    ...tmpl,
                    exerciseIds: finishedSummary.workoutEntries.map((e) => e.exerciseId),
                  });
                }
                setFinishedSummary(null);
              }}
            />
          )}

          {editingTemplate && (
            <TemplateEditorModal
              template={editingTemplate === "new" ? { id: uid(), name: "", exerciseIds: [] } : data.templates[editingTemplate]}
              exercises={data.exercises}
              createExercise={createExercise}
              onSave={(t) => {
                saveTemplate(t);
                setEditingTemplate(null);
              }}
              onDelete={(id) => {
                deleteTemplate(id);
                setEditingTemplate(null);
              }}
              onClose={() => setEditingTemplate(null)}
            />
          )}

          {viewingExercise && (
            <ExerciseDetailModal
              exercise={data.exercises[viewingExercise]}
              unit={data.settings.unit}
              onUpdate={(patch) => updateExercise(viewingExercise, patch)}
              onDelete={() => {
                deleteExercise(viewingExercise);
                setViewingExercise(null);
              }}
              onClose={() => setViewingExercise(null)}
            />
          )}

          <Transition id={tab} order={TABS.findIndex((t) => t.id === tab)}>
          {tab === "home" && (
            <HomeScreen
              unit={data.settings.unit}
              onDuplicate={(t) => saveTemplate({ ...t, id: uid(), name: `${t.name} copy`, exerciseIds: [...t.exerciseIds] })}
              onDeleteTemplate={deleteTemplate}
              templates={data.templates}
              exercises={data.exercises}
              workouts={data.workouts}
              onStartTemplate={startWorkoutFromTemplate}
              onStartEmpty={() => startWorkoutFromTemplate(null)}
              onEditTemplate={(id) => setEditingTemplate(id)}
              onNewTemplate={() => setEditingTemplate("new")}
            />
          )}
          {tab === "library" && (
            <LibraryScreen
              unit={data.settings.unit}
              onDelete={deleteExercise}
              exercises={data.exercises}
              onSelect={(id) => setViewingExercise(id)}
              createExercise={createExercise}
            />
          )}
          {tab === "graphs" && (
            <GraphsScreen exercises={data.exercises} workouts={data.workouts} templates={data.templates} unit={data.settings.unit} onSelect={(id) => setViewingExercise(id)} />
          )}
          {tab === "records" && (
            <RecordsScreen exercises={data.exercises} unit={data.settings.unit} onSelect={(id) => setViewingExercise(id)} />
          )}
          {tab === "settings" && (
            <SettingsScreen
              unit={data.settings.unit}
              setUnit={setUnit}
              currentTheme={data.settings.theme || "ember"}
              setTheme={setTheme}
              onExport={exportData}
              onImport={importData}
              onClearAll={clearAllData}
              workoutCount={Object.keys(data.workouts).length}
              exerciseCount={Object.keys(data.exercises).length}
            />
          )}
          </Transition>
        </div>
      )}

      {(!activeWorkout || workoutMinimised) && (
        <FloatingNav items={TABS} value={tab} onChange={setTab} />
      )}
    </div>
  );
}

// ---------- Recovery Screen ----------

function RecoveryScreen({ onDownload, onImport, onStartFresh }) {
  const fileRef = useRef(null);
  return (
    <div className="app-shell">
      <style>{GLOBAL_CSS + MOTION_CSS}</style>
      <DialogHost />
      <div className="app-content">
        <div className="screen">
          <header className="screen-header">
            <div className="eyebrow">IronLog</div>
            <h1>Couldn't read your data</h1>
          </header>
          <div className="empty-state">
            Your saved data is still on this phone and hasn't been changed. Save a copy first, then import a backup or start fresh.
          </div>
          <button className="primary-btn" style={{ marginBottom: 10 }} onClick={onDownload}>Save a copy of the data</button>
          <button className="secondary-btn" onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> Import backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.[0]) onImport(e.target.files[0]);
              e.target.value = "";
            }}
          />
          <button className="danger-btn" onClick={onStartFresh}>Start fresh</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Home Screen ----------

function HomeScreen({ templates, exercises, workouts, unit, onStartTemplate, onStartEmpty, onEditTemplate, onNewTemplate, onDuplicate, onDeleteTemplate }) {
  const longPress = useLongPress();
  const [expanded, setExpanded] = useState(null);
  const openMenu = async (t) => {
    const choice = await ask({ title: t.name || "Untitled template", actions: [
      { label: "Start workout", value: "start" },
      { label: "Edit", value: "edit" },
      { label: "Duplicate", value: "copy" },
      { label: "Delete", value: "delete", danger: true },
    ] });
    if (choice === "start") onStartTemplate(t);
    if (choice === "edit") onEditTemplate(t.id);
    if (choice === "copy") onDuplicate(t);
    if (choice === "delete" && (await confirmAction("Delete template?", "Your exercises and history are kept.", "Delete template", true))) onDeleteTemplate(t.id);
  };
  const templateList = Object.values(templates);

  const estimateDuration = (template) => {
    if (!template.exerciseIds.length) return null;
    let totalSecs = 0;
    template.exerciseIds.forEach((id) => {
      const ex = exercises[id];
      if (!ex) return;
      const lastSession = ex.history.filter(h => !h.isDeload).slice(-1)[0];
      const sets = lastSession ? lastSession.sets.length : 3;
      totalSecs += sets * (ex.restSeconds + 30); // rest + ~30s per set
    });
    const mins = Math.round(totalSecs / 60);
    return mins < 60 ? `~${mins} min` : `~${Math.floor(mins / 60)}h ${mins % 60}m`;
  };

  const streakWeeks = countStreakWeeks(Object.values(workouts || {}));

  return (
    <div className="screen">
      <header className="screen-header">
        <div className="eyebrow">IronLog</div>
        <h1>Today's session</h1>
        {streakWeeks > 0 && (
          <div className="streak-badge">
            <Flame size={13} /> {streakWeeks} week streak
          </div>
        )}
      </header>

      <button className="empty-start-btn" onClick={onStartEmpty}>
        <Plus size={22} strokeWidth={2.5} />
        <div>
          <div className="empty-start-title">Start empty workout</div>
          <div className="empty-start-sub">Add exercises as you go</div>
        </div>
      </button>

      <div className="section-row">
        <h2>Templates</h2>
        <button className="link-btn" onClick={onNewTemplate}>
          <Plus size={16} /> New
        </button>
      </div>

      {templateList.length === 0 && (
        <div className="empty-state">
          No templates yet. Finish a workout and save it as one, or build one from scratch.
        </div>
      )}

      <div className="template-list">
        {templateList.map((t) => {
          const duration = estimateDuration(t);
          return (
            <div key={t.id} className="template-card" {...longPress(() => openMenu(t))}>
              <div className="template-card-top">
                <div className="template-card-main" onClick={() => onStartTemplate(t)}>
                  <div className="template-card-title">{t.name || "Untitled template"}</div>
                  <div className="template-card-sub">
                    {t.exerciseIds.length === 0
                      ? "No exercises yet"
                      : t.exerciseIds.map((id) => exercises[id]?.name).filter(Boolean).join(" · ")}
                  </div>
                  {duration && <div className="template-card-duration">{duration}</div>}
                </div>
                <button
                  className="icon-btn-ghost"
                  aria-label={expanded === t.id ? "Hide details" : "Show details"}
                  aria-expanded={expanded === t.id}
                  onClick={() => setExpanded(expanded === t.id ? null : t.id)}
                >
                  <ChevronDown size={18} className={`chevron ${expanded === t.id ? "chevron-open" : ""}`} />
                </button>
                <button className="icon-btn-ghost" aria-label="Edit template" onClick={() => onEditTemplate(t.id)}>
                  <Edit2 size={16} />
                </button>
              </div>
              <Expand open={expanded === t.id}>
                <div className="template-details">
                  {t.exerciseIds.map((id) => {
                    const ex = exercises[id];
                    if (!ex) return null;
                    const last = ex.history.filter((h) => !h.isDeload).slice(-1)[0];
                    return (
                      <div className="mini-history-row" key={id}>
                        <span className="mini-history-date">{ex.name}</span>
                        <span className="mini-history-sets">
                          {last ? `${last.sets.map((x) => `${fmtNum(x.weight)}×${x.reps}`).join(", ")} ${ex.unit || unit}` : "Not logged yet"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Expand>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Library Screen ----------

function LibraryScreen({ exercises, unit, onSelect, createExercise, onDelete }) {
  const longPress = useLongPress();
  const openMenu = async (ex) => {
    const choice = await ask({ title: ex.name, actions: [{ label: "Open", value: "open" }, { label: "Delete", value: "delete", danger: true }] });
    if (choice === "open") onSelect(ex.id);
    if (choice === "delete" && (await confirmAction(`Delete "${ex.name}"?`, "This removes all its history.", "Delete exercise", true))) onDelete(ex.id);
  };
  const [query, setQuery] = useState("");
  const list = Object.values(exercises)
    .filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const handleAdd = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const id = createExercise(trimmed);
    setQuery("");
    onSelect(id);
  };

  const exactMatch = list.some((e) => e.name.toLowerCase() === query.trim().toLowerCase());

  return (
    <div className="screen">
      <header className="screen-header">
        <div className="eyebrow">Library</div>
        <h1>Exercises</h1>
      </header>

      <div className="search-row">
        <input
          className="text-input"
          placeholder="Search or add an exercise…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && query.trim() && !exactMatch) handleAdd();
          }}
        />
        {query.trim() && !exactMatch && (
          <button className="add-inline-btn" onClick={handleAdd}>
            <Plus size={18} />
          </button>
        )}
      </div>

      {list.length === 0 && (
        <div className="empty-state">
          {query.trim() ? `No matches. Tap + to add "${query.trim()}".` : "No exercises yet — type a name above to add your first one."}
        </div>
      )}

      <div className="exercise-list">
        {list.map((ex) => {
          const lastSession = ex.history[ex.history.length - 1];
          return (
            <div key={ex.id} className="exercise-row" onClick={() => onSelect(ex.id)} {...longPress(() => openMenu(ex))}>
              <div>
                <div className="exercise-row-name">{ex.name}</div>
                <div className="exercise-row-meta">
                  {ex.repRangeLow}–{ex.repRangeHigh} reps · {ex.history.length} session{ex.history.length === 1 ? "" : "s"}
                </div>
              </div>
              {lastSession && (
                <div className="exercise-row-last">
                  {fmtNum(lastSession.sets[lastSession.sets.length - 1]?.weight)}{ex.unit || unit} × {lastSession.sets[lastSession.sets.length - 1]?.reps}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Exercise Detail Modal ----------

function ExerciseDetailModal({ exercise, unit, onUpdate, onDelete, onClose }) {
  const [name, setName] = useState(exercise.name);
  const [low, setLow] = useState(exercise.repRangeLow);
  const [high, setHigh] = useState(exercise.repRangeHigh);
  const [rest, setRest] = useState(exercise.restSeconds);
  const [note, setNote] = useState(exercise.note || "");
  const [notePermanent, setNotePermanent] = useState(exercise.notePermanent || false);

  const commit = () => {
    onUpdate({
      name: name.trim() || exercise.name,
      repRangeLow: parseInt(low) || exercise.repRangeLow,
      repRangeHigh: parseInt(high) || exercise.repRangeHigh,
      restSeconds: parseInt(rest) || exercise.restSeconds,
      note: note.trim(),
      notePermanent,
    });
  };

  const recentHistory = [...exercise.history].reverse().slice(0, 6);

  return (
    <Modal onClose={() => { commit(); onClose(); }} title="Exercise">
      <div className="field-group">
        <label className="field-label">Name</label>
        <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} />
      </div>
      <div className="field-row">
        <div className="field-group">
          <label className="field-label">Rep range low</label>
          <input className="text-input" type="number" value={low} onChange={(e) => setLow(e.target.value)} onBlur={commit} />
        </div>
        <div className="field-group">
          <label className="field-label">Rep range high</label>
          <input className="text-input" type="number" value={high} onChange={(e) => setHigh(e.target.value)} onBlur={commit} />
        </div>
      </div>
      <div className="field-group">
        <label className="field-label">Default rest (seconds)</label>
        <input className="text-input" type="number" value={rest} onChange={(e) => setRest(e.target.value)} onBlur={commit} />
      </div>

      <div className="field-group">
        <label className="field-label">Note</label>
        <textarea
          className="text-input"
          style={{ minHeight: 72, resize: "none" }}
          placeholder="e.g. Keep elbows tucked, pause at bottom…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={commit}
        />
        <div className="note-type-row">
          <span className="field-label" style={{ marginBottom: 0 }}>Show note</span>
          <div className="segmented" style={{ width: "auto" }}>
            <button className={!notePermanent ? "segmented-active" : ""} onClick={() => { setNotePermanent(false); }}>Next session only</button>
            <button className={notePermanent ? "segmented-active" : ""} onClick={() => { setNotePermanent(true); }}>Always</button>
          </div>
        </div>
      </div>

      {recentHistory.length > 0 && (
        <div className="field-group">
          <label className="field-label">Recent sessions</label>
          <div className="mini-history">
            {recentHistory.map((h, i) => (
              <div className="mini-history-row" key={i}>
                <span className="mini-history-date">{fmtDate(h.date)}</span>
                <span className="mini-history-sets">
                  {h.sets.map((s, j) => `${fmtNum(s.weight)}×${s.reps}`).join(", ")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <button className="danger-btn" onClick={async () => { if (await confirmAction(`Delete "${exercise.name}"?`, "This removes all its history.", "Delete exercise", true)) onDelete(); }}>
        <Trash2 size={16} /> Delete exercise
      </button>
    </Modal>
  );
}

// ---------- Template Editor Modal ----------

function TemplateEditorModal({ template, exercises, createExercise, onSave, onDelete, onClose }) {
  const [name, setName] = useState(template.name);
  const [exerciseIds, setExerciseIds] = useState(template.exerciseIds);
  const [query, setQuery] = useState("");

  const available = Object.values(exercises)
    .filter((e) => !exerciseIds.includes(e.id))
    .filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const exactMatch = available.some((e) => e.name.toLowerCase() === query.trim().toLowerCase()) ||
    exerciseIds.some((id) => exercises[id]?.name.toLowerCase() === query.trim().toLowerCase());

  const addExisting = (id) => {
    setExerciseIds((ids) => [...ids, id]);
    setQuery("");
  };

  const addNew = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const id = createExercise(trimmed);
    setExerciseIds((ids) => [...ids, id]);
    setQuery("");
  };

  const removeExercise = (id) => setExerciseIds((ids) => ids.filter((x) => x !== id));

  const move = (index, dir) => {
    setExerciseIds((ids) => {
      const next = [...ids];
      const target = index + dir;
      if (target < 0 || target >= next.length) return next;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleSave = () => {
    if (!name.trim()) {
      notify("Name needed", "Give your template a name first.");
      return;
    }
    onSave({ ...template, name: name.trim(), exerciseIds });
  };

  return (
    <Modal onClose={onClose} title={template.name ? "Edit template" : "New template"}>
      <div className="field-group">
        <label className="field-label">Template name</label>
        <input className="text-input" placeholder="e.g. Push Day" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>

      <div className="field-group">
        <label className="field-label">Exercises</label>
        {exerciseIds.length === 0 && <div className="empty-state-small">No exercises added yet.</div>}
        <div className="template-exercise-list">
          {exerciseIds.map((id, i) => (
            <div className="template-exercise-row" key={id}>
              <div className="reorder-col">
                <button className="reorder-btn" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
                <button className="reorder-btn" disabled={i === exerciseIds.length - 1} onClick={() => move(i, 1)}>▼</button>
              </div>
              <div className="template-exercise-name">{exercises[id]?.name}</div>
              <button className="icon-btn-ghost" onClick={() => removeExercise(id)}>
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="field-group">
        <label className="field-label">Add exercise</label>
        <input
          className="text-input"
          placeholder="Search library or type new…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && query.trim() && !exactMatch) addNew();
          }}
        />
        {query.trim() && (
          <div className="picker-list">
            {available.slice(0, 6).map((e) => (
              <button key={e.id} className="picker-item" onClick={() => addExisting(e.id)}>
                {e.name}
              </button>
            ))}
            {!exactMatch && (
              <button className="picker-item picker-item-new" onClick={addNew}>
                <Plus size={14} /> Add "{query.trim()}" as new exercise
              </button>
            )}
          </div>
        )}
      </div>

      <button className="primary-btn" onClick={handleSave}>Save template</button>
      {template.name && (
        <button className="danger-btn" onClick={async () => { if (await confirmAction("Delete template?", "Your exercises and history are kept.", "Delete template", true)) onDelete(template.id); }}>
          <Trash2 size={16} /> Delete template
        </button>
      )}
    </Modal>
  );
}

// ---------- Graphs Screen ----------

function GraphsScreen({ exercises, workouts, templates, unit, onSelect }) {
  const [view, setView] = useState("progress");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState({});

  const deloadSessions = Object.values(workouts || {})
    .filter(w => w.isDeload)
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const daysBetween = (a, b) => Math.round(Math.abs(new Date(a) - new Date(b)) / 86400000);

  // Group exercises by template
  const templateList = Object.values(templates || {});
  const allExerciseIds = new Set(templateList.flatMap(t => t.exerciseIds));
  const groups = [
    ...templateList.map(t => ({
      id: t.id,
      name: t.name,
      exercises: t.exerciseIds.map(id => exercises[id]).filter(ex => ex && ex.history.filter(h => !h.isDeload).length > 0),
    })).filter(g => g.exercises.length > 0),
    {
      id: "other",
      name: "Other",
      exercises: Object.values(exercises).filter(ex =>
        !allExerciseIds.has(ex.id) && ex.history.filter(h => !h.isDeload).length > 0
      ),
    },
  ].filter(g => g.exercises.length > 0);

  const toggleCollapse = (id) => setCollapsed(c => ({ ...c, [id]: !c[id] }));

  const filteredGroups = query.trim()
    ? [{ id: "search", name: "Results", exercises: Object.values(exercises).filter(ex =>
        ex.name.toLowerCase().includes(query.toLowerCase()) &&
        ex.history.filter(h => !h.isDeload).length > 0
      )}]
    : groups;

  return (
    <div className="screen">
      <header className="screen-header">
        <div className="eyebrow">Progress</div>
        <h1>Graphs</h1>
      </header>

      <div className="segmented" style={{ marginBottom: 16 }}>
        <button className={view === "progress" ? "segmented-active" : ""} onClick={() => setView("progress")}>Progress</button>
        <button className={view === "deload" ? "segmented-active" : ""} onClick={() => setView("deload")}>Deload</button>
      </div>

      {view === "progress" && (
        <>
          <div className="search-row" style={{ marginBottom: 16 }}>
            <input
              className="text-input"
              placeholder="Search exercises…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {filteredGroups.length === 0 && (
            <div className="empty-state">Log a few workouts and your progress graphs will show up here.</div>
          )}

          {filteredGroups.map(group => (
            <div key={group.id} className="graph-group">
              {group.id !== "search" && (
                <button className="graph-group-header" onClick={() => toggleCollapse(group.id)}>
                  <span className="graph-group-title">{group.name}</span>
                  <span className="graph-group-chevron">{collapsed[group.id] ? "▶" : "▼"}</span>
                </button>
              )}
              {!collapsed[group.id] && (
                <div className="graph-card-list" style={{ marginBottom: 8 }}>
                  {group.exercises.map(ex => (
                    <ExerciseGraphCard key={ex.id} exercise={ex} unit={unit} onClick={() => onSelect(ex.id)} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {view === "deload" && (
        <>
          {deloadSessions.length === 0 && (
            <div className="empty-state">No deload workouts logged yet. Toggle "Deload workout" inside an active workout to record one.</div>
          )}
          <div className="deload-history-list">
            {deloadSessions.map((w, i) => {
              const next = deloadSessions[i + 1];
              const gap = next ? daysBetween(w.date, next.date) : null;
              return (
                <div className="deload-history-card" key={w.id}>
                  <div className="deload-history-name">{w.name}</div>
                  <div className="deload-history-date">{fmtDate(w.date)}</div>
                  {gap && <div className="deload-history-gap">{gap} days since previous deload</div>}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function computePlateauFlag(history, n = 4) {
  if (history.length < n + 1) return false;
  const recent = history.slice(-n);
  const before = history.slice(0, -n);
  const bestBefore = Math.max(...before.flatMap((h) => h.sets.map((s) => epley1RM(s.weight, s.reps))), 0);
  const bestRecent = Math.max(...recent.flatMap((h) => h.sets.map((s) => epley1RM(s.weight, s.reps))), 0);
  return bestRecent <= bestBefore;
}

function ExerciseGraphCard({ exercise, unit, onClick }) {
  const progressHistory = exercise.history.filter(h => !h.isDeload);
  const plateaued = computePlateauFlag(progressHistory);
  const chartData = progressHistory.map((h) => ({
    date: fmtDate(h.date),
    oneRm: Math.max(...h.sets.map((s) => epley1RM(s.weight, s.reps))),
  }));
  const latest = chartData[chartData.length - 1]?.oneRm;

  return (
    <div className="graph-card" onClick={onClick}>
      <div className="graph-card-header">
        <div>
          <div className="graph-card-title">{exercise.name}</div>
          <div className="graph-card-sub">Est. 1RM {fmtNum(latest)}{exercise.unit || unit}</div>
        </div>
        {plateaued && (
          <div className="plateau-badge" title="No improvement in recent sessions">
            <TrendingUp size={12} />
          </div>
        )}
      </div>
      <div className="graph-card-chart">
        <ResponsiveContainer width="100%" height={70}>
          <LineChart data={chartData}>
            <Line type="monotone" dataKey="oneRm" stroke="var(--accent)" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ---------- Records Screen ----------

function RecordsScreen({ exercises, unit, onSelect }) {
  const records = Object.values(exercises)
    .map((ex) => {
      const progressHistory = ex.history.filter(h => !h.isDeload);
      if (!progressHistory.length) return null;
      const bestWeight = Math.max(...progressHistory.flatMap(h => h.sets.map(s => s.weight)));
      const best1RM = Math.max(...progressHistory.flatMap(h => h.sets.map(s => epley1RM(s.weight, s.reps))));
      const bestSet = progressHistory.flatMap(h => h.sets).find(s => epley1RM(s.weight, s.reps) === best1RM);
      const dateOfBest = progressHistory.slice().reverse().find(h =>
        h.sets.some(s => epley1RM(s.weight, s.reps) === best1RM)
      )?.date;
      return { ex, bestWeight, best1RM, bestSet, dateOfBest };
    })
    .filter(Boolean)
    .sort((a, b) => a.ex.name.localeCompare(b.ex.name));

  return (
    <div className="screen">
      <header className="screen-header">
        <div className="eyebrow">All-time</div>
        <h1>Records</h1>
      </header>

      {records.length === 0 && (
        <div className="empty-state">Log some workouts and your personal records will appear here.</div>
      )}

      <div className="records-list">
        {records.map(({ ex, bestWeight, best1RM, bestSet, dateOfBest }) => (
          <div className="record-card" key={ex.id} onClick={() => onSelect(ex.id)}>
            <div className="record-name">{ex.name}</div>
            <div className="record-stats">
              <div className="record-stat">
                <div className="record-stat-value"><CountUp value={bestWeight} format={fmtNum} /><span className="record-stat-unit">{ex.unit || unit}</span></div>
                <div className="record-stat-label">Best weight</div>
              </div>
              <div className="record-stat-divider" />
              <div className="record-stat">
                <div className="record-stat-value"><CountUp value={best1RM} format={fmtNum} /><span className="record-stat-unit">{ex.unit || unit}</span></div>
                <div className="record-stat-label">Est. 1RM</div>
              </div>
              {bestSet && (
                <>
                  <div className="record-stat-divider" />
                  <div className="record-stat">
                    <div className="record-stat-value">{fmtNum(bestSet.weight)}×{bestSet.reps}</div>
                    <div className="record-stat-label">{dateOfBest ? fmtDate(dateOfBest) : "Best set"}</div>
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Settings Screen ----------

function SettingsScreen({ unit, setUnit, currentTheme, setTheme, onExport, onImport, onClearAll, workoutCount, exerciseCount }) {
  const fileRef = useRef(null);
  const [pendingTheme, setPendingTheme] = useState(currentTheme);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [showReinstallModal, setShowReinstallModal] = useState(false);

  const handleSaveTheme = () => {
    setTheme(pendingTheme);
    // Swap the manifest so reinstalling picks up the right icon
    const link = document.querySelector("link[rel='manifest']");
    if (link) link.href = `./manifest-${pendingTheme}.json`;
    const appleIcon = document.querySelector("link[rel='apple-touch-icon']");
    if (appleIcon) appleIcon.href = `./icon-${pendingTheme}-192.png`;
    setShowThemePicker(false);
    setShowReinstallModal(true);
  };

  return (
    <div className="screen">
      <header className="screen-header">
        <div className="eyebrow">Settings</div>
        <h1>Preferences & data</h1>
      </header>

      <div className="settings-section">
        <div className="settings-label">Units</div>
        <div className="segmented">
          <button className={unit === "kg" ? "segmented-active" : ""} onClick={() => setUnit("kg")}>kg</button>
          <button className={unit === "lb" ? "segmented-active" : ""} onClick={() => setUnit("lb")}>lb</button>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-label">Appearance</div>
        <button className="secondary-btn" onClick={() => { setPendingTheme(currentTheme); setShowThemePicker(true); }}>
          <span className="theme-btn-swatch" style={{ background: THEMES[currentTheme]?.accent || THEMES.ember.accent }} />
          Change App Theme
        </button>
      </div>

      <div className="settings-section">
        <div className="settings-label">Your data</div>
        <div className="settings-stat">{exerciseCount} exercises · {workoutCount} workouts logged</div>
        <button className="secondary-btn" onClick={onExport}>
          <Download size={16} /> Export backup (.json)
        </button>
        <button className="secondary-btn" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Import backup
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            if (e.target.files?.[0]) onImport(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="settings-section">
        <button
          className="danger-btn"
          onClick={async () => {
            if (await confirmAction("Clear all data?", "This deletes every exercise, template and workout. Export a backup first if you're not sure.", "Delete everything", true)) {
              onClearAll();
            }
          }}
        >
          <Trash2 size={16} /> Clear all data
        </button>
      </div>

      <div className="settings-stat">IronLog v{pkg.version}</div>

      {showThemePicker && (
        <ThemePickerModal
          pendingTheme={pendingTheme}
          setPendingTheme={setPendingTheme}
          onSave={handleSaveTheme}
          onClose={() => setShowThemePicker(false)}
        />
      )}

      {showReinstallModal && (
        <ReinstallModal onExport={onExport} onClose={() => setShowReinstallModal(false)} />
      )}
    </div>
  );
}

// ---------- Theme Picker Modal ----------

function ThemePickerModal({ pendingTheme, setPendingTheme, onSave, onClose }) {
  return (
    <Modal onClose={onClose} title="App Theme">
      <p className="theme-picker-desc">Choose an accent colour. Changes apply instantly across the app.</p>
      <div className="theme-swatch-grid">
        {Object.entries(THEMES).map(([key, t]) => (
          <button
            key={key}
            className={`theme-swatch-btn ${pendingTheme === key ? "theme-swatch-active" : ""}`}
            onClick={() => setPendingTheme(key)}
            style={{ "--swatch": t.accent }}
          >
            <span className="theme-swatch-circle" style={{ background: t.accent }}>
              {pendingTheme === key && <Check size={18} strokeWidth={3} color="#fff" />}
            </span>
            <span className="theme-swatch-name">{t.name}</span>
          </button>
        ))}
      </div>
      <button className="primary-btn" style={{ marginTop: 24 }} onClick={onSave}>
        Save Theme
      </button>
    </Modal>
  );
}

// ---------- Reinstall Modal ----------

function ReinstallModal({ onExport, onClose }) {
  return (
    <Modal onClose={onClose} title="Theme applied!">
      <div className="reinstall-body">
        Your new accent colour is active across the app. The <strong>Home Screen icon</strong> stays as it was, and you don't need to change it.
        <br /><br />
        To change it you'd have to remove IronLog and add it again, which <strong>can erase your data</strong>. Export a backup first, then import it after reinstalling from:
      </div>
      <a
        className="reinstall-link"
        href={PWA_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        {PWA_URL}
      </a>
      <button className="secondary-btn" style={{ marginTop: 16 }} onClick={onExport}>
        <Download size={16} /> Export backup
      </button>
      <button className="primary-btn" onClick={onClose}>Got it</button>
    </Modal>
  );
}

// ---------- Active Workout Screen ----------

function ActiveWorkoutScreen({ workout, setWorkout, exercises, unit, theme, updateExercise, createExercise, buildSetsFromHistory, onFinish, onMinimise, onCancel, floatingTimer, setFloatingTimer, playAlarm, unlockAudio }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setElapsed(Math.round((Date.now() - workout.startedAt) / 1000)), 1000);
    return () => clearInterval(id);
  }, [workout.startedAt]);

  const startTimer = (exerciseId, seconds, mini = false) => {
    unlockAudio();
    setFloatingTimer({
      endTime: Date.now() + seconds * 1000,
      exerciseId,
      label: exerciseId ? (exercises[exerciseId]?.name || "Rest") : "Rest",
      totalSeconds: seconds,
      startMini: mini,
    });
  };

  const addSet = (entryIndex) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      entries[entryIndex] = {
        ...entries[entryIndex],
        sets: [...entries[entryIndex].sets, { weight: "", reps: "", completed: false, pristine: false }],
      };
      return { ...w, entries };
    });
  };

  const updateSet = (entryIndex, setIndex, patch) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      const sets = [...entries[entryIndex].sets];
      const wasPristine = sets[setIndex].pristine;
      sets[setIndex] = { ...sets[setIndex], ...patch };
      if (wasPristine && ("weight" in patch || "reps" in patch)) {
        sets[setIndex].pristine = false;
      }
      // Propagate weight change to all subsequent incomplete sets
      if ("weight" in patch) {
        for (let i = setIndex + 1; i < sets.length; i++) {
          if (!sets[i].completed) {
            sets[i] = { ...sets[i], weight: patch.weight, pristine: false };
          }
        }
      }
      entries[entryIndex] = { ...entries[entryIndex], sets };
      return { ...w, entries };
    });
  };

  const completeSet = (entryIndex, setIndex) => {
    const entry = workout.entries[entryIndex];
    const set = entry.sets[setIndex];
    if (set.weight === "" || set.reps === "") return false;
    if (set.hasDropSet && (set.dropWeight === "" || set.dropWeight === undefined || set.dropReps === "" || set.dropReps === undefined)) return false;
    haptic("medium");
    updateSet(entryIndex, setIndex, { completed: true });
    const ex = exercises[entry.exerciseId];
    const restSeconds = workout.isDeload ? Math.round(ex.restSeconds * 0.6) : ex.restSeconds;
    if (ex) startTimer(entry.exerciseId, restSeconds, !workout.focusMode);
    return true;
  };

  const removeSet = (entryIndex, setIndex) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      entries[entryIndex] = { ...entries[entryIndex], sets: entries[entryIndex].sets.filter((_, i) => i !== setIndex) };
      return { ...w, entries };
    });
  };

  const addDropSet = (entryIndex, setIndex) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      const sets = [...entries[entryIndex].sets];
      const currentWeight = parseFloat(sets[setIndex].weight);
      const dropWeight = currentWeight > 0
        ? String(Math.round(currentWeight * 0.75 * 4) / 4) // nearest 0.25
        : "";
      sets[setIndex] = { ...sets[setIndex], hasDropSet: true, dropWeight, dropReps: "" };
      entries[entryIndex] = { ...entries[entryIndex], sets };
      return { ...w, entries };
    });
  };

  const removeDropSet = (entryIndex, setIndex) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      const sets = [...entries[entryIndex].sets];
      const { hasDropSet, dropWeight, dropReps, ...rest } = sets[setIndex];
      sets[setIndex] = rest;
      entries[entryIndex] = { ...entries[entryIndex], sets };
      return { ...w, entries };
    });
  };

  const addExerciseToWorkout = (exerciseId) => {
    const ex = exercises[exerciseId];
    const initialSets = buildSetsFromHistory(ex, workout.isDeload, unit);
    setWorkout((w) => ({
      ...w,
      entries: [...w.entries, { exerciseId, sets: initialSets }],
    }));
    setPickerOpen(false);
  };

  const removeExerciseFromWorkout = (entryIndex) => {
    setWorkout((w) => ({ ...w, entries: w.entries.filter((_, i) => i !== entryIndex) }));
  };

  const moveExercise = (entryIndex, dir) => {
    setWorkout((w) => {
      const entries = [...w.entries];
      const target = entryIndex + dir;
      if (target < 0 || target >= entries.length) return w;
      [entries[entryIndex], entries[target]] = [entries[target], entries[entryIndex]];
      return { ...w, entries };
    });
  };

  const toggleDeload = () => {
    setWorkout((w) => {
      const isDeload = !w.isDeload;
      const entries = w.entries.map((entry) => {
        const ex = exercises[entry.exerciseId];
        return {
          ...entry,
          sets: buildSetsFromHistory(ex, isDeload, unit),
        };
      });
      return { ...w, isDeload, entries };
    });
  };

  const anyCompleted = workout.entries.some((e) => e.sets.some((s) => s.completed));
  const [manualTimerOpen, setManualTimerOpen] = useState(false);
  const [viewingExerciseInWorkout, setViewingExerciseInWorkout] = useState(null);

  const handleFinish = async () => {
    if (!anyCompleted) {
      if (!(await confirmAction("No sets logged", "Finish the workout anyway?", "Finish"))) return;
    }
    onFinish(workout);
  };

  const toggleFocusMode = () => setWorkout((w) => ({ ...w, focusMode: !w.focusMode }));

  // Compute first incomplete position for focus mode sync
  const firstIncomplete = (() => {
    for (let ei = 0; ei < workout.entries.length; ei++) {
      const sets = workout.entries[ei].sets;
      for (let si = 0; si < sets.length; si++) {
        if (!sets[si].completed) return { entryIndex: ei, setIndex: si };
      }
    }
    return { entryIndex: 0, setIndex: 0 };
  })();

  return (
    <div className="app-shell" style={{
      "--accent": theme.accent,
      "--accent-dim": theme.accentDim,
      "--accent-text": theme.accentText,
      "--steel": theme.steel,
    }}>
      <style>{GLOBAL_CSS + MOTION_CSS}</style>

      <div className="workout-topbar">
        <button className="icon-btn-ghost" onClick={onMinimise} title="Minimise workout">
          <ChevronDown size={20} />
        </button>
        <div className="workout-topbar-center">
          <div className="workout-topbar-title">{workout.name}{workout.isDeload ? " · Deload" : ""}</div>
          <div className="workout-topbar-timer">{fmtDuration(elapsed)}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center" }}>
          <button className="icon-btn-ghost" onClick={() => setManualTimerOpen(true)} title="Start timer">
            <RotateCcw size={16} />
          </button>
          <button className="icon-btn-ghost" onClick={toggleFocusMode} title="Toggle focus mode">
            {workout.focusMode ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button className="icon-btn-ghost" onClick={onCancel} title="Discard workout">
            <X size={18} />
          </button>
        </div>
      </div>

      {floatingTimer && (
        <FloatingTimerPill timer={floatingTimer} onCancel={() => setFloatingTimer(null)} />
      )}

      {/* Deload toggle — hides once any set is completed */}
      {!anyCompleted && (
        <div className="deload-bar">
          <span className="deload-bar-label">Deload workout</span>
          <button
            className={`deload-toggle ${workout.isDeload ? "deload-toggle-on" : ""}`}
            onClick={toggleDeload}
          >
            <span className="deload-toggle-knob" />
          </button>
        </div>
      )}

      <div className="app-content workout-content">
        {workout.focusMode ? (
          <FocusModeView
            unit={unit}
            workout={workout}
            exercises={exercises}
            completeSet={completeSet}
            updateSet={updateSet}
            addSet={addSet}
            removeSet={removeSet}
            addDropSet={addDropSet}
            removeDropSet={removeDropSet}
            updateExercise={updateExercise}
            initialEntryIndex={firstIncomplete.entryIndex}
            initialSetIndex={firstIncomplete.setIndex}
            onExerciseNamePress={(exerciseId) => setViewingExerciseInWorkout(exerciseId)}
          />
        ) : (
          <ListModeView
            markNoteWritten={(i) => setWorkout((w) => ({ ...w, entries: w.entries.map((e, j) => (j === i ? { ...e, noteWritten: true, workoutNote: undefined } : e)) }))}
            workout={workout}
            exercises={exercises}
            unit={unit}
            updateSet={updateSet}
            completeSet={completeSet}
            addSet={addSet}
            removeSet={removeSet}
            addDropSet={addDropSet}
            removeDropSet={removeDropSet}
            removeExerciseFromWorkout={removeExerciseFromWorkout}
            moveExercise={moveExercise}
            updateExercise={updateExercise}
            onExerciseNamePress={(exerciseId) => setViewingExerciseInWorkout(exerciseId)}
          />
        )}

        {!workout.focusMode && (
          <button className="add-exercise-btn" onClick={() => setPickerOpen(true)}>
            <Plus size={18} /> Add exercise
          </button>
        )}

        <button className="primary-btn finish-btn" onClick={handleFinish}>
          Finish workout
        </button>
      </div>

      {pickerOpen && (
        <ExercisePickerModal
          exercises={exercises}
          createExercise={createExercise}
          onPick={addExerciseToWorkout}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {manualTimerOpen && (
        <ManualTimerModal
          timer={floatingTimer}
          onAdjust={(delta) => setFloatingTimer((t) => {
            if (!t) return t;
            const endTime = t.endTime + delta * 1000;
            const left = Math.ceil((endTime - Date.now()) / 1000);
            if (left <= 0) return t; // never ends the rest by accident
            return { ...t, endTime, totalSeconds: Math.max(left, t.totalSeconds + delta) };
          })}
          onStart={(seconds) => {
            startTimer(null, seconds);
            setManualTimerOpen(false);
          }}
          onClose={() => setManualTimerOpen(false)}
        />
      )}

      {viewingExerciseInWorkout && exercises[viewingExerciseInWorkout] && (
        <ExerciseQuickViewModal
          exercise={exercises[viewingExerciseInWorkout]}
          unit={unit}
          onClose={() => setViewingExerciseInWorkout(null)}
        />
      )}
    </div>
  );
}

function ExercisePickerModal({ exercises, createExercise, onPick, onClose }) {
  const [query, setQuery] = useState("");
  const list = Object.values(exercises)
    .filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const exactMatch = list.some((e) => e.name.toLowerCase() === query.trim().toLowerCase());

  const handleAddNew = () => {
    const id = createExercise(query.trim());
    onPick(id);
  };

  return (
    <Modal onClose={onClose} title="Add exercise">
      <input
        className="text-input"
        placeholder="Search or type new exercise…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter" && query.trim() && !exactMatch) handleAddNew();
        }}
      />
      <div className="picker-list picker-list-tall">
        {list.map((e) => (
          <button key={e.id} className="picker-item" onClick={() => onPick(e.id)}>
            {e.name}
          </button>
        ))}
        {query.trim() && !exactMatch && (
          <button className="picker-item picker-item-new" onClick={handleAddNew}>
            <Plus size={14} /> Add "{query.trim()}" as new exercise
          </button>
        )}
      </div>
    </Modal>
  );
}

// ---------- Exercise notes ----------

const noteOf = (exercise, entry) => exercise.note || exercise.workoutSessionNote || entry.workoutNote || "";

function NoteBanner({ exercise, entry }) {
  const note = noteOf(exercise, entry);
  if (!note) return null;
  return (
    <div className="exercise-note-banner">
      {note}
      {entry.noteWritten && !exercise.notePermanent && <div className="note-hint">Saved for next time</div>}
    </div>
  );
}

// ---------- List Mode ----------

function ListModeView({ workout, exercises, unit, markNoteWritten, updateSet, completeSet, addSet, removeSet, addDropSet, removeDropSet, removeExerciseFromWorkout, moveExercise, updateExercise, onExerciseNamePress }) {
  const [editingRepRange, setEditingRepRange] = useState(null);
  const [editingRest, setEditingRest] = useState(null);
  const [editingNote, setEditingNote] = useState(null); // entryIndex
  const [noteText, setNoteText] = useState("");
  const [noteAlways, setNoteAlways] = useState(false);

  return (
    <div className="list-mode">
      {workout.entries.map((entry, entryIndex) => {
        const ex = exercises[entry.exerciseId];
        if (!ex) return null;
        const isEditingRepRange = editingRepRange === entryIndex;
        const isEditingRest = editingRest === entryIndex;
        const exUnit = ex.unit || unit;
        const isFirst = entryIndex === 0;
        const isLast = entryIndex === workout.entries.length - 1;

        return (
          <div className="exercise-block" key={entryIndex}>
            <div className="exercise-block-header">
              <div className="reorder-col" style={{ marginRight: 8 }}>
                <button className="reorder-btn" disabled={isFirst} onClick={() => moveExercise(entryIndex, -1)}>▲</button>
                <button className="reorder-btn" disabled={isLast} onClick={() => moveExercise(entryIndex, 1)}>▼</button>
              </div>
              <div className="exercise-block-title-group" style={{ flex: 1 }}>
                <button
                  className="exercise-block-title-btn"
                  onClick={() => onExerciseNamePress && onExerciseNamePress(ex.id)}
                >
                  {ex.name}
                </button>
                <div className="exercise-block-sub">
                  {ex.repRangeLow}–{ex.repRangeHigh} reps · {exUnit}
                </div>
              </div>
              <button
                className="icon-btn-ghost"
                onClick={() => {
                  setEditingRepRange(isEditingRepRange ? null : entryIndex);
                  setEditingRest(null);
                }}
                title="Edit rep range"
              >
                <Edit2 size={15} />
              </button>
              <button className="icon-btn-ghost" onClick={() => removeExerciseFromWorkout(entryIndex)}>
                <X size={16} />
              </button>
            </div>

            {isEditingRepRange && (
              <InlineRepRangeEditor
                exercise={ex}
                globalUnit={unit}
                onUpdate={(patch) => updateExercise(ex.id, patch)}
                onClose={() => setEditingRepRange(null)}
              />
            )}

            <NoteBanner exercise={ex} entry={entry} />

            <div className="set-table">
              <div className="set-table-head">
                <span>Set</span>
                <span>{exUnit}</span>
                <span>Reps</span>
                <span></span>
              </div>
              {entry.sets.map((set, setIndex) => (
                <div className="set-row-wrap" key={setIndex}>
                  <SwipeRow label="Remove" disabled={set.completed || entry.sets.length < 2} onAction={() => removeSet(entryIndex, setIndex)}>
                  <div className={`set-row ${set.completed ? "set-row-done" : ""}`}>
                    <span className="set-number">{setIndex + 1}</span>
                    <input
                      className={`set-input ${set.pristine && !set.completed ? "set-input-prefilled" : ""} ${set.completed ? "set-input-done" : ""}`}
                      type="number"
                      inputMode="decimal"
                      placeholder="0"
                      value={set.weight}
                      onChange={(e) => updateSet(entryIndex, setIndex, { weight: e.target.value })}
                      disabled={set.completed}
                    />
                    <input
                      className={`set-input ${set.pristine && !set.completed ? "set-input-prefilled" : ""} ${set.completed ? "set-input-done" : ""}`}
                      type="number"
                      inputMode="numeric"
                      placeholder="0"
                      value={set.reps}
                      onChange={(e) => updateSet(entryIndex, setIndex, { reps: e.target.value })}
                      disabled={set.completed}
                    />
                    {set.completed ? (
                      <button className="set-check set-check-done" onClick={() => updateSet(entryIndex, setIndex, { completed: false })}>
                        <Check size={16} />
                      </button>
                    ) : (
                      <button className="set-check" onClick={() => completeSet(entryIndex, setIndex)}>
                        <Check size={16} />
                      </button>
                    )}
                  </div>
                  </SwipeRow>

                  {set.hasDropSet && (
                    <div className={`set-row drop-set-row ${set.completed ? "set-row-done" : ""}`}>
                      <span className="set-number drop-set-label-inline">↓</span>
                      <input
                        className={`set-input ${set.completed ? "set-input-done" : ""}`}
                        type="number"
                        inputMode="decimal"
                        placeholder="0"
                        value={set.dropWeight || ""}
                        onChange={(e) => updateSet(entryIndex, setIndex, { dropWeight: e.target.value })}
                        disabled={set.completed}
                      />
                      <input
                        className={`set-input ${set.completed ? "set-input-done" : ""}`}
                        type="number"
                        inputMode="numeric"
                        placeholder="0"
                        value={set.dropReps || ""}
                        onChange={(e) => updateSet(entryIndex, setIndex, { dropReps: e.target.value })}
                        disabled={set.completed}
                      />
                      {!set.completed && (
                        <button className="icon-btn-ghost" style={{ padding: 4 }} onClick={() => removeDropSet(entryIndex, setIndex)}>
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  )}

                  {!set.completed && (
                    <div className="set-row-actions">
                      {entry.sets.length > 1 && (
                        <button className="remove-set-btn" onClick={() => removeSet(entryIndex, setIndex)}>
                          <X size={12} /> Remove set
                        </button>
                      )}
                      {!set.hasDropSet && (
                        <button className="remove-set-btn" style={{ color: "var(--accent)" }} onClick={() => addDropSet(entryIndex, setIndex)}>
                          <Plus size={12} /> Drop set
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="exercise-block-actions">
              <button className="link-btn" onClick={() => addSet(entryIndex)}>
                <Plus size={14} /> Add set
              </button>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button
                  className="link-btn"
                  style={{ color: noteOf(ex, entry) ? "var(--accent)" : "var(--text-faint)" }}
                  onClick={() => {
                    setEditingNote(editingNote === entryIndex ? null : entryIndex);
                    setNoteText(noteOf(ex, entry));
                    setNoteAlways(!!ex.notePermanent);
                    setEditingRest(null);
                    setEditingRepRange(null);
                  }}
                >
                  {noteOf(ex, entry) ? "Edit note" : "Add note"}
                </button>
                <button
                  className="rest-pill-btn"
                  onClick={() => {
                    setEditingRest(isEditingRest ? null : entryIndex);
                    setEditingRepRange(null);
                    setEditingNote(null);
                  }}
                  title="Tap to change rest time"
                >
                  Rest {`${ex.restSeconds}s`}
                </button>
              </div>
            </div>

            {editingNote === entryIndex && (
              <div className="inline-edit-panel" style={{ marginTop: 8 }}>
                <textarea
                  className="text-input"
                  style={{ minHeight: 60, resize: "none", fontSize: 14 }}
                  placeholder="Note for this exercise…"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  autoFocus
                />
                <div className="note-type-row" style={{ marginTop: 0 }}>
                  <span className="field-label" style={{ marginBottom: 0 }}>Show</span>
                  <div className="segmented" style={{ width: "auto" }}>
                    <button className={!noteAlways ? "segmented-active" : ""} onClick={() => setNoteAlways(false)}>Next time</button>
                    <button className={noteAlways ? "segmented-active" : ""} onClick={() => setNoteAlways(true)}>Always</button>
                  </div>
                </div>
                <div className="inline-edit-actions" style={{ marginTop: 8 }}>
                  <button className="link-btn" onClick={() => setEditingNote(null)}>Cancel</button>
                  <button className="primary-btn inline-edit-save" onClick={() => {
                    updateExercise(ex.id, { note: noteText.trim(), notePermanent: noteAlways, workoutSessionNote: undefined });
                    markNoteWritten(entryIndex);
                    setEditingNote(null);
                  }}>Save</button>
                </div>
              </div>
            )}

            {isEditingRest && (
              <InlineRestEditor
                exercise={ex}
                onUpdate={(patch) => updateExercise(ex.id, patch)}
                onClose={() => setEditingRest(null)}
              />
            )}
          </div>
        );
      })}
      {workout.entries.length === 0 && (
        <div className="empty-state">No exercises yet — tap "Add exercise" below to get started.</div>
      )}
    </div>
  );
}

function InlineRepRangeEditor({ exercise, onUpdate, onClose, globalUnit }) {
  const [low, setLow] = useState(String(exercise.repRangeLow));
  const [high, setHigh] = useState(String(exercise.repRangeHigh));
  const [unit, setUnit] = useState(exercise.unit || globalUnit);

  const commit = () => {
    const patch = {};
    const parsedLow = parseInt(low);
    const parsedHigh = parseInt(high);
    if (!isNaN(parsedLow) && parsedLow > 0) patch.repRangeLow = parsedLow;
    if (!isNaN(parsedHigh) && parsedHigh > 0) patch.repRangeHigh = parsedHigh;
    patch.unit = unit;
    onUpdate(patch);
    onClose();
  };

  return (
    <div className="inline-edit-panel">
      <div className="inline-edit-row">
        <div className="inline-edit-field">
          <label className="field-label">Rep min</label>
          <input
            className="text-input inline-edit-input"
            type="number"
            inputMode="numeric"
            value={low}
            onChange={(e) => setLow(e.target.value)}
            autoFocus
          />
        </div>
        <div className="inline-edit-field">
          <label className="field-label">Rep max</label>
          <input
            className="text-input inline-edit-input"
            type="number"
            inputMode="numeric"
            value={high}
            onChange={(e) => setHigh(e.target.value)}
          />
        </div>
        <div className="inline-edit-field">
          <label className="field-label">Unit</label>
          <div className="segmented" style={{ marginTop: 0 }}>
            <button
              className={unit === "kg" ? "segmented-active" : ""}
              onClick={() => setUnit("kg")}
              type="button"
            >kg</button>
            <button
              className={unit === "lb" ? "segmented-active" : ""}
              onClick={() => setUnit("lb")}
              type="button"
            >lb</button>
          </div>
        </div>
      </div>
      <div className="inline-edit-actions">
        <button className="link-btn" onClick={onClose}>Cancel</button>
        <button className="primary-btn inline-edit-save" onClick={commit}>Save</button>
      </div>
    </div>
  );
}

function InlineRestEditor({ exercise, onUpdate, onClose }) {
  const [restMins, setRestMins] = useState(String(exercise.restSeconds / 60));

  const commit = () => {
    const parsedMins = parseFloat(restMins);
    if (!isNaN(parsedMins) && parsedMins > 0) onUpdate({ restSeconds: Math.round(parsedMins * 60) });
    onClose();
  };

  return (
    <div className="inline-edit-panel inline-edit-panel-rest">
      <div className="inline-edit-row">
        <div className="inline-edit-field">
          <label className="field-label">Rest time (minutes)</label>
          <input
            className="text-input inline-edit-input"
            type="number"
            inputMode="decimal"
            step="0.5"
            placeholder="e.g. 1.5"
            value={restMins}
            onChange={(e) => setRestMins(e.target.value)}
            autoFocus
          />
        </div>
      </div>
      <div className="inline-edit-actions">
        <button className="link-btn" onClick={onClose}>Cancel</button>
        <button className="primary-btn inline-edit-save" onClick={commit}>Save</button>
      </div>
    </div>
  );
}

// ---------- Focus Mode ----------

function FocusModeView({ workout, exercises, unit, completeSet, updateSet, addSet, removeSet, addDropSet, removeDropSet, updateExercise, initialEntryIndex = 0, initialSetIndex = 0 }) {
  const [entryIndex, setEntryIndex] = useState(initialEntryIndex);
  const [setIndex, setSetIndex] = useState(initialSetIndex);
  const [editingRest, setEditingRest] = useState(false);
  const [needsValues, setNeedsValues] = useState(false);

  const entry = workout.entries[entryIndex];
  const ex = entry ? exercises[entry.exerciseId] : null;

  useEffect(() => {
    if (entryIndex >= workout.entries.length) setEntryIndex(Math.max(0, workout.entries.length - 1));
  }, [workout.entries.length, entryIndex]);

  if (!entry || !ex) {
    return <div className="empty-state">Add exercises in list mode first, then switch to focus mode.</div>;
  }

  const set = entry.sets[setIndex] || entry.sets[entry.sets.length - 1];

  const goNextSet = () => {
    if (setIndex < entry.sets.length - 1) {
      setSetIndex(setIndex + 1);
    } else {
      if (entryIndex < workout.entries.length - 1) {
        setEntryIndex(entryIndex + 1);
        setSetIndex(0);
      }
    }
  };

  const handleComplete = () => {
    if (completeSet(entryIndex, setIndex)) {
      setTimeout(goNextSet, 150);
    } else {
      setNeedsValues(true);
      setTimeout(() => setNeedsValues(false), 1500);
    }
  };

  const isLastSetOfExercise = setIndex === entry.sets.length - 1;
  const isLastExercise = entryIndex === workout.entries.length - 1;

  return (
    <div className="focus-mode">
      <div className="focus-progress">
        Exercise {entryIndex + 1} of {workout.entries.length}
      </div>
      <div className="focus-exercise-name">{ex.name}</div>
      <div className="focus-target">Target {ex.repRangeLow}–{ex.repRangeHigh} reps</div>
      <NoteBanner exercise={ex} entry={entry} />

      <div className="focus-set-label">SET {setIndex + 1}{entry.sets.length > 1 ? ` / ${entry.sets.length}` : ""}</div>

      {set.pristine && (
        <div className="focus-last-time">Last time: {fmtNum(set.lastWeight)}{ex.unit || unit} × {set.lastReps}</div>
      )}

      <div className={`focus-input-row ${needsValues ? "shake" : ""}`}>
        <div className="focus-input-group">
          <label>Weight ({ex.unit || unit})</label>
          <input
            className={`focus-input ${set.pristine ? "set-input-prefilled" : ""}`}
            type="number"
            inputMode="decimal"
            placeholder="0"
            value={set.weight}
            onChange={(e) => updateSet(entryIndex, setIndex, { weight: e.target.value })}
          />
        </div>
        <div className="focus-input-group">
          <label>Reps</label>
          <input
            className={`focus-input ${set.pristine ? "set-input-prefilled" : ""}`}
            type="number"
            inputMode="numeric"
            placeholder="0"
            value={set.reps}
            onChange={(e) => updateSet(entryIndex, setIndex, { reps: e.target.value })}
          />
        </div>
      </div>

      {set.hasDropSet && (
        <>
          <div className="focus-drop-label">DROP SET</div>
          <div className="focus-input-row">
            <div className="focus-input-group">
              <label>Weight ({ex.unit || unit})</label>
              <input
                className="focus-input"
                type="number"
                inputMode="decimal"
                placeholder="0"
                value={set.dropWeight || ""}
                onChange={(e) => updateSet(entryIndex, setIndex, { dropWeight: e.target.value })}
              />
            </div>
            <div className="focus-input-group">
              <label>Reps</label>
              <input
                className="focus-input"
                type="number"
                inputMode="numeric"
                placeholder="0"
                value={set.dropReps || ""}
                onChange={(e) => updateSet(entryIndex, setIndex, { dropReps: e.target.value })}
              />
            </div>
          </div>
        </>
      )}

      <button className="focus-complete-btn" onClick={handleComplete}>
        <Check size={24} /> {needsValues ? "Enter weight and reps" : "Complete set"}
      </button>

      <div className="focus-set-controls">
        <button className="link-btn" onClick={() => addSet(entryIndex)}>
          <Plus size={14} /> Add set
        </button>
        {entry.sets.length > 1 && (
          <button className="link-btn focus-remove-set" onClick={() => removeSet(entryIndex, setIndex)}>
            <X size={14} /> Remove set
          </button>
        )}
        {!set.hasDropSet ? (
          <button className="link-btn" onClick={() => addDropSet(entryIndex, setIndex)}>
            <Plus size={14} /> Drop set
          </button>
        ) : (
          <button className="link-btn focus-remove-set" onClick={() => removeDropSet(entryIndex, setIndex)}>
            <X size={14} /> Remove drop
          </button>
        )}
      </div>

      <button
        className="rest-pill-btn"
        style={{ marginBottom: 8 }}
        onClick={() => setEditingRest((v) => !v)}
        title="Tap to change rest time"
      >
        Rest {`${ex.restSeconds}s`}
      </button>

      {editingRest && (
        <InlineRestEditor
          exercise={ex}
          onUpdate={(patch) => updateExercise(ex.id, patch)}
          onClose={() => setEditingRest(false)}
        />
      )}

      <div className="focus-nav">
        <button
          className="focus-nav-btn"
          disabled={entryIndex === 0 && setIndex === 0}
          onClick={() => {
            if (setIndex > 0) setSetIndex(setIndex - 1);
            else if (entryIndex > 0) {
              setEntryIndex(entryIndex - 1);
              setSetIndex(workout.entries[entryIndex - 1].sets.length - 1);
            }
          }}
        >
          <ChevronLeft size={18} /> Back
        </button>
        <button
          className="focus-nav-btn"
          disabled={isLastExercise && isLastSetOfExercise}
          onClick={goNextSet}
        >
          Skip <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}

// ---------- Manual Timer Modal ----------

function RunningTimer({ timer, onAdjust }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((timer.endTime - now) / 1000));
  const button = (delta) => (
    <button
      className="adjust-btn"
      disabled={delta < 0 && left <= -delta}
      aria-label={`${delta > 0 ? "Add" : "Remove"} ${Math.abs(delta)} seconds`}
      onClick={() => { setNow(Date.now()); onAdjust(delta); }}
    >
      {delta > 0 ? "+" : "−"}{Math.abs(delta)}<small>s</small>
    </button>
  );
  return (
    <div className="running-timer">
      <div className="running-label">{timer.label}</div>
      <div className="running-row">
        {button(-30)}{button(-10)}
        <div className="running-time" role="timer">{fmtDuration(left)}</div>
        {button(10)}{button(30)}
      </div>
      <div className="running-track">
        <div className="running-fill" style={{ width: `${Math.min(100, (left / timer.totalSeconds) * 100)}%` }} />
      </div>
    </div>
  );
}

function ManualTimerModal({ timer, onAdjust, onStart, onClose }) {
  const [custom, setCustom] = useState("");
  const presets = [
    { label: "30s", seconds: 30 },
    { label: "1 min", seconds: 60 },
    { label: "1 min 30s", seconds: 90 },
    { label: "2 min", seconds: 120 },
    { label: "2 min 30s", seconds: 150 },
    { label: "3 min", seconds: 180 },
  ];

  return (
    <Modal onClose={onClose} title={timer ? "Rest timer" : "Start Timer"}>
      {timer && (
        <>
          <RunningTimer timer={timer} onAdjust={onAdjust} />
          <div className="new-timer-head">
            <span className="field-label">New timer</span>
            <span className="new-timer-tag"><RotateCcw size={11} /> Replaces current</span>
          </div>
        </>
      )}
      <div className="timer-preset-grid">
        {presets.map((p) => (
          <button key={p.seconds} className="timer-preset-btn" onClick={() => onStart(p.seconds)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="field-group" style={{ marginTop: 16 }}>
        <label className="field-label">Custom (minutes)</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            className="text-input"
            type="number"
            inputMode="decimal"
            step="0.5"
            placeholder="e.g. 4"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button
            className="primary-btn"
            style={{ width: "auto", padding: "0 20px", marginTop: 0 }}
            onClick={() => {
              const secs = Math.round(parseFloat(custom) * 60);
              if (secs > 0) onStart(secs);
            }}
          >Go</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Exercise Quick View Modal ----------

function ExerciseQuickViewModal({ exercise, unit, onClose }) {
  const progressHistory = exercise.history.filter(h => !h.isDeload);
  const chartData = progressHistory.map((h) => ({
    date: fmtDate(h.date),
    oneRm: Math.max(...h.sets.map((s) => epley1RM(s.weight, s.reps))),
  }));
  const recentHistory = [...progressHistory].reverse().slice(0, 5);
  const best1RM = Math.max(0, ...progressHistory.flatMap(h => h.sets.map(s => epley1RM(s.weight, s.reps))));
  const exUnit = exercise.unit || unit;

  return (
    <Modal onClose={onClose} title={exercise.name}>
      <div className="quick-view-stats">
        <div className="quick-view-stat">
          <div className="quick-view-stat-value">{fmtNum(best1RM)}<span className="record-stat-unit">{exUnit}</span></div>
          <div className="record-stat-label">Est. 1RM</div>
        </div>
        <div className="record-stat-divider" />
        <div className="quick-view-stat">
          <div className="quick-view-stat-value">{exercise.repRangeLow}–{exercise.repRangeHigh}</div>
          <div className="record-stat-label">Rep range</div>
        </div>
        <div className="record-stat-divider" />
        <div className="quick-view-stat">
          <div className="quick-view-stat-value">{progressHistory.length}</div>
          <div className="record-stat-label">Sessions</div>
        </div>
      </div>

      {chartData.length > 1 && (
        <div style={{ margin: "16px 0" }}>
          <ResponsiveContainer width="100%" height={80}>
            <LineChart data={chartData}>
              <Line type="monotone" dataKey="oneRm" stroke="var(--accent)" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {recentHistory.length > 0 && (
        <div className="field-group">
          <label className="field-label">Recent sessions</label>
          <div className="mini-history">
            {recentHistory.map((h, i) => (
              <div className="mini-history-row" key={i}>
                <span className="mini-history-date">{fmtDate(h.date)}</span>
                <span className="mini-history-sets">
                  {h.sets.map((s) => `${fmtNum(s.weight)}×${s.reps}`).join(", ")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------- Floating Timer Pill ----------

function FloatingTimerPill({ timer, onCancel }) {
  const [remaining, setRemaining] = useState(Math.ceil((timer.endTime - Date.now()) / 1000));
  const [expanded, setExpanded] = useState(!timer.startMini);

  useEffect(() => {
    const id = setInterval(() => {
      setRemaining(Math.max(0, Math.ceil((timer.endTime - Date.now()) / 1000)));
    }, 250);
    return () => clearInterval(id);
  }, [timer.endTime]);

  const pct = Math.max(0, Math.min(1, remaining / timer.totalSeconds));

  if (remaining <= 0) return null;

  if (!expanded) {
    return (
      <button className="timer-pill-mini" onClick={() => setExpanded(true)}>
        <span className="timer-pill-mini-ring" style={{ "--pct": pct }} />
        {fmtDuration(remaining)}
      </button>
    );
  }

  return (
    <div className="timer-overlay">
      <div className="timer-overlay-label">RESTING · {timer.label}</div>
      <div className="timer-overlay-ring">
        <svg viewBox="0 0 200 200" className="timer-svg">
          <circle cx="100" cy="100" r="90" className="timer-track" />
          <circle
            cx="100"
            cy="100"
            r="90"
            className="timer-progress"
            style={{ strokeDashoffset: 2 * Math.PI * 90 * (1 - pct) }}
          />
        </svg>
        <div className="timer-overlay-number">{fmtDuration(remaining)}</div>
      </div>
      <div className="timer-overlay-actions">
        <button className="timer-action-btn" onClick={() => setExpanded(false)}>
          <Minimize2 size={16} /> Minimize
        </button>
        <button className="timer-action-btn timer-action-skip" onClick={onCancel}>
          Skip rest
        </button>
      </div>
    </div>
  );
}

// ---------- Finish Summary Modal ----------

function FinishSummaryModal({ summary, exercises, unit, theme, onClose, onSaveAsTemplate, onUpdateTemplate }) {
  const [workoutName, setWorkoutName] = useState(
    summary.workout.name === "Empty Workout" ? "" : summary.workout.name
  );
  const [templateName, setTemplateName] = useState(
    summary.workout.name === "Empty Workout" ? "" : summary.workout.name
  );
  const [step, setStep] = useState("main");

  const totalSets = summary.workout.entries.reduce((sum, e) => sum + e.sets.length, 0);

  const handleDone = () => {
    if (summary.isNewWorkout) {
      setStep("name-workout");
    } else if (summary.templateWasModified) {
      setStep("update-template");
    } else {
      onClose();
    }
  };

  if (step === "name-workout") {
    return (
      <Modal onClose={onClose} title="Name this workout">
        <div className="field-group">
          <label className="field-label">Workout name</label>
          <input
            className="text-input"
            placeholder="e.g. Push Day"
            value={workoutName}
            onChange={(e) => setWorkoutName(e.target.value)}
            autoFocus
          />
        </div>
        <button className="primary-btn" onClick={() => setStep("save-template")}>
          Next
        </button>
        <button className="link-btn" style={{ display: "block", margin: "8px auto" }} onClick={onClose}>
          Skip
        </button>
      </Modal>
    );
  }

  if (step === "save-template") {
    return (
      <Modal onClose={onClose} title="Save as template?">
        <p style={{ color: "var(--text-dim)", fontSize: 14, marginBottom: 16 }}>
          Would you like to save this workout as a reusable template?
        </p>
        <div className="field-group">
          <label className="field-label">Template name</label>
          <input
            className="text-input"
            placeholder="e.g. Push Day"
            value={templateName || workoutName}
            onChange={(e) => setTemplateName(e.target.value)}
            autoFocus
          />
        </div>
        <button
          className="primary-btn"
          onClick={() => {
            const name = (templateName || workoutName).trim();
            if (name) onSaveAsTemplate(name);
            else onClose();
          }}
        >
          Save template
        </button>
        <button className="secondary-btn" style={{ marginTop: 8 }} onClick={onClose}>
          No thanks
        </button>
      </Modal>
    );
  }

  if (step === "update-template") {
    return (
      <Modal onClose={onClose} title="Update template?">
        <p style={{ color: "var(--text-dim)", fontSize: 14, marginBottom: 16 }}>
          You changed the exercises in this workout. Would you like to update the template to match?
        </p>
        <button className="primary-btn" onClick={onUpdateTemplate}>
          Update template
        </button>
        <button className="secondary-btn" style={{ marginTop: 8 }} onClick={onClose}>
          Keep original
        </button>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} title="Workout saved">
      <div className="finish-hero">
        <Check size={32} strokeWidth={2.5} />
        <div className="finish-hero-stats">
          <CountUp value={totalSets} /> sets · {fmtDuration(summary.durationSec)}
        </div>
      </div>

      {summary.prResults.length > 0 && (
        <div className="pr-banner">
          <Flame size={16} />
          <div>
            {summary.prResults.length} new PR{summary.prResults.length > 1 ? "s" : ""} today
          </div>
        </div>
      )}

      <div className="finish-recap">
        {summary.workout.entries.map((entry, i) => {
          const ex = exercises[entry.exerciseId];
          const prsHere = summary.prResults.filter((p) => p.exerciseId === entry.exerciseId);
          return (
            <div className="finish-recap-row" key={i}>
              <div className="finish-recap-name">{ex?.name}</div>
              <div className="finish-recap-sets">
                {entry.sets.map((s, j) => {
                  const matches = (set) => prsHere.some((p) => p.weight === Number(set.weight) && p.reps === Number(set.reps));
                  const isPr = matches(s) && entry.sets.findIndex(matches) === j;
                  return (
                    <span className={`finish-set-chip ${isPr ? "finish-set-chip-pr" : ""}`} key={j}>
                      {fmtNum(s.weight)}×{s.reps}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <button className="primary-btn" onClick={handleDone}>Done</button>
    </Modal>
  );
}

// ---------- Global CSS ----------

const GLOBAL_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap');

* { box-sizing: border-box; }

.app-shell {
  --bg: #121212;
  --bg-elevated: #1B1B1B;
  --bg-card: #1F1F1F;
  --border: #2D2D2D;
  --text: #F2F0EB;
  --text-dim: #9A968D;
  --text-faint: #6B675F;
  --accent: #FF6B35;
  --accent-dim: #4D2A18;
  --accent-text: #1A0E06;
  --steel: #5B7C99;
  font-family: 'Inter', -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
  height: 100vh;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.display-font { font-family: 'Barlow Condensed', sans-serif; }

.app-content {
  flex: 1;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: calc(20px + env(safe-area-inset-top)) 16px 100px;
}

.workout-content { padding-top: 8px; }

.screen { max-width: 560px; margin: 0 auto; }

.screen-header { margin-bottom: 20px; }
.eyebrow {
  font-family: 'Barlow Condensed', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  margin-bottom: 2px;
}
.screen-header h1 {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 34px;
  font-weight: 700;
  margin: 0;
  letter-spacing: -0.01em;
}

.tab-bar {
  display: flex;
  border-top: 1px solid var(--border);
  background: var(--bg-elevated);
  padding: 8px 8px calc(8px + env(safe-area-inset-bottom));
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
}
.tab-btn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: none;
  border: none;
  color: var(--text-faint);
  font-family: 'Inter', sans-serif;
  font-size: 11px;
  font-weight: 500;
  padding: 6px 0;
  cursor: pointer;
}
.tab-btn-active { color: var(--accent); }

.empty-start-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--accent);
  color: var(--accent-text);
  border: none;
  border-radius: 14px;
  padding: 16px 18px;
  margin-bottom: 28px;
  cursor: pointer;
  text-align: left;
}
.empty-start-title { font-weight: 700; font-size: 15px; }
.empty-start-sub { font-size: 12.5px; opacity: 0.75; margin-top: 1px; }

.section-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.section-row h2 {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 20px;
  font-weight: 600;
  margin: 0;
  color: var(--text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.link-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: none;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 4px 0;
}

.empty-state {
  color: var(--text-faint);
  font-size: 14px;
  padding: 24px 4px;
  line-height: 1.5;
}
.empty-state-small {
  color: var(--text-faint);
  font-size: 13px;
  padding: 8px 0;
}

.template-list { display: flex; flex-direction: column; gap: 10px; }
.template-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
}
.template-card-top { display: flex; align-items: center; }
.template-card-main { flex: 1; min-width: 0; cursor: pointer; }
.template-details { padding-top: 10px; display: flex; flex-direction: column; gap: 4px; }
.template-details .mini-history-row { gap: 12px; }
.template-details .mini-history-sets { text-align: right; }
.chevron { transition: rotate 0.3s; }
.chevron-open { rotate: 180deg; }
.template-card-title { font-weight: 600; font-size: 15px; margin-bottom: 2px; }
.template-card-sub { font-size: 12.5px; color: var(--text-dim); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.icon-btn-ghost {
  background: none;
  border: none;
  color: var(--text-dim);
  padding: 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.search-row { display: flex; gap: 8px; margin-bottom: 18px; }
.text-input {
  width: 100%;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 15px;
  font-family: 'Inter', sans-serif;
}
.text-input:focus { outline: none; border-color: var(--accent); }
.add-inline-btn {
  background: var(--accent);
  border: none;
  color: var(--accent-text);
  border-radius: 10px;
  width: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.exercise-list { display: flex; flex-direction: column; gap: 1px; }
.exercise-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--bg-card);
  padding: 14px 16px;
  cursor: pointer;
  border-bottom: 1px solid var(--border);
}
.exercise-row:first-child { border-radius: 12px 12px 0 0; }
.exercise-row:last-child { border-radius: 0 0 12px 12px; border-bottom: none; }
.exercise-row-name { font-weight: 600; font-size: 14.5px; }
.exercise-row-meta { font-size: 12px; color: var(--text-faint); margin-top: 2px; }
.exercise-row-last {
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 600;
  font-size: 14px;
  color: var(--steel);
}

.field-group { margin-bottom: 16px; }
.field-row { display: flex; gap: 12px; }
.field-row .field-group { flex: 1; }
.field-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-faint);
  margin-bottom: 6px;
}

.mini-history { display: flex; flex-direction: column; gap: 6px; }
.mini-history-row { display: flex; justify-content: space-between; font-size: 13px; padding: 6px 0; border-bottom: 1px solid var(--border); }
.mini-history-date { color: var(--text-faint); }
.mini-history-sets { color: var(--text-dim); }

.primary-btn {
  width: 100%;
  background: var(--accent);
  color: var(--accent-text);
  border: none;
  border-radius: 12px;
  padding: 15px;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  margin-top: 4px;
}
.secondary-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 12px;
  padding: 13px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  margin-bottom: 10px;
}
.danger-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: none;
  border: 1px solid #4A2A2A;
  color: #E08585;
  border-radius: 12px;
  padding: 13px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  margin-top: 16px;
}

.template-exercise-list { display: flex; flex-direction: column; gap: 8px; }
.template-exercise-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
}
.reorder-col { display: flex; flex-direction: column; gap: 0; }
.reorder-btn { background: none; border: none; color: var(--text-faint); font-size: 10px; cursor: pointer; padding: 1px 4px; }
.reorder-btn:disabled { opacity: 0.2; }
.template-exercise-name { flex: 1; font-size: 14px; font-weight: 500; }

.picker-list { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; max-height: 200px; overflow-y: auto; }
.picker-list-tall { max-height: 50vh; }
.picker-item {
  text-align: left;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text);
  padding: 12px 14px;
  border-radius: 8px;
  font-size: 14px;
  cursor: pointer;
}
.picker-item-new { color: var(--accent); display: flex; align-items: center; gap: 6px; font-weight: 600; }

.settings-section { margin-bottom: 28px; }
.settings-label {
  font-family: 'Barlow Condensed', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-dim);
  margin-bottom: 10px;
}
.settings-stat { font-size: 13px; color: var(--text-faint); margin-bottom: 12px; }
.segmented {
  display: flex;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}
.segmented button {
  flex: 1;
  background: none;
  border: none;
  color: var(--text-dim);
  padding: 11px;
  font-weight: 600;
  font-size: 14px;
  cursor: pointer;
}
.segmented-active { background: var(--accent) !important; color: var(--accent-text) !important; }

.theme-btn-swatch {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  flex-shrink: 0;
}

.theme-picker-desc {
  color: var(--text-dim);
  font-size: 14px;
  margin-bottom: 20px;
  line-height: 1.5;
}

.theme-swatch-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
}

.theme-swatch-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px 0;
}

.theme-swatch-circle {
  width: 52px;
  height: 52px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.theme-swatch-active .theme-swatch-circle {
  transform: scale(1.12);
  box-shadow: 0 0 0 3px var(--bg-elevated), 0 0 0 5px var(--swatch);
}

.theme-swatch-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-dim);
  text-align: center;
}

.theme-swatch-active .theme-swatch-name {
  color: var(--text);
}

.graph-card-list { display: flex; flex-direction: column; gap: 12px; }
.graph-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px;
  cursor: pointer;
}
.graph-card-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px; }
.graph-card-title { font-weight: 600; font-size: 15px; }
.graph-card-sub { font-size: 12px; color: var(--text-faint); margin-top: 2px; }
.plateau-badge {
  background: var(--accent-dim);
  color: var(--accent);
  border-radius: 6px;
  padding: 4px 6px;
  display: flex;
  align-items: center;
}

.workout-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(14px + env(safe-area-inset-top)) 12px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
}
.workout-topbar-center { text-align: center; }
.workout-topbar-title { font-weight: 600; font-size: 14px; }
.workout-topbar-timer {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 13px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

.list-mode { display: flex; flex-direction: column; gap: 16px; max-width: 560px; margin: 0 auto 16px; }
.exercise-block {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px;
}
.exercise-block-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
.exercise-block-title-group { flex: 1; }
.exercise-block-title { font-weight: 700; font-size: 16px; }
.exercise-block-sub { font-size: 12px; color: var(--text-faint); margin-top: 2px; }

.inline-edit-panel {
  background: var(--bg-elevated);
  border: 1px solid var(--accent-dim);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 12px;
}
.inline-edit-panel-rest { margin-top: 12px; margin-bottom: 0; }
.inline-edit-row {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.inline-edit-field { flex: 1; }
.inline-edit-input {
  padding: 9px 8px !important;
  font-size: 14px !important;
  text-align: center;
}
.inline-edit-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
}
.inline-edit-save {
  width: auto !important;
  padding: 9px 20px !important;
  font-size: 13px !important;
  margin-top: 0 !important;
}

.set-table { display: flex; flex-direction: column; }
.set-table-head {
  display: grid;
  grid-template-columns: 32px 1fr 1fr 40px;
  gap: 8px;
  font-size: 11px;
  color: var(--text-faint);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0 2px 6px;
}
.set-row {
  display: grid;
  grid-template-columns: 32px 1fr 1fr 40px;
  gap: 8px;
  align-items: center;
  padding: 4px 2px;
}
.set-number {
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 600;
  color: var(--text-dim);
  text-align: center;
}
.set-input {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 8px;
  padding: 9px 8px;
  font-size: 15px;
  text-align: center;
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 600;
  width: 100%;
}
.set-input-prefilled {
  color: var(--text-dim);
  border-color: var(--accent-dim);
}
.set-input:disabled { opacity: 0.6; }
.set-input:focus { outline: none; border-color: var(--accent); }
.set-check {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  color: var(--text-faint);
  border-radius: 8px;
  width: 40px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.set-check-done { background: var(--success); border-color: var(--success); color: #0E2A1B; }
.set-row-done { opacity: 0.85; }

.exercise-block-actions { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; }

.rest-pill-btn {
  background: var(--accent-dim);
  border: 1px solid var(--accent-dim);
  color: var(--accent);
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.02em;
  border-radius: 20px;
  padding: 7px 14px;
  cursor: pointer;
}

.add-exercise-btn {
  width: 100%;
  max-width: 560px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: none;
  border: 1.5px dashed var(--border);
  color: var(--text-dim);
  border-radius: 12px;
  padding: 14px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.finish-btn { max-width: 560px; margin: 8px auto 0; display: block; }

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.6);
  display: flex;
  align-items: flex-end;
  z-index: 100;
}
.modal-sheet {
  background: var(--bg-elevated);
  width: 100%;
  min-height: 75vh;
  max-height: 94vh;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  border-radius: 20px 20px 0 0;
  padding: 8px 18px calc(32px + env(safe-area-inset-bottom));
}
.modal-drag-handle-wrap {
  display: flex;
  justify-content: center;
  padding: 10px 0 4px;
  cursor: grab;
}
.modal-drag-handle {
  width: 36px;
  height: 4px;
  background: var(--border);
  border-radius: 2px;
}
.modal-header { display: flex; justify-content: space-between; align-items: center; padding: 4px 0 16px; }
.modal-title { font-family: 'Barlow Condensed', sans-serif; font-size: 20px; font-weight: 700; }
.modal-body { padding-bottom: 8px; }

.set-row-wrap { display: flex; flex-direction: column; margin-bottom: 2px; }
.set-row-actions {
  display: flex;
  gap: 12px;
  padding: 2px 2px 6px;
  justify-content: flex-end;
}
.remove-set-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: none;
  color: var(--text-faint);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 0;
}

/* Completed set - brighter green, green borders */
.set-check-done { background: #2ECC71; border-color: #2ECC71; color: #061A0F; }
.set-input-done {
  border-color: #2ECC71 !important;
  background: #0D2A1A !important;
  color: #2ECC71 !important;
  opacity: 1 !important;
}
.set-row-done { background: #0A1F14; border-radius: 8px; }

/* Drop set row */
.drop-set-row {
  margin-top: 2px;
  background: var(--bg);
  border-radius: 6px;
  padding: 2px;
}
.drop-set-label-inline {
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 700;
  color: var(--accent);
  text-align: center;
  font-size: 16px;
}

/* Deload bar */
.deload-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}
.deload-bar-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-dim);
}
.deload-toggle {
  width: 44px;
  height: 26px;
  border-radius: 13px;
  background: var(--border);
  border: none;
  cursor: pointer;
  position: relative;
  transition: background 0.2s;
}
.deload-toggle-on { background: var(--accent); }
.deload-toggle-knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: white;
  transition: transform 0.2s;
}
.deload-toggle-on .deload-toggle-knob { transform: translateX(18px); }

/* Deload history */
.deload-history-list { display: flex; flex-direction: column; gap: 10px; }
.deload-history-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
}
.deload-history-name { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
.deload-history-date { font-size: 12px; color: var(--text-faint); }
.deload-history-gap { font-size: 12px; color: var(--accent); margin-top: 4px; }

/* Focus mode drop set */
.focus-drop-label {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--accent);
  margin: 8px 0 4px;
}

.finish-hero { display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--success); padding: 12px 0 4px; }
.finish-hero-stats { font-size: 14px; color: var(--text-dim); font-weight: 500; }
.pr-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--accent-dim);
  color: var(--accent);
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 13.5px;
  font-weight: 600;
  margin: 12px 0;
}
.finish-recap { display: flex; flex-direction: column; gap: 10px; margin: 16px 0; }
.finish-recap-row { padding-bottom: 10px; border-bottom: 1px solid var(--border); }
.finish-recap-name { font-weight: 600; font-size: 14px; margin-bottom: 6px; }
.finish-recap-sets { display: flex; flex-wrap: wrap; gap: 6px; }
.finish-set-chip {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12.5px;
  font-family: 'Barlow Condensed', sans-serif;
  font-weight: 600;
  color: var(--text-dim);
}
.finish-set-chip-pr { background: var(--accent-dim); border-color: var(--accent); color: var(--accent); }

.focus-mode {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 24px 8px;
  max-width: 420px;
  margin: 0 auto;
}
.focus-progress { font-size: 12px; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 8px; }
.focus-exercise-name {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 32px;
  font-weight: 700;
  margin-bottom: 4px;
}
.focus-target { font-size: 13px; color: var(--text-dim); margin-bottom: 24px; }
.focus-set-label {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--accent);
  margin-bottom: 6px;
}
.focus-last-time { font-size: 13px; color: var(--text-faint); margin-bottom: 20px; }
.focus-input-row { display: flex; gap: 16px; margin-bottom: 28px; width: 100%; justify-content: center; }
.focus-input-group { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.focus-input-group label { font-size: 11px; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.05em; }
.focus-input {
  background: var(--bg-card);
  border: 2px solid var(--border);
  color: var(--text);
  border-radius: 16px;
  width: 110px;
  height: 84px;
  text-align: center;
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 36px;
  font-weight: 700;
}
.focus-input:focus { outline: none; border-color: var(--accent); }
.focus-complete-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  background: var(--accent);
  color: var(--accent-text);
  border: none;
  border-radius: 50px;
  padding: 18px 36px;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
  margin-bottom: 14px;
}
.focus-set-controls {
  display: flex;
  gap: 20px;
  align-items: center;
  margin-bottom: 10px;
}
.focus-remove-set { color: var(--text-faint); }
.focus-nav { display: flex; gap: 16px; margin-top: 18px; width: 100%; justify-content: center; }
.focus-nav-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  background: none;
  border: none;
  color: var(--text-faint);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  padding: 8px;
}
.focus-nav-btn:disabled { opacity: 0.25; }

.timer-pill-mini {
  align-self: center;
  flex-shrink: 0;
  margin: 8px 0 4px;
  background: var(--accent);
  color: var(--accent-text);
  border: none;
  border-radius: 30px;
  padding: 10px 16px;
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 18px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0,0,0,0.4);
}
.timer-pill-mini-ring { width: 10px; height: 10px; border-radius: 50%; background: rgba(0,0,0,0.3); }

.timer-overlay {
  position: fixed;
  inset: 0;
  background: var(--bg);
  z-index: 95;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
}
.timer-overlay-label {
  font-size: 13px;
  letter-spacing: 0.1em;
  color: var(--text-dim);
  text-transform: uppercase;
  font-weight: 600;
}
.timer-overlay-ring { position: relative; width: 240px; height: 240px; }
.timer-svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.timer-track { fill: none; stroke: var(--border); stroke-width: 10; }
.timer-progress {
  fill: none;
  stroke: var(--accent);
  stroke-width: 10;
  stroke-linecap: round;
  stroke-dasharray: 565.5;
  transition: stroke-dashoffset 0.25s linear;
}
.timer-overlay-number {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 56px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.timer-overlay-actions { display: flex; gap: 14px; margin-top: 8px; }
.timer-action-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 30px;
  padding: 11px 20px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}
.timer-action-skip { color: var(--accent); border-color: var(--accent-dim); }

/* Reinstall modal */
.reinstall-body {
  font-size: 14px;
  color: var(--text-dim);
  line-height: 1.6;
  max-width: 320px;
}
.reinstall-body strong { color: var(--text); }
.reinstall-link {
  font-size: 13px;
  color: var(--accent);
  word-break: break-all;
  text-decoration: none;
  background: var(--accent-dim);
  padding: 10px 16px;
  border-radius: 10px;
  width: 100%;
  display: block;
}

/* Streak badge */
.streak-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: var(--accent-dim);
  color: var(--accent);
  border-radius: 20px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 700;
  margin-top: 8px;
}

/* Template duration */
.template-card-duration {
  font-size: 11px;
  color: var(--accent);
  font-weight: 600;
  margin-top: 4px;
}

/* Records screen */
.records-list { display: flex; flex-direction: column; gap: 10px; }
.record-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 16px;
  cursor: pointer;
}
.record-name { font-weight: 700; font-size: 15px; margin-bottom: 12px; }
.record-stats {
  display: flex;
  align-items: center;
  gap: 0;
}
.record-stat { flex: 1; text-align: center; }
.record-stat-value {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 22px;
  font-weight: 700;
  color: var(--text);
}
.record-stat-unit {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-faint);
  margin-left: 2px;
}
.record-stat-label {
  font-size: 11px;
  color: var(--text-faint);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-top: 2px;
}
.record-stat-divider {
  width: 1px;
  height: 36px;
  background: var(--border);
  flex-shrink: 0;
}

/* Return to workout banner */
.return-to-workout-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  background: var(--accent-dim);
  border: 1px solid var(--accent);
  color: var(--accent);
  border-radius: 12px;
  padding: 12px 16px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  margin-bottom: 16px;
  text-align: left;
}
.return-to-workout-banner span { flex: 1; }

/* Running timer inside the timer menu */
.running-timer { background: var(--bg-card); border: 1px solid var(--accent-dim); border-radius: 18px; padding: 12px 10px 14px; margin-bottom: 20px; }
.running-label { text-align: center; font-size: 11px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-dim); margin-bottom: 8px; }
.running-row { display: grid; grid-template-columns: 1fr 1fr 1.7fr 1fr 1fr; gap: 6px; align-items: center; }
.running-time { text-align: center; font-family: 'Barlow Condensed', sans-serif; font-size: 40px; font-weight: 700; font-variant-numeric: tabular-nums; }
.adjust-btn { height: 46px; border: 1px solid var(--border); border-radius: 14px; background: var(--bg-elevated); color: var(--text); font-family: 'Barlow Condensed', sans-serif; font-size: 18px; font-weight: 700; cursor: pointer; }
.adjust-btn small { font-size: 12px; color: var(--text-dim); margin-left: 1px; }
.adjust-btn:disabled { opacity: 0.3; }
.running-track { height: 4px; border-radius: 2px; background: var(--border); margin-top: 12px; overflow: hidden; }
.running-fill { height: 100%; background: var(--accent); transition: width 0.25s linear; }
.new-timer-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.new-timer-head .field-label { margin: 0; }
.new-timer-tag { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600; color: var(--accent); background: var(--accent-dim); border-radius: 20px; padding: 4px 10px; }

/* Manual timer presets */
.timer-preset-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.timer-preset-btn {
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text);
  border-radius: 10px;
  padding: 14px 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
}
.timer-preset-btn:active { background: var(--accent-dim); color: var(--accent); }

/* Exercise note banner */
.exercise-note-banner {
  background: var(--accent-dim);
  color: var(--accent);
  border-radius: 8px;
  padding: 8px 12px;
  font-size: 13px;
  line-height: 1.4;
  margin-bottom: 10px;
}

.note-hint { font-size: 11px; opacity: 0.7; margin-top: 2px; }

/* Note type row */
.note-type-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  gap: 12px;
}

/* Exercise title button */
.exercise-block-title-btn {
  background: none;
  border: none;
  color: var(--text);
  font-weight: 700;
  font-size: 16px;
  padding: 0;
  cursor: pointer;
  text-align: left;
  text-decoration: underline;
  text-decoration-color: var(--border);
  text-underline-offset: 3px;
}

/* Graph groups */
.graph-group { margin-bottom: 8px; }
.graph-group-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  background: none;
  border: none;
  padding: 10px 4px;
  cursor: pointer;
  color: var(--text-dim);
}
.graph-group-title {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 16px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.graph-group-chevron { font-size: 11px; color: var(--text-faint); }

/* Quick view modal stats */
.quick-view-stats {
  display: flex;
  align-items: center;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  margin-bottom: 8px;
}
.quick-view-stat { flex: 1; text-align: center; }
.quick-view-stat-value {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 24px;
  font-weight: 700;
}

@media (prefers-reduced-motion: reduce) {
  .timer-progress { transition: none; }
  .theme-swatch-circle { transition: none; }
}
`;
