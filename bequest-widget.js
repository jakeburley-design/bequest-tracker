// BeQuest production widget for Scriptable (scriptable.app)
//
// Shows the BeQuest episodes still in production, read live from the tracker
// sheet, and a 🎉 for an episode released in the last 48 hours. It only reads the sheet and never changes it. Tap the widget to open
// the full tracker.
//
// Sizes: small, medium and large on the Home Screen; rectangular, inline and
// circular on the Lock Screen.
// Setup steps: https://jakeburley-design.github.io/bequest-tracker/widget.html

// ---- Settings ---------------------------------------------------------------
// The sheet's own CSV link (gid=0 is the Episodes tab). It works while the
// sheet is shared as "Anyone with the link: Viewer".
const SHEET_CSV_URL =
  "https://docs.google.com/spreadsheets/d/1_s1-M3i85VSIbM8orCcGO_fRYvukVhbsgags8PAWxt4/export?format=csv&gid=0";
// What tapping the widget opens.
const TRACKER_URL = "https://jakeburley-design.github.io/bequest-tracker/";
// "Behind" and "Due today" compare against today's date in this time zone.
const TIME_ZONE = "America/New_York";

// ---- Reading the sheet: the same rules as the tracker page -------------------
const STAGES = ["Recorded", "Pre-Edit", "Content edit", "Team review",
  "Production pass", "Release candidate", "Scheduled", "Released"];
const VIGNETTE = ["Vignette: drafted", "Vignette: recorded", "Vignette: edited and produced"];

const norm = s => String(s == null ? "" : s).trim().replace(/\s+/g, " ").toLowerCase();
// A cell is "done", "in progress", or anything else = not started.
const state = v => {
  const s = norm(v);
  return s === "done" ? "done" : s === "in progress" ? "progress" : "todo";
};

// Dates are plain calendar days, so no time zone can shift them.
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function makeDay(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (!y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { y, m, d, key: y * 10000 + m * 100 + d, dow: t.getUTCDay() };
}
function parseDay(s) {
  s = String(s || "").trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return makeDay(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return makeDay(+m[3], +m[1], +m[2]);
  return null;
}
const longDay = d => `${DOW[d.dow]} ${MON[d.m - 1]} ${d.d}`;
const shortDay = d => `${MON[d.m - 1]} ${d.d}`;
function todayIn(tz) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, year: "numeric", month: "numeric", day: "numeric",
    }).formatToParts(new Date());
    const n = type => Number(parts.find(p => p.type === type).value);
    return makeDay(n("year"), n("month"), n("day"));
  } catch (err) {
    const t = new Date();
    return makeDay(t.getFullYear(), t.getMonth() + 1, t.getDate());
  }
}

// CSV: quoted fields may hold commas, quotes and line breaks.
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Columns are found by header name; case and spacing don't matter.
function readEpisodes(text) {
  const rows = parseCSV(text);
  const at = new Map();
  (rows[0] || []).map(norm).forEach((h, i) => { if (h && !at.has(h)) at.set(h, i); });
  if (!at.has("episode")) {
    throw new Error('The sheet has no "Episode" column. Check that the link points at the Episodes tab.');
  }
  return rows.slice(1).map(row => {
    const get = col => {
      const i = at.get(norm(col));
      return i === undefined || row[i] == null ? "" : String(row[i]).trim();
    };
    const num = get("Episode"), title = get("Title");
    if (!num && !title) return null;
    const stages = STAGES.map(name => ({ name, st: state(get(name)) }));
    const isDone = name => stages.find(s => s.name === name).st === "done";
    return {
      num, title, n: parseFloat(num),
      name: num ? "Ep " + num : "Episode",
      rel: parseDay(get("Release date")),
      due: parseDay(get("Due date")),
      who: get("Who has it"),
      named: norm(get("In progress")),
      stages,
      vig: VIGNETTE.map(name => ({ name, st: state(get(name)) })),
      scheduled: isDone("Scheduled"),
      released: isDone("Released"),
    };
  }).filter(Boolean);
}

// Soonest release first, then by episode number.
const bySoonest = (a, b) =>
  ((a.rel ? a.rel.key : Infinity) - (b.rel ? b.rel.key : Infinity)) ||
  ((isNaN(a.n) ? Infinity : a.n) - (isNaN(b.n) ? Infinity : b.n));

