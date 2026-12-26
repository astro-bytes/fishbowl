// Fishbowl's own screens. The connections and common screens are in core.js, and the rules are in game.js.
"use strict";
const PLAY = {
  own: "The word shows on the phone of whoever's giving clues.",
  pass: "Words show on the host's phone, so pass it around.",
  paper: 'The app prints everyone\'s words to cut out. It keeps the time and the score.',
};
const APP = {
  key: 'fishbowl', name: 'Fishbowl', least: 4, ordered: false,
  invite: 'Join our game of Fishbowl!',
  lastStep: 'Pick a team, then add your secret words.',
  describe: o => `${{ own: 'Own phones', pass: "Pass the host's phone", paper: 'Paper bowl' }[o.play]}. ${o.turn}-second turns. ${o.words ? `${plural(o.words, 'word')} each` : 'As many words as you like'}, ${o.writing ? `${o.writing} seconds to write` : 'no writing timer'}.${o.repeats ? ' Repeats allowed.' : ''}${o.skips === false ? ' No skipping.' : ''}`,
  enterFor: id => { helping = id; drawTheirs(); openPanel('theirs'); },
};

let moving = null;      // the player the host is moving between teams
let helping = null;     // the player adding words on the host's phone
let renaming = null;
let deadline = 0, lastPhase = '', sound = null;

const playing = s => ['ready', 'turn', 'review'].includes(s.phase);
const clockText = ms => { const n = Math.ceil(ms / 1000); return n >= 60 ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : String(n); };

// ---- Teams ----
// One person on a team: their avatar, name, and a short note under it.
function mate(s, p, note, tag = 'div') {
  const row = el(tag, null, tag === 'button' ? 'mate person' : 'mate'), who = el('span', nameOf(s, p), 'who');
  if (note) who.append(el('small', note));
  row.append(who); row.dataset.face = p.id;
  return row;
}
const PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg>';
function drawPlayers(s) {
  const host = s.host === s.me, lobby = s.phase === 'lobby', sorting = lobby || editing, me = s.players.find(p => p.id === s.me), out = [];
  if (moving && (!sorting || !host || !s.players.some(p => p.id === moving))) moving = null;
  $('listTitle').textContent = sorting ? `Players (${s.players.length})` : s.phase === 'over' ? 'Final scores' : 'Teams';
  $('tally').textContent = s.phase === 'write' && !editing ? `${s.players.filter(p => p.ready).length} of ${s.players.length} done` : '';
  $('players').className = '';
  if (moving) {
    const p = s.players.find(x => x.id === moving), box = el('li', null, 'team whole');
    box.append(el('span', `Where should ${nameOf(s, p) === 'You' ? 'you' : p.name} go?`));
    if (p.id !== s.me) { const b = el('button', removing === p.id ? 'Tap again to remove' : 'Remove from game'); b.dataset.remove = p.id; box.append(b); }
    out.push(box);
  }
  const person = p => {
    const b = mate(s, p, p.id === s.host ? 'Host' : !p.online ? 'Offline' : p.noPhone ? 'No phone' : '', host ? 'button' : 'div');
    if (host) { b.dataset.person = p.id; b.setAttribute('aria-pressed', moving === p.id); }
    return b;
  };
  const shown = s.phase === 'over' ? [...s.teams].sort((a, b) => b.score - a.score) : s.teams, up = s.players.find(p => p.id === s.up);
  for (const team of shown) {
    const list = s.players.filter(p => p.team === team.id), mine = me.team === team.id;
    const gold = s.phase === 'over' ? team.won : playing(s) && up?.team === team.id && !editing;
    const box = el('li', null, `team${mine ? ' mine' : ''}${gold ? ' done' : ''}`), top = el('div', null, 'top');
    top.append(el('span', team.name, 'n'));
    if (!sorting && s.phase !== 'write') top.append(el('b', team.score));
    if (sorting && !moving && (host || mine)) { const b = el('button', null, 'rename'); b.innerHTML = PENCIL; b.dataset.rename = team.id; b.setAttribute('aria-label', `Rename ${team.name}`); top.append(b); }
    box.append(top);
    if (sorting) {
      if (moving) { if (!list.some(p => p.id === moving)) { const b = el('button', 'Move here', 'gold'); b.dataset.moveTo = team.id; box.append(b); } }
      else if (lobby && s.opts.pick === 'self' && !mine) { const b = el('button', 'Join', 'gold'); b.dataset.joinTeam = team.id; b.setAttribute('aria-label', `Join ${team.name}`); box.append(b); }
      box.append(...list.map(person));
      if (!list.length) box.append(el('span', 'Nobody yet'));
    } else if (s.phase === 'write') {
      for (const p of list) {
        const row = mate(s, p, !p.online ? 'Offline' : p.ready ? 'Done' : 'Writing'); row.append(el('b', p.count, p.ready ? 'ready' : '')); box.append(row);
        if (host && p.noPhone) { const b = el('button', 'Add words'); b.dataset.enter = p.id; b.setAttribute('aria-label', `Add words for ${p.name}`); box.append(b); }
      }
    } else {
      for (const p of list) { const isUp = playing(s) && p.id === s.up, row = mate(s, p, isUp ? 'Up now' : p.online ? '' : 'Offline'); if (isUp) row.classList.add('up'); box.append(row); }
    }
    out.push(box);
  }
  const loose = s.players.filter(p => !p.team);
  if (loose.length) { const box = el('li', null, 'team whole'); box.append(el('b', 'No team yet'), ...loose.map(person)); out.push(box); }
  $('players').replaceChildren(...out);
}

