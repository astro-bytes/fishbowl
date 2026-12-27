const VERSION = '17, Dec 26, 2026';   // set when publishing
// Rules, teams and timing. This runs on the host's phone, which is the only copy of the game that counts.
const Game = (() => {
const MAX_PLAYERS = 40, MAX_WORDS = 400, LONGEST_WORD = 40;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const TEAM_NAMES = ['Goldfish', 'Pufferfish', 'Clownfish', 'Swordfish', 'Catfish', 'Jellyfish'];
const ROUNDS = [
  { name: 'Describe it', how: "Say anything except the word itself, or any part of it." },
  { name: 'Charades', how: 'Act it out. No talking or sounds.' },
  { name: 'One word', how: 'Say just one word as your clue. You can repeat it.' },
];
const DEFAULTS = { play: 'own', turn: 45, words: 0, writing: 60, teams: 2, pick: 'self', repeats: false, skips: true };
const KEEP_GOING = 3000;   // less leftover time than this isn't worth carrying into the next round

class GameError extends Error {}
const need = (ok, msg) => { if (!ok) throw new GameError(msg); };
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
const random = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = random(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tidy = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

const paper = room => room.opts.play === 'paper';
const members = (room, team) => room.players.filter(p => p.team === team.id);
const teamOf = (room, p) => room.teams.find(t => t.id === p.team);
const smallest = room => room.teams.reduce((a, b) => members(room, b).length < members(room, a).length ? b : a);
const total = team => team.scores.reduce((a, b) => a + b, 0);

function setTeams(room, count) {
  while (room.teams.length < count) {
    const name = TEAM_NAMES.find(n => !room.teams.some(t => same(t.name, n)));
    room.teams.push({ id: newId(), name, scores: [0, 0, 0], next: 0 });
  }
  room.teams.length = count;
  for (const p of room.players) if (!teamOf(room, p)) p.team = null;
}

function join(room, rawName, noPhone = false) {
  const name = tidy(rawName, 16);
  need(name, 'Enter your name first.');
  const twin = room.players.find(p => same(p.name, name));
  // Someone whose phone lost its place, or who was playing without one, can get in by typing the same name.
  if (twin && !noPhone && (twin.noPhone || !twin.online) && twin.id !== room.host) { twin.noPhone = false; twin.token = newId(); return twin; }
  need(!twin || !noPhone, `${twin?.name} is already in the game. They can get back in on their own phone.`);
  need(!twin, `${twin?.name} is already playing. If that's you, close your other tab and try again. If not, pick another name.`);
  need(room.players.length < MAX_PLAYERS, 'This game is full.');
  need(room.phase !== 'over', 'This game is over. Join the next one.');
  const player = { id: newId(), token: newId(), name, online: true, noPhone, team: null, ready: false };
  room.players.push(player);
  // Latecomers go straight onto the smallest team, and so does everyone when the app picks.
  if (room.phase !== 'lobby' || room.opts.pick === 'shuffle') player.team = smallest(room).id;
  return player;
}

function create(name) {
  const code = Array.from({ length: 4 }, () => LETTERS[random(LETTERS.length)]).join('');
  const room = {
    code, phase: 'lobby', opts: { ...DEFAULTS }, teams: [], words: [], bowl: [], round: 0, side: 0, up: null,
    carry: 0, turn: null, writeEnds: 0, before: null, players: [], host: null, peerToken: newId(), gameId: newId(),
  };
  setTeams(room, 2);
  room.host = join(room, name).id;
  return room;
}

const hostOnly = (room, me) => need(room.host === me.id, 'Only the host can do that.');
const usesHostPhone = p => p.noPhone || !p.online;

// Players act for themselves. The host also acts for people without a phone, or whose phone has dropped off.
function actingFor(room, me, id) {
  if (!id || id === me.id) return me;
  hostOnly(room, me);
  const p = room.players.find(x => x.id === id && usesHostPhone(x));
  need(p, 'They can do that on their own phone.');
  return p;
}

// ---- Whose turn it is, and whose phone shows the word ----
const giver = room => room.players.find(p => p.id === room.up);
function screen(room) {
  const p = giver(room);
  return !p || room.opts.play === 'pass' || usesHostPhone(p) ? room.host : p.id;
}
const mayRun = (room, me) => need(me.id === screen(room) || me.id === room.host, "It isn't your turn.");

function pickUp(room) {
  for (let i = 0; i < room.teams.length; i++) {
    const team = room.teams[room.side % room.teams.length], list = members(room, team);
    if (list.length) { room.up = list[team.next % list.length].id; return; }
    room.side = (room.side + 1) % room.teams.length;
  }
  room.up = room.players[0].id;
}

// ---- The bowl ----
function draw(room) {
  const t = room.turn;
  let pool = room.bowl.filter(id => !t.skipped.includes(id));
  if (!pool.length) { t.skipped = room.bowl.length > 1 ? [t.word] : []; pool = room.bowl.filter(id => !t.skipped.includes(id)); }
  t.word = pool.length ? pool[random(pool.length)] : null;
}

// The first word of a turn is never the one the last team was just on, or one they skipped, as long as
// there's something else in the bowl. Compares the words themselves, since the host can allow repeats.
function firstDraw(room) {
  const { last, seen = [] } = room.recent || {}, key = id => room.words.find(w => w.id === id)?.text.toLowerCase();
  const without = ids => { const words = ids.map(key); return room.bowl.filter(id => !words.includes(key(id))); };
  const pool = [without([last, ...seen]), without([last]), room.bowl].find(p => p.length);
  room.turn.word = pool[random(pool.length)];
}

function startPlaying(room) {
  // Unless the host allows repeats, the same word written by two people only goes in once.
  const seen = new Set();
  if (!room.opts.repeats) room.words = room.words.filter(w => { const k = w.text.toLowerCase(); return !seen.has(k) && seen.add(k); });
  need(room.words.length >= 2, 'Add a few more words first.');
  room.writeEnds = 0; room.writeLeft = null;
  room.phase = paper(room) ? 'print' : 'ready';
  room.round = 1; room.bowl = room.words.map(w => w.id); room.side = 0;
  pickUp(room);
}

function endTurn(room, left) {
  Object.assign(room.turn, { left: Math.max(0, left), ends: 0, paused: false });
  room.phase = 'review';
}

// Runs a few times a second on the host's phone. Returns true if time ran out on something.
function tick(room, now = Date.now()) {
  if (room.phase === 'write' && room.writeEnds && now >= room.writeEnds) {
    try { startPlaying(room); } catch { room.writeEnds = 0; }   // not enough words yet, so keep writing without a clock
    return true;
  }
  if (room.phase === 'turn' && !room.turn.paused && now >= room.turn.ends) { endTurn(room, 0); return true; }
  return false;
}

const snapshot = room => JSON.stringify({ round: room.round, bowl: room.bowl, side: room.side, up: room.up, carry: room.carry, turn: room.turn, teams: room.teams, clues: room.clues || {} });

const actions = {
  setup(room, me, body) {
    hostOnly(room, me);
    need(room.phase === 'lobby', "The setup can't change once the game starts.");
    const whole = (value, min, max, msg) => { need(Number.isInteger(value) && value >= min && value <= max, msg); return value; };
    room.opts = {
      play: ['own', 'pass', 'paper'].includes(body.play) ? body.play : 'own',
      turn: whole(body.turn, 10, 300, 'Turns can be 10 to 300 seconds.'),
      words: whole(body.words, 0, 30, 'Pick up to 30 words each.'),
      writing: whole(body.writing, 0, 900, 'Writing time can be up to 900 seconds.'),
      teams: whole(body.teams, 2, TEAM_NAMES.length, 'Pick 2 to 6 teams.'),
      pick: ['self', 'host', 'shuffle'].includes(body.pick) ? body.pick : 'self',
      repeats: body.repeats === true, skips: body.skips !== false,
    };
    setTeams(room, room.opts.teams);
    if (room.opts.pick === 'shuffle') for (const p of room.players) if (!p.team) p.team = smallest(room).id;
  },
  team(room, me, body) {
    const p = room.players.find(x => x.id === (body.id || me.id));
    need(p && room.teams.some(t => t.id === body.team), 'Pick a team.');
    if (room.host !== me.id) need(p.id === me.id && room.phase === 'lobby' && room.opts.pick === 'self', 'Ask the host to move you.');
    p.team = body.team;
    if (room.phase === 'ready') pickUp(room);
  },
  shuffle(room, me) {
    hostOnly(room, me);
    need(room.phase === 'lobby', 'You can only shuffle before the game starts.');
    shuffled(room.players).forEach((p, i) => { p.team = room.teams[i % room.teams.length].id; });
  },
  rename(room, me, body) {
    const team = room.teams.find(t => t.id === body.team), name = tidy(body.name, 16);
    need(team && (room.host === me.id || me.team === team.id), 'You can only rename your own team.');
    need(name, 'Enter a team name.');
    need(!room.teams.some(t => t !== team && same(t.name, name)), 'Another team has that name.');
    team.name = name;
  },
  start(room, me) {
    hostOnly(room, me);
    need(room.phase === 'lobby', 'The game has already started.');
    need(room.players.length >= room.teams.length * 2, `You need at least ${room.teams.length * 2} players for ${room.teams.length} teams.`);
    for (const p of room.players) if (!p.team) p.team = smallest(room).id;
    need(room.teams.every(t => members(room, t).length >= 2), 'Every team needs at least two players.');
    room.phase = 'write';
    room.writeEnds = room.opts.writing ? Date.now() + room.opts.writing * 1000 : 0;
  },
  word(room, me, body) {
    const p = actingFor(room, me, body.id), text = tidy(body.text, LONGEST_WORD);
    need(room.phase === 'write', 'Writing is over.');
    need(text, 'Type a word or phrase first.');
    const mine = room.words.filter(w => w.by === p.id);
    need(!mine.some(w => same(w.text, text)), 'You already added that one.');
    need(!room.opts.words || mine.length < room.opts.words, `That's all ${room.opts.words}.`);
    need(room.words.length < MAX_WORDS, 'The bowl is full.');
    room.words.push({ id: newId(), text, by: p.id });
    if (room.opts.words && mine.length + 1 === room.opts.words) actions.ready(room, me, { id: body.id, on: true });
  },
  unword(room, me, body) {
    const p = actingFor(room, me, body.id);
    need(room.phase === 'write', 'Writing is over.');
    room.words = room.words.filter(w => !(w.id === body.word && w.by === p.id));
    p.ready = false;
  },
  ready(room, me, body) {
    const p = actingFor(room, me, body.id);
    need(room.phase === 'write', 'Writing is over.');
    p.ready = body.on !== false;
    if (room.words.length >= 2 && room.players.every(x => x.ready || usesHostPhone(x))) startPlaying(room);
  },
  close(room, me) { hostOnly(room, me); need(room.phase === 'write', 'Writing is over.'); startPlaying(room); },
  printed(room, me) { hostOnly(room, me); need(room.phase === 'print', 'The bowl is ready.'); room.phase = 'ready'; },

  begin(room, me) {
    need(room.phase === 'ready', 'This turn has already started.');
    mayRun(room, me);
    const time = room.carry || room.opts.turn * 1000;
    room.before = null;
    room.turn = { word: null, got: [], skipped: [], ends: Date.now() + time, left: time, paused: false, count: 0, empty: false };
    room.phase = 'turn';
    if (!paper(room)) firstDraw(room);
  },
  got(room, me, body) {
    need(room.phase === 'turn' && !room.turn.paused && body.word === room.turn.word, 'Too late for that word.');
    mayRun(room, me);
    const t = room.turn;
    t.got.push(t.word); room.bowl = room.bowl.filter(id => id !== t.word);
    if (room.bowl.length) return draw(room);
    t.word = null; endTurn(room, t.ends - Date.now());
  },
  skip(room, me, body) {
    need(room.phase === 'turn' && !room.turn.paused && body.word === room.turn.word, 'Too late for that word.');
    mayRun(room, me);
    need(room.opts.skips !== false, 'The host turned skipping off.');
    need(room.bowl.length > 1, 'This is the last word in the bowl.');
    room.turn.skipped.push(room.turn.word);
    draw(room);
  },
  // Anyone can stop the clock, and anyone can start it again.
  pause(room, me, body) {
    if (room.phase === 'write') {
      if (body.on === (room.writeLeft != null)) return;       // two people tapped at once
      if (body.on) { need(room.writeEnds, 'The clock has stopped.'); room.writeLeft = Math.max(0, room.writeEnds - Date.now()); room.writeEnds = 0; }
      else { room.writeEnds = Date.now() + room.writeLeft; room.writeLeft = null; }
      return;
    }
    need(room.phase === 'turn', 'The clock has stopped.');
    const t = room.turn;
    if (body.on === t.paused) return;
    if (t.paused) Object.assign(t, { paused: false, ends: Date.now() + t.left });
    else Object.assign(t, { paused: true, left: Math.max(0, t.ends - Date.now()) });
  },
  // Paper bowl: the app can't see the slips, so someone says when they run out.
  empty(room, me) {
    need(room.phase === 'turn' && paper(room), 'The app keeps track of the bowl.');
    mayRun(room, me);
    room.turn.empty = true;
    endTurn(room, room.turn.paused ? room.turn.left : room.turn.ends - Date.now());
  },
  // After a turn: fix a word that was counted wrong, or count one guessed right at the buzzer.
  toggle(room, me, body) {
    need(room.phase === 'review' && !paper(room), 'That turn is finished.');
    mayRun(room, me);
    const t = room.turn, id = body.word;
    if (t.got.includes(id)) { t.got = t.got.filter(x => x !== id); room.bowl.push(id); t.back = [...(t.back || []), id]; }
    else {
      need(id === t.word || (t.back || []).includes(id), "That word wasn't in this turn.");
      t.got.push(id); room.bowl = room.bowl.filter(x => x !== id); t.back = (t.back || []).filter(x => x !== id);
    }
  },
  count(room, me, body) {
    need(room.phase === 'review' && paper(room), 'The app counts for you.');
    mayRun(room, me);
    need(Number.isInteger(body.count) && body.count >= 0 && body.count <= room.words.length, 'Enter how many slips they got.');
    room.turn.count = body.count;
    if (typeof body.empty === 'boolean') room.turn.empty = body.empty;
  },
  commit(room, me) {
    need(room.phase === 'review', 'That turn is finished.');
    mayRun(room, me);
    room.before = snapshot(room);
    const t = room.turn, p = giver(room), team = (p && teamOf(room, p)) || room.teams[room.side];
    team.scores[room.round - 1] += paper(room) ? t.count : t.got.length;
    const done = paper(room) ? t.empty : !room.bowl.length;
    const words = paper(room) ? t.count : t.got.length;
    if (p) room.clues = { ...room.clues, [p.id]: (room.clues?.[p.id] || 0) + words };
    room.recent = { last: t.word || t.got.at(-1), seen: [...t.skipped, ...(t.back || [])] };
    room.turn = null; room.carry = 0;
    if (done && room.round === ROUNDS.length) { room.phase = 'over'; return; }
    room.phase = 'ready';
    if (done) {
      room.round++; room.bowl = room.words.map(w => w.id);
      // Whoever emptied the bowl keeps going with the time they had left.
      if (t.left >= KEEP_GOING) { room.carry = t.left; return; }
    }
    team.next++; room.side = (room.teams.indexOf(team) + 1) % room.teams.length;
    pickUp(room);
  },
  // Lets a teammate go instead of whoever is up.
  pass(room, me) {
    hostOnly(room, me);
    need(room.phase === 'ready', 'Wait for this turn to finish.');
    teamOf(room, giver(room)).next++;
    pickUp(room);
  },
  undo(room, me) {
    hostOnly(room, me);
    need(room.before && (room.phase === 'ready' || room.phase === 'over'), 'There is nothing to undo.');
    Object.assign(room, JSON.parse(room.before), { phase: 'review', before: null });
    if (!giver(room)) pickUp(room);
  },
  add(room, me, body) { hostOnly(room, me); join(room, body.name, true); },
  remove(room, me, body) {
    hostOnly(room, me);
    need(body.id !== me.id && room.players.some(p => p.id === body.id), "You can't remove that player.");
    room.players = room.players.filter(p => p.id !== body.id);
    if (room.phase === 'turn' && room.up === body.id) endTurn(room, 0);
    if (room.phase === 'ready' && room.up === body.id) pickUp(room);
  },
  again(room, me) {
    hostOnly(room, me);
    need(room.phase === 'over', 'The game is still going.');
    for (const p of room.players) p.ready = false;
    for (const t of room.teams) Object.assign(t, { scores: [0, 0, 0], next: 0 });
    Object.assign(room, { gameId: newId(), phase: 'lobby', words: [], bowl: [], round: 0, side: 0, up: null, carry: 0, turn: null, before: null, recent: null, clues: {} });
  },
};

// What one player may see. The words themselves only go to whoever wrote them, whoever is giving clues,
// and, once guessed, to everyone at the end of the turn. The host's phone also gets them all to print a paper bowl.
function view(room, me) {
  const t = room.turn, now = Date.now(), text = id => room.words.find(w => w.id === id)?.text, mine = screen(room) === me.id, host = room.host === me.id;
  const live = team => total(team) + (t && giver(room)?.team === team.id ? (paper(room) ? t.count : t.got.length) : 0);
  const top = Math.max(...room.teams.map(total)), over = room.phase === 'over';
  const wrote = p => room.words.filter(w => w.by === p.id).map(w => ({ id: w.id, text: w.text }));
  return {
    gameId: room.gameId, code: room.code, phase: room.phase, opts: room.opts, me: me.id, host: room.host, round: room.round, up: room.up,
    screen: room.up ? screen(room) : null, carry: room.carry, total: room.words.length, inBowl: room.bowl.length, canUndo: !!room.before,
    left: room.phase === 'turn' ? (t.paused ? t.left : Math.max(0, t.ends - now)) : room.phase === 'write' ? room.writeLeft ?? (room.writeEnds ? Math.max(0, room.writeEnds - now) : null) : null,
    paused: room.phase === 'write' ? room.writeLeft != null : room.phase === 'turn' && t.paused, word: room.phase === 'turn' && mine && !t.paused ? { id: t.word, text: text(t.word) } : null,
    turn: t && {
      count: paper(room) ? t.count : t.got.length, empty: t.empty,
      got: room.phase === 'review' ? t.got.map(id => ({ id, text: text(id) })) : [],
      // The word they ran out of time on stays secret, even from the host, unless it's marked as guessed. Only the
      // clue giver's phone can mark it, and it doesn't spell the word out, since other people may be looking.
      missed: room.phase === 'review' && mine && !paper(room) ? [...new Set([...(t.back || []), t.word])].filter(id => id && !t.got.includes(id)).map(id => ({ id, text: id === t.word ? null : text(id) })) : [],
    },
    slips: room.phase === 'print' && host ? room.words.map(w => w.text) : null,
    progress: room.round ? `round ${room.round} of ${ROUNDS.length}` : 'writing words',
    teams: room.teams.map(team => ({ id: team.id, name: team.name, scores: team.scores, score: live(team), won: over && total(team) === top })),
    sides: room.teams.map(team => ({ name: team.name, score: total(team) })),
    players: room.players.map(p => ({
      id: p.id, name: p.name, online: p.online, noPhone: !!p.noPhone, team: p.team, ready: p.ready, clues: room.clues?.[p.id] ?? null, count: room.words.filter(w => w.by === p.id).length,
      words: room.phase === 'write' && (p.id === me.id || (host && p.noPhone)) ? wrote(p) : null,
    })),
  };
}

function act(room, me, name, body) {
  need(Object.hasOwn(actions, name), 'Unknown action.');
  actions[name](room, me, body || {});
}

return { create, join, act, view, tick, ROUNDS, LONGEST_WORD, TEAM_NAMES, GameError };
})();
