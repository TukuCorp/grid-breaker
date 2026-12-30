// Input, pause and guide controls for PlayScene. Mixed into its prototype by game.js.
(function () {
  'use strict';
  var GB = (window.GB = window.GB || {});
  var GEO = GB.GEO, CFG = GB.CONFIG, UI = GB.UI;
  var P = (GB.PlayInput = {});

  P.initInput = function () {
    var self = this;
    this.lastPointerX = null; this.pointerDown = false;
    this._onPointerDown = function (p) { UI.audioUnlock(); self.pointerDown = true; self.lastPointerX = p.worldX != null ? p.worldX : p.x * 2; };
    this._onPointerMove = function (p) { self.handlePointerMove(p); };
    this._onPointerUp = function () { self.pointerDown = false; self.lastPointerX = null; };
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this._onPointerDown);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this._onPointerMove);
    this.input.on(Phaser.Input.Events.POINTER_UP, this._onPointerUp);

    this._onWinPointerMove = function (e) {
      if (e.pointerType === 'touch' || self.ended || self.paused || self.guideOpen || self.holding || self.mouseParked(e.clientX)) return;
      var game = GB._game;
      if (!game || !game.canvas) return;
      var rect = game.canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      var gx = GEO.CX + ((e.clientX - rect.left) / rect.width - 0.5) * GEO.VW;
      var slick = self.world && self.world.enemies.some(function (en) { return en.type === 'slick'; });
      gx = GEO.CX + (gx - GEO.CX) * (slick ? CFG.slickFriction : 1);
      self.batX = self.clampBatX(gx);
      if (self.bat) self.bat.x = self.batX;
    };
    this._onWinPointerDown = function () {
      UI.audioUnlock();
      try { window.focus(); var gd = document.getElementById('game'); if (gd && gd.focus) gd.focus(); } catch (e) {}
    };
    window.addEventListener('pointermove', this._onWinPointerMove);
    window.addEventListener('pointerdown', this._onWinPointerDown);

    var KC = Phaser.Input.Keyboard.KeyCodes, kb = this.input.keyboard;
    this.moveKeys = { left: [kb.addKey(KC.LEFT), kb.addKey(KC.A)], right: [kb.addKey(KC.RIGHT), kb.addKey(KC.D)], slow: kb.addKey(KC.SHIFT) };
    kb.addCapture([KC.LEFT, KC.RIGHT, KC.SPACE, KC.UP, KC.DOWN, KC.TAB]);
    this.batV = 0; this.mouseParkX = null;
    kb.on('keydown', function (e) { self.handleKey(e); });
    this.keyLegend = GB.Focus.keyLegend(this);
  };

  P.cleanupInput = function () {
    window.removeEventListener('pointermove', this._onWinPointerMove);
    window.removeEventListener('pointerdown', this._onWinPointerDown);
  };

  P.handlePointerMove = function (p) {
    if (this.paused || this.guideOpen || this.holding) this.lastPointerX = null;   // a drag held across resume must not jump the bat
    if (this.ended || this.paused || this.guideOpen || this.holding) return;
    var isTouch = p.pointerType === 'touch' || (p.sourceEvent && p.sourceEvent.pointerType === 'touch');
    var slick = this.world && this.world.enemies.some(function (e) { return e.type === 'slick'; });
    var factor = slick ? CFG.slickFriction : 1;
    var wx = p.worldX != null ? p.worldX : p.x * 2;
    if (isTouch) {
      if (this.pointerDown && this.lastPointerX != null) {
        var dx = wx - this.lastPointerX;
        this.batX = this.clampBatX(this.batX + dx * factor);
      }
      this.lastPointerX = wx;
    } else {
      if (!p.wasTouch && this.mouseParked(p.event && p.event.clientX)) return;
      this.batX = this.clampBatX(GEO.CX + (wx - GEO.CX) * factor);
    }
    if (this.bat) this.bat.x = this.batX;
  };

  // Keys take the bat from the mouse until the mouse really moves again.
  P.mouseParked = function (clientX) {
    if (this.mouseParkX == null || clientX == null) return this.mouseParkX != null;
    if (this.mouseParkX === 'next') this.mouseParkX = clientX;
    if (Math.abs(clientX - this.mouseParkX) < 24) return true;
    this.mouseParkX = null;
    return false;
  };

  P.moveBatByKeys = function (dt) {
    function down(keys) { return keys.some(function (k) { return k.isDown; }); }
    var dir = (down(this.moveKeys.right) ? 1 : 0) - (down(this.moveKeys.left) ? 1 : 0);
    if (dir) this.mouseParkX = 'next';
    var slick = this.world && this.world.enemies.some(function (e) { return e.type === 'slick'; });
    var want = dir * CFG.batSpeed * (this.moveKeys.slow.isDown ? 0.38 : 1) * (slick ? CFG.slickFriction : 1);
    this.batV += (want - this.batV) * Math.min(1, dt * (dir ? 20 : 34));   // full speed in about 0.1 s, stops faster
    if (!dir && Math.abs(this.batV) < 20) { this.batV = 0; return; }
    this.batX = this.clampBatX(this.batX + this.batV * dt);
  };

  P.handleKey = function (e) {
    if (e.repeat || this.ended || GB.Focus.eaten(e)) return;
    var c = e.code;
    if (this.cardPick && c !== 'KeyF' && c !== 'KeyM') { this.pickKey(e); return; }
    if (c === 'KeyF') { GB.Focus.toggleFullscreen(); return; }
    if (c === 'KeyM') { this.toggleMute(); return; }
    if (this.pauseMenu) { if (c === 'KeyP' || c === 'Escape') this.closePause(); return; }
    if (this.guideOpen) return;
    if (c === 'KeyP' || c === 'Escape') this.openPause();
    else if (c === 'KeyG') this.openGuide();
    else if (c === 'Space') this.pressSurgeOrReserve();
    else if (c === 'KeyR' && !this.holding && this.world && this.world.reserveId) { this.world.releaseReserve(); this.getState(); }
  };

  P.toggleMute = function () {
    UI.audioUnlock(); UI.audioSetMuted(!UI.audioMuted());
    if (this.muteBtn) this.muteBtn.setLabel(UI.audioMuted() ? 'MUTED' : 'AUDIO');
    if (this.pauseMenu) this.pauseMenu.refreshSound();
  };

  P.openPause = function () {
    if (this.pauseMenu || this.ended || this.guideOpen) return;
    var self = this;
    this.paused = true;
    this.pauseMenu = GB.Focus.openPause(this, {
      resume: function () { self.closePause(); },
      restart: function () { self.scene.start('PlayScene', { calmMode: self.calmMode, unlimitedLives: self.unlimitedLives, blackoutMode: self.blackoutMode, mode: self.mode }); },
      guide: function () { self.openGuide(); },
      sound: function () { self.toggleMute(); },
      calm: function () { GB._applyCalmMode(!self.calmMode); },
      quit: function () { self.scene.start('TitleScene'); }
    });
    this.getState();
  };

  P.closePause = function () {
    if (!this.pauseMenu) return;
    this.pauseMenu.close(); this.pauseMenu = null;
    this.paused = false; this.getState();
  };

  P.openGuide = function () {
    if (this.guideOpen) return;
    var self = this;
    this.guideOpen = true; this.paused = true;
    GB.Overlays.openGuide(this, function () { self.paused = !!self.pauseMenu; self.guideOpen = false; self.getState(); });
    this.getState();
  };

  P.closeGuide = function () {
    GB.Overlays.closeGuide();
    this.paused = !!this.pauseMenu; this.guideOpen = false; this.getState();
  };

  P.pressSurgeOrReserve = function () {
    if (this.holding) return;
    if (this.world.surge >= CFG.surgeNeed) this.world.triggerSurge();
    else this.world.releaseReserve();
    this.getState();
  };
})();