// core.js handles taps on names it knows about; these are the ones only this game has.
const commonTaps = $('players').onclick;
$('players').onclick = e => {
  const b = e.target.closest('button'), d = b?.dataset;
  if (!d) return;
  if (d.person) { moving = moving === d.person ? null : d.person; removing = null; render(); }
  else if (d.moveTo) { const id = moving; moving = null; act('team', { id, team: d.moveTo }); render(); }
  else if (d.joinTeam) act('team', { team: d.joinTeam });
  else if (d.rename) { renaming = d.rename; $('teamName').value = state.teams.find(t => t.id === renaming).name; openPanel('rename'); }
  else if (d.remove && removing !== d.remove) { removing = d.remove; render(); }
  else if (d.remove) { removing = null; act('remove', { id: d.remove }); }
  else commonTaps(e);
};
$('renameForm').onsubmit = e => { e.preventDefault(); if (!$('teamName').value.trim()) return showError('Enter a team name.'); act('rename', { team: renaming, name: $('teamName').value }); $('rename').close(); };
$('shuffle').onclick = () => act('shuffle');

// ---- Writing words ----
function wordList(box, words, id) {
  box.replaceChildren(...[...words].reverse().map(w => {
    const li = el('li'), b = el('button', '✕', 'x');
    b.type = 'button'; b.setAttribute('aria-label', `Remove ${w.text}`);
    b.onclick = () => act('unword', { id, word: w.id });
    li.append(el('span', w.text), b);
    return li;
  }));
}
function addWord(input, id) {
  const text = input.value.trim(), p = state.players.find(x => x.id === (id || state.me));
  if (!text) return showError('Type a word or phrase first.');
  if (p.words?.some(w => w.text.toLowerCase() === text.toLowerCase())) return showError('You already added that one.');
  act('word', { id, text });
  input.value = ''; input.focus();
}
$('myForm').onsubmit = e => { e.preventDefault(); addWord($('myWord')); };
$('theirForm').onsubmit = e => { e.preventDefault(); addWord($('theirWord'), helping); };
function drawTheirs() {
  const p = state.players.find(x => x.id === helping);
  $('theirsTitle').textContent = `${p.name}'s words`;
  wordList($('theirWords'), p.words || [], p.id);
}

function drawWrite(s, me, host) {
  const limit = s.opts.words, full = limit > 0 && me.count >= limit, typed = document.activeElement === $('myWord');
  $('myCount').textContent = limit ? `${me.count}/${limit}` : me.count;
  $('allCount').textContent = s.total;
  $('writeLabel').textContent = s.left == null ? 'Time' : 'Time left';
  if (s.left == null) $('writeClock').textContent = '∞';
  $('writeHow').textContent = me.ready ? 'Waiting for everyone else…' : `Add ${limit ? plural(limit, 'word') : 'as many words as you can'}. Keep them secret!`;
  $('myForm').hidden = me.ready || full;
  $('writeDone').hidden = !me.count && !me.ready;
  $('writeDone').textContent = me.ready ? 'Add or change words' : "I'm done";
  $('closeWriting').hidden = !host;
  wordList($('myWords'), me.words || []);
  if (typed && !$('myForm').hidden) $('myWord').focus();
}
$('writeDone').onclick = () => act('ready', { on: !state.players.find(p => p.id === state.me).ready });
let closeTap = 0;
$('closeWriting').onclick = () => {
  if (Date.now() - closeTap > 3500) { closeTap = Date.now(); return showError('Tap again to close writing for everyone.'); }
  closeTap = 0; $('err').hidden = true; act('close');
};

