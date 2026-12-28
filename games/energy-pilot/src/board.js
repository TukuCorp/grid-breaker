// Shared leaderboard: one panel over the game, with the top ten and, after a run, a nickname to post the score under.
// It is a web page panel, not canvas, because a phone only opens its keyboard for a real text field.
// Off while GB.SCORES_URL is empty. Nothing is sent or fetched until the player opens the panel.
(function () {
  'use strict';
  var GB = (window.GB = window.GB || {});
  var WAIT_MS = 15000;   // a service that was asleep needs a few seconds to wake up
  var memory = {};       // stands in for localStorage where the browser blocks it

  function load(key) { try { return localStorage.getItem(key) || memory[key] || ''; } catch (e) { return memory[key] || ''; } }
  function save(key, v) { memory[key] = v; try { localStorage.setItem(key, v); } catch (e) {} }
  function playerId() {
    var id = load('gb_player');
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      save('gb_player', id);
    }
    return id;
  }

  function ask(entry) {
    var opts = { signal: AbortSignal.timeout(WAIT_MS) };
    if (entry) { opts.method = 'POST'; opts.headers = { 'content-type': 'application/json' }; opts.body = JSON.stringify(entry); }
    return fetch(GB.SCORES_URL + '/v1/scores', opts).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) throw Object.assign(new Error(body.error), { refused: r.status < 500 });
        return body;
      });
    });
  }

  var CSS = '#board{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:rgba(4,6,12,.82);font:700 16px/1.3 ui-monospace,Consolas,Menlo,monospace;color:#fff;outline:none}' +
    '#board .box{box-sizing:border-box;width:min(92vw,440px);max-height:96%;overflow:auto;touch-action:pan-y;padding:16px 20px;background:#0b0e18;border:3px solid #ffd93d}' +
    '#board h2{margin:0 0 10px;font-size:22px;text-align:center;color:#ffd93d}' +
    '#board ol{list-style:none;margin:0;padding:0;min-height:260px}' +
    '#board li{display:flex;gap:10px;height:26px;align-items:center;white-space:pre}#board li span:nth-child(2){flex:1;overflow:hidden;text-overflow:ellipsis}' +
    '#board li.me{background:#3b2c06;color:#ffd93d}' +
    '#board p{margin:8px 0;min-height:21px;text-align:center;color:#38e8ff}' +
    '#board form{display:flex;gap:8px;margin:0 0 10px}#board form[hidden]{display:none}' +
    '#board input{flex:1;min-width:0;padding:0 10px;font:inherit;color:#fff;background:#162032;border:2px solid #64748b;border-radius:0;user-select:text;-webkit-user-select:text}' +
    '#board button{min-height:46px;padding:0 16px;font:inherit;color:#fff;background:#162032;border:2px solid #fff;border-radius:0;cursor:pointer}' +
    '#board button.go{background:#15803d}#board button.close{width:100%}#board button:disabled{opacity:.5}' +
    '#board :focus-visible{outline:3px solid #ffd93d;outline-offset:2px}';

  function el(tag, props, kids) {
    var e = Object.assign(document.createElement(tag), props);
    (kids || []).forEach(function (k) { e.appendChild(k); });
    return e;
  }

  // score: what this run made, or 0 to only look.
  function open(score, onClose) {
    var list = el('ol'), note = el('p', { textContent: 'LOADING' });
    note.setAttribute('role', 'status');
    var name = el('input', { value: load('gb_name'), maxLength: 12, placeholder: 'NICKNAME', autocomplete: 'off', spellcheck: false, enterKeyHint: 'send' });
    name.setAttribute('aria-label', 'Nickname, shown to everyone');
    var send = el('button', { className: 'go', textContent: 'POST ' + GB.fmt(score) });
    var form = el('form', { hidden: !score }, [name, send]);
    var shut = el('button', { type: 'button', className: 'close', textContent: 'CLOSE', onclick: close });
    var box = el('div', { className: 'box' }, [el('h2', { textContent: 'TOP SCORES' }), list, note, form, shut]);
    var panel = el('div', { id: 'board', tabIndex: -1 }, [el('style', { textContent: CSS }), box]);
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Top scores');
    var asked = 0;

    function close() { asked = -1; panel.remove(); onClose(); }
    function show(top, mine) {
      list.replaceChildren.apply(list, top.map(function (r, i) {
        return el('li', { className: i === mine ? 'me' : '' }, [String(i + 1).padStart(2), r.name, GB.fmt(r.score)].map(function (t) { return el('span', { textContent: t }); }));
      }));
    }
    function run(entry, done) {
      var turn = ++asked;
      ask(entry).then(function (r) { if (turn === asked) done(r); }, function (err) {
        if (turn !== asked) return;
        note.textContent = err.refused ? err.message.toUpperCase() : 'NO ANSWER FROM THE BOARD, TRY LATER';
        send.disabled = false;
      });
    }
    form.onsubmit = function (e) {
      e.preventDefault();
      if (send.disabled) return;
      save('gb_name', name.value.trim());
      send.disabled = true; note.textContent = 'POSTING';
      run({ player: playerId(), name: name.value, score: score }, function (r) {
        var me = name.value.normalize('NFC').trim();
        show(r.top, r.top.findIndex(function (row, i) { return i >= r.rank - 1 && row.name === me && row.score === r.best; }));   // equal scores share a rank
        note.textContent = 'YOU ARE NUMBER ' + r.rank + (r.best > score ? ' WITH ' + GB.fmt(r.best) : '');
        form.hidden = true; shut.focus();
      });
    };
    // Keys and taps here are not for the game underneath: Phaser listens on the whole window
    ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'pointerdown', 'pointermove'].forEach(function (type) {
      panel.addEventListener(type, function (e) {
        e.stopPropagation();
        if (type === 'keydown' && e.key === 'Escape') close();
      });
    });

    document.getElementById('game').appendChild(panel);
    (!GB.GEO.LAND ? panel : score ? name : shut).focus();   // on a phone the keyboard waits for a tap
    run(null, function (r) { show(r.top); note.textContent = r.top.length ? '' : 'NO SCORES YET'; });
  }

  GB.Board = { on: function () { return !!GB.SCORES_URL; }, open: open };
})();
