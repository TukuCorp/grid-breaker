// Test controls, state snapshot and window.__GB_TEST__ hook for PlayScene. Mixed into its prototype by game.js.
(function () {
  'use strict';
  var GB = (window.GB = window.GB || {});
  var GEO = GB.GEO, CFG = GB.CONFIG, ORDER = GB.ERA_ORDER, UI = GB.UI;
  var P = (GB.PlayTest = {});
  var lastState = null, pendingActions = [];

  function isProd() { try { return !!(window.location && /[?&]prod=1(&|$)/.test(window.location.search || '')); } catch (e) { return false; } }
  function rankForCombo(c) {
    var ranks = GB.COMBO_RANKS, label = '';
    for (var i = 0; i < ranks.length; i++) if (c >= ranks[i].min) label = ranks[i].label;
    return label;
  }

  function defaultState() {
    return {
      scene: 'TitleScene', era: 'ny', eraIndex: 0, stageBeat: 'wall',
      share: 0, lives: CFG.lives, score: 0, combo: 0, bestCombo: 0, comboRank: '',
      grades: {}, balls: 0, drops: 0, dropIds: [], enemies: 0, enemyIds: [],
      calmMode: false, unlimitedLives: !!GB._unlimitedLives, muted: UI.audioMuted(),
      bricksRemaining: 0, fps: 0, activeEffects: [], batX: GEO.CX,
      boss: null, challenge: null, weapons: [], fusion: null, particles: 0,
      rippedOpen: false, musicPlaying: false, shaking: false,
      surge: 0, reserveId: null, highContrast: !!GB._highContrast, trailsOff: !!GB._trailsOff,
      blackoutMode: false, blackoutUnlocked: UI.blackoutUnlockedGet(), clearedEras: UI.clearedErasGet(),
      reachedEras: UI.reachedErasGet(), mode: 'main', modeEras: ORDER.slice(),
      lastToast: null, guideOpen: false,
      volley: { mw: 0, mult: 1, hits: 0 }, demand: GB.DEMAND.ny, banked: 0, bestVolley: 0, lastPayout: 0, sweep: 0, cards: [], cardPick: null
    };
  }
  function activePlay() { var p = GB._playScene; try { return (p && p.scene && p.scene.isActive()) ? p : null; } catch (e) { return null; } }
  function patchLastState(fields) { if (lastState) lastState = Object.assign({}, lastState, fields); }
  function setLastState(fields) { lastState = Object.assign({}, lastState || defaultState(), fields); }
  function ensurePlay() { try { var g = GB._game; if (g) { g.scene.stop('TitleScene'); g.scene.stop('EndScene'); g.scene.start('PlayScene', { calmMode: GB._calmMode, unlimitedLives: !!GB._unlimitedLives }); } } catch (e) {} }
  function queueOrRun(fn) { var p = activePlay(); if (p) { fn(p); return; } pendingActions.push(fn); ensurePlay(); }
  function applyHighContrast(flag) {
    GB._highContrast = !!flag; patchLastState({ highContrast: !!flag }); var p = activePlay(); if (p) { p.highContrast = !!flag; p.getState(); }
  }
  function applyTrailsOff(flag) {
    GB._trailsOff = !!flag; patchLastState({ trailsOff: !!flag });
    var p = activePlay(); if (p) { p.trailsOff = !!flag; p.getState(); }
  }
  function applyCalmMode(flag) {
    GB._calmMode = !!flag; patchLastState({ calmMode: !!flag }); var p = activePlay();
    if (p) { p.calmMode = !!flag; p.fireworks.setCalm(!!flag); if (flag) { p.shakeTimer = 0; p.slowMoTimer = 0; p.hitStopTimer = 0; } p.getState(); }
  }

  function installTestHook() {
    if (isProd() || window.__GB_TEST__) return;
    window.__GB_TEST__ = {
      getState: function () { var p = activePlay(); if (p) return p.getState(); return lastState ? Object.assign({}, lastState) : defaultState(); },
      startGame: function () { var p = activePlay(); if (p) p.resetRun(); else ensurePlay(); },
      startPractice: function (eraId) { var g = GB._game; if (g) { g.scene.stop('TitleScene'); g.scene.stop('EndScene'); g.scene.start('PlayScene', { calmMode: GB._calmMode, unlimitedLives: !!GB._unlimitedLives, mode: GB.practiceMode(eraId) }); } },
      jumpEra: function (eraId) { queueOrRun(function (p) { p.jumpEra(eraId); }); },
      spawnDrop: function (dropId, catchNow) { queueOrRun(function (p) { p.testSpawnDrop(dropId, catchNow); }); },
      spawnEnemy: function (enemyId) { queueOrRun(function (p) { p.testSpawnEnemy(enemyId); }); },
      triggerTear: function (nextEraId) { queueOrRun(function (p) { p.triggerTear(nextEraId); }); },
      damageWall: function (count) { queueOrRun(function (p) { p.testDamageWall(count); }); },
      loseLife: function () { queueOrRun(function (p) { p.testLoseLife(); }); },
      winBoss: function () { queueOrRun(function (p) { p.testWinBoss(); }); },
      setUnlimitedLives: function (flag) { GB._unlimitedLives = !!flag; var p = activePlay(); if (p) { p.unlimitedLives = !!flag; p.getState(); } },
      setBatX: function (x) { queueOrRun(function (p) { p.testSetBatX(x); }); },
      openGuide: function () { queueOrRun(function (p) { p.openGuide(); }); },
      closeGuide: function () { var p = activePlay(); if (p) p.closeGuide(); else GB.Overlays.closeGuide(); },
      triggerSurge: function () { var p = activePlay(); if (!p) { queueOrRun(function (q) { if (q.world) q.world.triggerSurge(); }); return false; } var r = !!(p.world && p.world.triggerSurge()); p.getState(); return r; },
      stashDrop: function (dropId) { var p = activePlay(); if (!p) { queueOrRun(function (q) { if (q.world) q.world.stashDrop(dropId); }); return false; } var r = !!(p.world && p.world.stashDrop(dropId)); p.getState(); return r; },
      releaseReserve: function () { var p = activePlay(); if (!p) { queueOrRun(function (q) { if (q.world) q.world.releaseReserve(); }); return false; } var r = p.world ? p.world.releaseReserve() : false; p.getState(); return r; },
      setHighContrast: applyHighContrast,
      setTrailsOff: applyTrailsOff,
      setCalmMode: applyCalmMode,
      setMuted: UI.audioSetMuted,
      fireWeapon: function (id) { queueOrRun(function (p) { p.fireWeapon(id); }); },
      startChallenge: function () { queueOrRun(function (p) { p.lives = Math.max(p.lives, 3); p.startChallengeBeat(); }); },
      startBoss: function () { queueOrRun(function (p) { p.lives = Math.max(p.lives, 3); p.startBossBeat(); }); },
      damageBoss: function (n) { queueOrRun(function (p) { p.testDamageBoss(n); }); },
      setCombo: function (n) { queueOrRun(function (p) { p.setCombo(n); }); },
      ripOpen: function () { queueOrRun(function (p) { p.ripOpen(); }); },
      parkBalls: function () { queueOrRun(function (p) { p.testParkBalls(); }); },
      getBalls: function () {
        var p = activePlay();
        if (!p) return [];
        return p.balls.filter(function (b) { return !b.dead && !b.beam; }).map(function (b) {
          return { x: Math.round(b.x), y: Math.round(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) };
        });
      }
    };
  }

  GB._patchLastState = patchLastState;
  GB._setLastState = setLastState;
  GB._applyHighContrast = applyHighContrast;
  GB._applyTrailsOff = applyTrailsOff;
  GB._applyCalmMode = applyCalmMode;
  GB._installTestHook = installTestHook;
  GB._flushPendingActions = function (scene) {
    pendingActions.splice(0, pendingActions.length).forEach(function (fn) { try { fn(scene); } catch (e) {} });
  };

  P.buildState = function (sceneKey) {
    var aliveBalls = 0;
    for (var i = 0; i < this.balls.length; i++) if (!this.balls[i].dead) aliveBalls++;
    return Object.assign(this.scoringState(), {
      scene: sceneKey || this.sys.settings.key, era: this.eraId, eraIndex: ORDER.indexOf(this.eraId),
      stageBeat: this.stageBeat, share: Math.round(this.share * 10) / 10, lives: this.lives, score: this.score,
      combo: this.combo, bestCombo: this.bestCombo, comboRank: rankForCombo(this.combo),
      grades: Object.assign({}, this.grades), balls: aliveBalls,
      drops: this.world ? this.world.drops.length : 0, dropIds: this.world ? this.world.dropIds() : [],
      enemies: this.world ? this.world.enemies.length : 0, enemyIds: this.world ? this.world.enemyIds() : [],
      calmMode: this.calmMode, unlimitedLives: !!this.unlimitedLives, muted: UI.audioMuted(),
      bricksRemaining: this.world ? this.world.bricksRemaining() : 0, fps: Math.round(this.fps || 0),
      activeEffects: this.world ? this.world.getActiveEffects() : [], batX: Math.round(this.batX),
      boss: this.bosses ? this.bosses.getState() : null,
      challenge: this.challenges ? this.challenges.getState() : null,
      weapons: this.weapons ? this.weapons.getActiveIds() : [],
      fusion: this.weapons ? this.weapons.getFusion() : null,
      particles: this.fireworks ? this.fireworks.getCount() : 0,
      rippedOpen: !!this.rippedOpen, musicPlaying: !!(GB.Music && GB.Music.isPlaying && GB.Music.isPlaying()),
      shaking: this.shakeTimer > 0 && !this.calmMode,
      surge: this.world ? (this.world.surge || 0) : 0, reserveId: this.world ? (this.world.reserveId || null) : null,
      highContrast: !!this.highContrast, trailsOff: !!this.trailsOff,
      blackoutMode: !!this.blackoutMode, blackoutUnlocked: UI.blackoutUnlockedGet(),
      clearedEras: UI.clearedErasGet(), reachedEras: UI.reachedErasGet(),
      mode: this.mode ? this.mode.id : 'main', modeEras: this.mode ? this.mode.eras.slice() : ORDER.slice(),
      lastToast: this.lastToast || null,
      paused: !!this.paused, guideOpen: !!this.guideOpen
    });
  };

  P.getState = function () { var s = this.buildState(); lastState = s; return s; };
  P.setCombo = function (n) {
    this.combo = Math.max(0, Math.floor(+n || 0));
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    this.getState();
  };
  P.testSetBatX = function (x) { this.batX = this.clampBatX(+x || GEO.CX); if (this.bat) this.bat.x = this.batX; return this.batX; };
  P.testSpawnDrop = function (dropId, catchNow) {
    if (!GB.DROPS[dropId]) dropId = 'rockets';
    if (catchNow) this.world.applyDrop(dropId, { forceImmediate: true });
    else if (!this.world.spawnDrop(dropId, GEO.CX, 640, {})) this.world.spawnDrop(dropId, GEO.CX, 640, { guaranteed: true });
    this.getState(); return dropId;
  };
  P.testSpawnEnemy = function (enemyId) { var e = this.world.spawnEnemy(enemyId); this.getState(); return e ? e.type : enemyId; };
  P.testDamageWall = function (count) { var c = this.world.damageWall(parseInt(count, 10) || 1); this.checkStageClear(); this.getState(); return c; };
  P.testDamageBoss = function (n) {
    if (!this.bosses || !this.bosses.isActive()) this.startBossBeat();
    var r = this.bosses ? this.bosses.damage(+n || 10, GEO.CX, 565, { skipIntro: true }) : false;
    this.getState(); return r;
  };
  P.testParkBalls = function () {
    this.balls.forEach(function (b) { b.parked = true; b.vx = 0; b.vy = 0; b.x = 120; b.y = 1440; if (b.sprite) b.sprite.setPosition(b.x, b.y); });
    this.getState();
  };
  P.testLoseLife = function () { this.loseLife(); this.getState(); if (this._pendingEnd) { this._pendingEnd = false; this.doEnd(false); } return this.lives; };
  P.testWinBoss = function () { this.ended = true; this.share = 100; this.doEnd(true); };
})();