// ---- Paper bowl ----
$('printGo').onclick = () => {
  $('slips').replaceChildren(...state.slips.map(text => el('div', text)));
  window.print();
};
addEventListener('afterprint', () => $('slips').replaceChildren());
$('printDone').onclick = () => act('printed');

// ---- Taking turns ----
function drawTurn(s, me) {
  const up = s.players.find(p => p.id === s.up), team = s.teams.find(t => t.id === up?.team), control = s.screen === s.me, mine = s.up === s.me;
  const paper = s.opts.play === 'paper', ready = s.phase === 'ready', turn = s.phase === 'turn', review = s.phase === 'review', round = Game.ROUNDS[s.round - 1];
  const who = mine ? 'You' : up?.name, teammate = me.team === up?.team;
  $('turnCount').textContent = paper && turn ? '–' : s.turn ? s.turn.count : 0;
  $('bowlLabel').textContent = paper ? 'Words' : 'In the bowl';
  $('bowlCount').textContent = paper ? s.total : s.inBowl;
  if (ready) $('clock').textContent = clockText(s.carry || s.opts.turn * 1000);
  if (review) $('clock').textContent = s.turn && !s.inBowl && !paper ? 'Empty!' : "Time!";
  if (review && paper) $('clock').textContent = s.turn.empty ? 'Empty!' : 'Time!';
  $('clock').style.fontSize = review ? '34px' : '';
  $('who').textContent = ready ? `${mine ? "You're" : `${up?.name} is`} up for ${team?.name}${s.carry ? ', with leftover time' : ''}`
    : turn ? s.paused ? 'Paused' : control && !mine ? `${up?.name} gives clues` : mine ? 'Give clues!' : teammate ? `Guess! ${up?.name} is giving clues` : `${up?.name} is giving clues for ${team?.name}`
    : `${who} got ${s.turn.count} for ${team?.name}`;
  $('how').textContent = review ? (control ? (paper ? 'How many slips did they get?' : 'Tap to fix anything that was counted wrong.') : `Waiting for ${s.screen === s.host && s.screen !== s.up ? 'the host' : up?.name}…`) : round.how;
  $('wordBox').hidden = !(turn && control && !paper);
  if (!$('wordBox').hidden) $('wordBox').textContent = s.paused ? 'Paused' : s.word?.text || '';
  $('gotIt').hidden = !(turn && control && !paper); $('skip').hidden = $('gotIt').hidden || s.opts.skips === false;
  $('gotIt').disabled = s.paused; $('skip').disabled = s.paused || s.inBowl < 2;
  $('begin').hidden = !(ready && control);
  $('begin').textContent = mine ? 'Start' : `Start ${up?.name}'s turn`;
  $('empty').hidden = !(turn && control && paper);
  $('turnRow').hidden = !(turn && control);
  $('pause').textContent = s.paused ? 'Resume' : 'Pause';
  $('countRow').hidden = $('emptyBox').hidden = !(review && control && paper);
  if (review && paper) { $('slipCount').textContent = s.turn.count; $('isEmpty').checked = s.turn.empty; $('fewer').disabled = s.turn.count < 1; }
  $('commit').hidden = !(review && control);
  const last = paper ? s.turn?.empty : !s.inBowl;
  $('commit').textContent = last ? s.round === 3 ? 'Finish the game' : `On to round ${s.round + 1}` : 'Next team';
  $('pass').hidden = !(ready && s.host === s.me && s.players.filter(p => p.team === up?.team).length > 1);
  $('gotList').hidden = !review || paper;
  if (review && !paper) $('gotList').replaceChildren(...[...s.turn.got.map(w => ({ ...w, got: true })), ...s.turn.missed].map(w => {
    const li = el('li', null, w.got ? '' : 'no');
    li.append(el('span', `${w.got ? '✓' : '✕'} ${(w.text ?? 'The last word')}`));
    if (control) { const b = el('button', w.got ? "Didn't get it" : 'Got it'); b.dataset.word = w.id; b.setAttribute('aria-label', `${b.textContent}: ${(w.text ?? 'The last word')}`); li.append(b); }
    else li.style.paddingBlock = '9px';
    return li;
  }));
}
$('begin').onclick = () => act('begin');
$('gotIt').onclick = () => { if (state.word) act('got', { word: state.word.id }); };
$('skip').onclick = () => { if (state.word) act('skip', { word: state.word.id }); };
$('pause').onclick = () => act('pause');
$('empty').onclick = () => act('empty');
$('fewer').onclick = () => act('count', { count: state.turn.count - 1 });
$('more').onclick = () => act('count', { count: state.turn.count + 1 });
$('isEmpty').onchange = () => act('count', { count: state.turn.count, empty: $('isEmpty').checked });
$('gotList').onclick = e => { if (e.target.dataset.word) act('toggle', { word: e.target.dataset.word }); };
$('commit').onclick = () => act('commit');
$('pass').onclick = () => act('pass');
$('undo').onclick = () => act('undo');