// The stage an episode is at: the one in progress (if several are, the one the
// sheet's "In progress" column names), or else the next one not started.
function whereAt(e) {
  const s = e.stages;
  const busy = s.map((x, i) => (x.st === "progress" ? i : -1)).filter(i => i >= 0);
  if (busy.length) {
    const named = busy.find(i => e.named && norm(s[i].name) === e.named);
    const at = named === undefined ? busy[0] : named;
    return { at, kind: "progress", stage: s[at].name, label: s[at].name + (e.who ? " · " + e.who : "") };
  }
  const at = s.findIndex(x => x.st === "todo");
  if (at < 0) return { at, kind: "", stage: "", label: "" };
  return { at, kind: "next", stage: s[at].name, label: "Up next: " + s[at].name };
}

// Until an episode is scheduled: "behind" once its due date has passed,
// "today" on the day, and "soon" when it's due in the next 6 days.
const daysFrom = (a, b) => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 864e5);
function alertOf(e, today) {
  if (!e.due || e.scheduled || e.released) return "";
  const n = daysFrom(today, e.due);
  return n < 0 ? "behind" : n === 0 ? "today" : n <= 6 ? "soon" : "";
}

// Out once the Released box is done, or once it's Scheduled and its release
// date has come. Celebrated for 48 hours from the start of the release day
// (Eastern time): the release day and the day after.
function dayAfter(d) {
  const t = new Date(Date.UTC(d.y, d.m - 1, d.d + 1));
  return makeDay(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
const isOut = (e, today) => e.released || (e.scheduled && !!e.rel && today.key >= e.rel.key);
const justOut = (e, today) => isOut(e, today) && !!e.rel && today.key <= dayAfter(e.rel).key;
const partyLine = e => "🎉 " + e.name + " is out!";

// Read the sheet. If it can't be reached, use the last copy this widget read.
async function loadSheet() {
  const fm = FileManager.local();
  const saved = fm.joinPath(fm.cacheDirectory(), "bequest-tracker.csv");
  try {
    const req = new Request(SHEET_CSV_URL + "&_=" + Date.now());
    req.timeoutInterval = 20;
    const text = await req.loadString();
    const code = req.response && req.response.statusCode;
    if (code >= 400) throw new Error(`The sheet answered with an error (HTTP ${code}).`);
    if (/^\s*</.test(text)) {
      throw new Error("The sheet sent back a web page instead of data. It may no longer be shared for viewing.");
    }
    const episodes = readEpisodes(text);
    fm.writeString(saved, text);
    return { episodes, at: new Date(), fresh: true };
  } catch (err) {
    if (!fm.fileExists(saved)) throw err;
    return { episodes: readEpisodes(fm.readString(saved)), at: fm.modificationDate(saved), fresh: false };
  }
}

// ---- Look -------------------------------------------------------------------
const family = config.widgetFamily || "medium"; // run in the app itself, it previews the medium size
const lock = family.startsWith("accessory");     // Lock Screen widgets use the system's own colors

const dyn = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const C = {
  bg: dyn("#ffffff", "#1b1f24"),
  ink: dyn("#1c2026", "#e8e6e2"),
  muted: dyn("#5b636d", "#9ba4ae"),
  accent: dyn("#0b6e5f", "#66d8c1"),
  warn: dyn("#bf3626", "#ff7b6b"),
  amber: dyn("#9e5c00", "#f1a944"),
  soon: dyn("#2f5f8f", "#9cc3ea"),
};
// The stage bar is a drawn picture, which can't switch between light and dark
// mode, so it uses middle tones that read on both.
const BAR = {
  done: new Color("#6d8db0"),
  progress: new Color("#1d9f87"),
  todo: new Color("#808891", 0.28),
  next: new Color("#808891", 0.9),
};

function addText(stack, str, opts = {}) {
  const { size = 13, weight = "regular", color = C.ink, lines = 1, shrink = 0.8 } = opts;
  const t = stack.addText(str);
  t.font = weight === "bold" ? Font.boldSystemFont(size)
    : weight === "semibold" ? Font.semiboldSystemFont(size)
    : weight === "medium" ? Font.mediumSystemFont(size)
    : Font.systemFont(size);
  if (!lock) t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = shrink;
  return t;
}

// A line of text with room after it, so it starts at the left edge whatever
// the stack's own alignment.
function addLine(stack, str, opts) {
  const row = stack.addStack();
  const t = addText(row, str, opts);
  row.addSpacer();
  return t;
}

// A row of text centered across its stack.
function addCentered(stack, str, opts) {
  const row = stack.addStack();
  row.addSpacer();
  addText(row, str, opts);
  row.addSpacer();
}

// One picture: the eight stages as full-height segments (done, in progress,
// the one up next outlined, not started), then, after a gap, the three
// vignette steps as shorter segments drawn the same way.
function segmentsAt(list) {
  const busy = list.findIndex(x => x.st === "progress");
  return busy >= 0 ? { kind: "progress", at: busy } : { kind: "next", at: list.findIndex(x => x.st === "todo") };
}
function addBar(stack, e, where, width, height) {
  const gap = 2, groupGap = Math.max(6, Math.round(width * 0.035));
  const vigW = Math.round(width * 0.2), mainW = width - vigW - groupGap;
  const vigH = Math.max(2, Math.round(height * 0.6));
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const draw = (list, mark, x0, w0, y, h) => {
    const n = list.length, w = (w0 - gap * (n - 1)) / n, r = Math.min(2, h / 2);
    list.forEach((s, i) => {
      const x = x0 + i * (w + gap), path = new Path();
      if (mark.kind === "next" && i === mark.at) {
        path.addRoundedRect(new Rect(x + 0.5, y + 0.5, w - 1, h - 1), r, r);
        dc.addPath(path);
        dc.setStrokeColor(BAR.next);
        dc.setLineWidth(1);
        dc.strokePath();
      } else {
        path.addRoundedRect(new Rect(x, y, w, h), r, r);
        dc.addPath(path);
        dc.setFillColor(BAR[s.st]);
        dc.fillPath();
      }
    });
  };
  draw(e.stages, where, 0, mainW, 0, height);
  draw(e.vig, segmentsAt(e.vig), mainW + groupGap, vigW, (height - vigH) / 2, vigH);
  const img = stack.addImage(dc.getImage());
  img.resizable = true;
  img.applyFittingContentMode();
}

function dueLine(e, today, long) {
  const day = d => (long ? longDay(d) : shortDay(d));
  const alert = alertOf(e, today);
  if (alert === "today") return { str: "Due today", color: C.amber, weight: "semibold" };
  if (alert === "soon") {
    const n = daysFrom(today, e.due);
    return { str: n === 1 ? "Due tomorrow" : (long ? "Due in " + n + " days" : "In " + n + " days"), color: C.soon, weight: "semibold" };
  }
  if (alert === "behind") return { str: (long ? "Behind · due " : "Behind · ") + shortDay(e.due), color: C.warn, weight: "semibold" };
  if (e.due) return { str: "Due " + day(e.due), color: C.muted };
  if (e.rel) return { str: (long ? "Releases " : "Out ") + day(e.rel), color: C.muted };
  return { str: "", color: C.muted };
}

// When the widget last read the sheet. Amber means the sheet couldn't be
// reached, so this is the last copy it read.
function addStamp(stack, data, words) {
  const sameDay = data.at.toDateString() === new Date().toDateString();
  const time = data.at.toLocaleString([], sameDay
    ? { hour: "numeric", minute: "2-digit" }
    : { weekday: "short", hour: "numeric", minute: "2-digit" });
  addText(stack, data.fresh || !words ? time : "Not refreshed · " + time,
    { size: 11, color: data.fresh ? C.muted : C.amber, shrink: 0.7 });
}

function addCaughtUp(col, nextOut, small) {
  addLine(col, "All caught up", { size: small ? 17 : 15, weight: "bold" });
  col.addSpacer(3);
  addLine(col, "Nothing is in production right now.", { size: 12, color: C.muted, lines: 2 });
  if (nextOut) {
    col.addSpacer(6);
    addLine(col, nextOut.name + " is scheduled" + (nextOut.rel ? " for " + longDay(nextOut.rel) : "") + ".",
      { size: 12, color: C.muted, lines: 2 });
  }
}

// Small: the next episode due, large.
function smallLayout(col, data, work, nextOut, party, today) {
  const top = col.addStack();
  top.centerAlignContent();
  const e = work[0];
  if (party && e) addText(top, "🎉 " + party.name.toUpperCase() + " OUT", { size: 11, weight: "bold", color: C.accent, shrink: 0.7 });
  else addText(top, "BEQUEST", { size: 11, weight: "semibold", color: C.muted });
  top.addSpacer(4);
  top.addSpacer();
  addStamp(top, data, false);
  col.addSpacer(6);
  if (!e && party) {
    addLine(col, "🎉", { size: 26 });
    addLine(col, party.name + " is out!", { size: 19, weight: "bold", color: C.accent, shrink: 0.7 });
    if (party.title) addLine(col, party.title, { size: 13, weight: "medium", color: C.muted });
    col.addSpacer();
    if (party.rel) addLine(col, "Released " + longDay(party.rel), { size: 12, color: C.muted, shrink: 0.7 });
    return;
  }
  if (!e) {
    addCaughtUp(col, nextOut, true);
    col.addSpacer();
    return;
  }
  const where = whereAt(e), due = dueLine(e, today, true);
  addLine(col, e.name, { size: 22, weight: "bold", shrink: 0.7 });
  if (e.title) addLine(col, e.title, { size: 13, weight: "medium", color: C.muted });
  col.addSpacer();
  addLine(col, where.label, {
    size: 13, lines: 2,
    weight: where.kind === "progress" ? "semibold" : "regular",
    color: where.kind === "progress" ? C.accent : C.muted,
  });
  col.addSpacer(5);
  addBar(col, e, where, 120, 7);
  if (due.str) {
    col.addSpacer(5);
    addLine(col, due.str, { size: 12, weight: due.weight, color: due.color, shrink: 0.7 });
  }
}

// Medium and large: a row and a bar per episode, soonest first.
function listLayout(col, data, work, ready, party, today, max) {
  const roomy = max > 3;
  const top = col.addStack();
  top.centerAlignContent();
  addText(top, "BeQuest production", { size: 13, weight: "bold" });
  top.addSpacer(8);
  top.addSpacer();
  addStamp(top, data, true);
  col.addSpacer(roomy ? 12 : 8);
  if (party) {
    const row = col.addStack();
    row.centerAlignContent();
    addText(row, partyLine(party), { size: work.length ? 14 : 17, weight: "bold", color: C.accent, shrink: 0.8 });
    row.addSpacer(8);
    row.addSpacer();
    if (party.rel) addText(row, "Released " + shortDay(party.rel), { size: 12, color: C.muted });
    col.addSpacer(roomy ? 14 : 8);
    if (!roomy && work.length) max = 2;  // make room on the medium size
  }
  if (!work.length) {
    addCaughtUp(col, ready[0], false);
    col.addSpacer();
    return;
  }
  work.slice(0, max).forEach((e, i) => {
    if (i) col.addSpacer(roomy ? 12 : 7);
    const where = whereAt(e), due = dueLine(e, today, false);
    const row = col.addStack();
    row.centerAlignContent();
    addText(row, e.name, { size: 13, weight: "bold", shrink: 1 });
    row.addSpacer(6);
    addText(row, where.label, {
      size: 13, shrink: 0.75,
      weight: where.kind === "progress" ? "semibold" : "regular",
      color: where.kind === "progress" ? C.accent : C.muted,
    });
    row.addSpacer(8);
    row.addSpacer();
    if (due.str) addText(row, due.str, { size: 12, weight: due.weight, color: due.color });
    col.addSpacer(4);
    addBar(col, e, where, 290, roomy ? 7 : 6);
  });
  const more = work.length - max;
  if (more > 0 && roomy) {
    col.addSpacer(10);
    addLine(col, `${more} more in production`, { size: 11, color: C.muted });
  }
  // Large, with room to spare: also what's scheduled to go out.
  if (roomy && ready.length && work.length <= 4) {
    col.addSpacer(16);
    addLine(col, "SCHEDULED", { size: 11, weight: "semibold", color: C.muted });
    ready.slice(0, 2).forEach(e => {
      col.addSpacer(6);
      const row = col.addStack();
      row.centerAlignContent();
      addText(row, e.name, { size: 13, weight: "bold", shrink: 1 });
      if (e.title) {
        row.addSpacer(6);
        addText(row, e.title, { size: 13, shrink: 0.75 });
      }
      row.addSpacer(8);
      row.addSpacer();
      if (e.rel) addText(row, "Out " + longDay(e.rel), { size: 12, color: C.muted });
    });
  }
  col.addSpacer();
}

// Lock Screen, rectangular: the next episode due in two lines.
function rectangularLayout(col, work, nextOut, party, today) {
  const e = work[0];
  if (party) {
    addLine(col, partyLine(party), { size: 14, weight: "semibold", shrink: 0.75 });
    if (e) {
      const where = whereAt(e), due = dueLine(e, today, false);
      addLine(col, e.name + (due.str ? " · " + due.str : ""), { size: 13, shrink: 0.75 });
      addLine(col, where.label, { size: 13, shrink: 0.75 });
    } else addLine(col, party.title || "Released " + (party.rel ? shortDay(party.rel) : ""), { size: 13 });
    return;
  }
  if (!e) {
    addLine(col, "BeQuest", { size: 14, weight: "semibold" });
    addLine(col, "All caught up", { size: 13 });
    if (nextOut) addLine(col, nextOut.name + (nextOut.rel ? " out " + shortDay(nextOut.rel) : " is scheduled"), { size: 13 });
    return;
  }
  const where = whereAt(e), due = dueLine(e, today, false);
  addLine(col, e.name + (due.str ? " · " + due.str : ""), { size: 14, weight: "semibold", shrink: 0.75 });
  addLine(col, where.label, { size: 13, lines: 2 });
}

// Lock Screen, circular: the episode number and how many stages are done.
function circularLayout(col, work, party) {
  const e = work[0];
  col.addSpacer();
  if (party) {
    addCentered(col, "🎉", { size: 14 });
    addCentered(col, party.num || "?", { size: 18, weight: "bold", shrink: 0.6 });
    addCentered(col, "OUT", { size: 9, weight: "semibold" });
  } else if (e) {
    addCentered(col, "EP", { size: 10, weight: "semibold" });
    addCentered(col, e.num || "?", { size: 20, weight: "bold", shrink: 0.6 });
    addCentered(col, `${e.stages.filter(s => s.st === "done").length}/${e.stages.length}`, { size: 10 });
  } else {
    addCentered(col, "✓", { size: 20, weight: "bold" });
    addCentered(col, "BeQuest", { size: 9, shrink: 0.7 });
  }
  col.addSpacer();
}

function newWidget() {
  const w = new ListWidget();
  w.url = TRACKER_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  if (lock) w.setPadding(0, 0, 0, 0);
  else {
    w.backgroundColor = C.bg;
    w.setPadding(14, 14, 14, 14);
  }
  return w;
}

function makeWidget(data, today) {
  const w = newWidget();
  // In production: not out and not yet scheduled.
  const work = data.episodes.filter(e => !isOut(e, today) && !e.scheduled).sort(bySoonest);
  // Scheduled to go out: done with production, release date still to come.
  const ready = data.episodes.filter(e => !isOut(e, today) && e.scheduled).sort(bySoonest);
  const nextOut = ready[0];
  // Out in the last 48 hours: the most recent one gets celebrated.
  const party = data.episodes.filter(e => justOut(e, today)).sort(bySoonest).pop();
  if (family === "accessoryInline") {
    w.addText(party ? partyLine(party)
      : work.length ? `${work[0].name} · ${whereAt(work[0]).stage}` : "BeQuest: all caught up");
    return w;
  }
  const col = w.addStack();
  col.layoutVertically();
  if (family === "small") smallLayout(col, data, work, nextOut, party, today);
  else if (family === "accessoryRectangular") rectangularLayout(col, work, nextOut, party, today);
  else if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    circularLayout(col, work, party);
  } else listLayout(col, data, work, ready, party, today, family === "medium" ? 3 : 6);
  return w;
}

function errorWidget(err) {
  const w = newWidget();
  if (family === "accessoryInline") {
    w.addText("BeQuest: can't read the sheet");
    return w;
  }
  const col = w.addStack();
  col.layoutVertically();
  addLine(col, family === "medium" || family === "large" ? "BeQuest production" : "BeQuest", { size: 13, weight: "bold" });
  col.addSpacer(4);
  addLine(col, "Couldn't read the tracker sheet.", { size: 12, weight: "semibold", color: C.warn, lines: 2 });
  if (!lock) {
    col.addSpacer(4);
    addLine(col, err.message, { size: 11, color: C.muted, lines: 4 });
  }
  col.addSpacer();
  return w;
}

// ---- Run ----------------------------------------------------------------------
let widget;
try {
  widget = makeWidget(await loadSheet(), todayIn(TIME_ZONE));
} catch (err) {
  widget = errorWidget(err);
}
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