// ---- Clock ----
// The host's phone decides when time is up. Every other phone counts down from what it was last told.
setInterval(() => {
  if (room && Game.tick(room)) update();
  const s = state;
  if (!s || s.left == null || s.paused) return;
  const left = Math.max(0, deadline - performance.now());
  if (s.phase === 'write') $('writeClock').textContent = clockText(left);
  if (s.phase === 'turn') { $('clock').textContent = clockText(left); $('clock').classList.toggle('low', left < 10500); }
}, 200);

// A browser only allows sound once someone has tapped the page.
document.addEventListener('pointerdown', () => { try { sound = sound || new AudioContext(); sound.resume(); } catch {} });
function buzzer() {
  navigator.vibrate?.([300, 100, 300]);
  if (!sound || sound.state !== 'running') return;
  for (const [at, pitch] of [[0, 660], [0.22, 520], [0.44, 392]]) {
    const tone = sound.createOscillator(), level = sound.createGain(), when = sound.currentTime + at;
    tone.frequency.value = pitch; tone.type = 'square';
    level.gain.setValueAtTime(0.15, when); level.gain.exponentialRampToValueAtTime(0.001, when + 0.2);
    tone.connect(level).connect(sound.destination); tone.start(when); tone.stop(when + 0.2);
  }
}

function render() {
  const s = state;
  if (!s) return;
  const me = s.players.find(p => p.id === s.me), host = s.host === s.me;
  if (!host || s.phase === 'over') editing = false;
  if (s.left != null) deadline = performance.now() + s.left;
  if (lastPhase === 'turn' && s.phase === 'review') buzzer();
  lastPhase = s.phase;
  drawPlayers(s);
  if ($('rules').open) drawRules();
  if ($('sheet').open) drawSheet();
  if ($('theirs').open) { if (s.phase === 'write' && s.players.some(p => p.id === helping)) drawTheirs(); else $('theirs').close(); }
  if ($('rename').open && !s.teams.some(t => t.id === renaming)) $('rename').close();
  const title = s.phase === 'write' ? 'Add your words' : s.phase === 'print' ? 'Paper bowl' : s.phase === 'over' ? 'Final scores' : Game.ROUNDS[s.round - 1]?.name;
  const sub = s.round && !['write', 'print', 'over'].includes(s.phase) ? `Round ${s.round} of ${Game.ROUNDS.length}` : '';
  $('shuffle').hidden = !(host && s.phase === 'lobby');
  if (!drawShell(s, { title, sub, undo: host && s.canUndo && ['ready', 'over'].includes(s.phase), sheet: s.round > 0 && s.phase !== 'print' })) return;
  $('write').hidden = s.phase !== 'write'; $('print').hidden = s.phase !== 'print'; $('playing').hidden = !playing(s);
  if (s.phase === 'write') { drawWrite(s, me, host); if (s.left != null) $('writeClock').textContent = clockText(s.left); }
  if (s.phase === 'print') {
    $('printTitle').textContent = `${plural(s.total, 'word')} in the bowl`;
    $('printText').textContent = host ? 'Print the slips, cut along the dashed lines, fold them and drop them in a bowl. The words show in the print preview, so look away if you want to be surprised.' : 'The host is printing the slips. Grab some scissors!';
    $('printGo').hidden = $('printDone').hidden = !host;
  }
  if (playing(s)) { drawTurn(s, me); if (s.phase === 'turn') $('clock').textContent = clockText(s.left); }
}

// ---- Score sheet, rules and setup ----
function drawSheet() {
  const s = state, sum = t => t.scores.reduce((a, b) => a + b, 0), top = Math.max(...s.teams.map(sum)), mine = s.players.find(p => p.id === s.me)?.team;
  // How many words each person's team guessed from their clues.
  const givers = s.players.filter(p => p.clues != null).sort((a, b) => b.clues - a.clues);
  if (!$('givers')) { const h = el('h2', 'Best clue givers'), ul = el('ul', null, 'ladder'); h.id = 'giversTitle'; ul.id = 'givers'; $('sheetTable').after(h, ul); }
  $('giversTitle').hidden = !givers.length;
  $('givers').replaceChildren(...givers.map(p => {
    const place = givers.findIndex(x => x.clues === p.clues) + 1, li = el('li', null, `${place === 1 && p.clues ? 'lead ' : ''}${p.id === s.me ? 'me' : ''}`), top = el('div', null, 'top');
    top.append(el('span', place, 'rank'), el('b', nameOf(s, p)), el('span', s.teams.find(t => t.id === p.team)?.name || '', 'sub'), el('span', plural(p.clues, 'word'), 'pts'));
    li.append(top); return li;
  }));
  $('sheetTable').style.setProperty('--label', '84px');
  sheetGrid('', s.teams.map(t => ({ name: t.name, me: t.id === mine, total: sum(t), lead: top > 0 && sum(t) === top })), Game.ROUNDS.map((r, i) => {
    const best = Math.max(...s.teams.map(t => t.scores[i]));
    return { label: r.name, cells: s.teams.map(t => i >= s.round ? { text: '·', mark: 'dim' } : { text: t.scores[i], mark: best && t.scores[i] === best ? 'best' : '' }) };
  }));
}
$('openSheet').onclick = () => { openPanel('sheet'); drawSheet(); };   // open first, so names can be measured

function drawRules() {
  const s = state, o = s.opts, r = ruleWriter(), paper = o.play === 'paper';
  r.title('Rounds');
  r.para('The same words are used in all three rounds.');
  r.points(Game.ROUNDS.map((x, i) => [`${i + 1}. ${x.name}`, x.how]));
  r.title('Your turn');
  r.points([
    ['Time', `${o.turn} seconds.`],
    ['Each word your team guesses', '1 point.'],
    ['Skipping', o.skips === false ? "isn't allowed. Stay on your word until your team gets it or time runs out." : paper ? 'put the slip back and draw another.' : "is fine. The word goes back in the bowl."],
    ['Empty bowl', 'ends the round. If you had time left, you start the next round with it.'],
  ]);
  r.title('This game');
  r.points([
    ['Clues', PLAY[o.play]],
    ['Words', o.words ? `${o.words} each.` : 'as many as you like.'],
    ['Writing time', o.writing ? `${o.writing} seconds.` : 'no limit.'],
    ['Same word from two people', o.repeats ? 'both go in the bowl.' : 'only goes in the bowl once.'],
  ]);
  $('rulesBody').replaceChildren(...r.out);
}
$('openRules').onclick = () => { drawRules(); openPanel('rules'); };

const aboutPlay = () => { $('playAbout').textContent = PLAY[$('play').value]; };
$('play').onchange = aboutPlay;
for (const row of document.querySelectorAll('.quick')) row.onclick = e => { const b = e.target.closest('button'); if (b) $(row.dataset.for).value = b.dataset.value ?? b.textContent; };
$('openSetup').onclick = () => {
  const o = state.opts;
  $('play').value = o.play; $('turn').value = o.turn; $('words').value = o.words || ''; $('writing').value = o.writing || ''; $('teams').value = o.teams; $('pickBy').value = o.pick; $('repeats').checked = !!o.repeats; $('skips').checked = o.skips !== false;
  aboutPlay(); openPanel('setup');
};
$('setupForm').onsubmit = e => {
  e.preventDefault();
  const n = id => Number($(id).value.trim() || 0);
  if (act('setup', { play: $('play').value, turn: n('turn'), words: n('words'), writing: n('writing'), teams: n('teams'), pick: $('pickBy').value, repeats: $('repeats').checked, skips: $('skips').checked })) $('setup').close();
};

boot();
