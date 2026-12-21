(function () {
  'use strict';

  var ctx = null;
  var musicIn = null;
  var duckGain = null;
  var sfxIn = null;
  var fxIn = null;
  var muffle = null;
  var convolver = null;
  var reverbWet = null;
  var delayNode = null;
  var delayFeedback = null;
  var echoWet = null;
  var master = null;

  var musicPlayers = new Map();
  var sfxPlayers = new Map();

  var fxState = { muffle: false, reverb: false, echo: false };
  var duckCount = 0;
  var duckLevel = 0.35;

  var onMusicStateCb = null;
  var onSfxStateCb = null;
  var onFxStateCb = null;
  var onEngineStateCb = null;

  function rampTo(param, target, seconds) {
    if (!ctx) return;
    var t = ctx.currentTime;
    var v = param.value;
    param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
    var dur = (typeof seconds === 'number' && seconds > 0.01) ? seconds : 0.01;
    param.linearRampToValueAtTime(target, t + dur);
  }

  function createReverbImpulse(audioCtx, durationSec, decayPower) {
    var rate = audioCtx.sampleRate;
    var len = Math.floor(rate * durationSec);
    var impulse = audioCtx.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var data = impulse.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        var env = Math.pow(1 - i / len, decayPower);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  function init(options) {
    options = options || {};
    if (options.onMusicState) onMusicStateCb = options.onMusicState;
    if (options.onSfxState) onSfxStateCb = options.onSfxState;
    if (options.onFxState) onFxStateCb = options.onFxState;
    if (options.onEngineState) onEngineStateCb = options.onEngineState;
    if (typeof options.duckLevel === 'number') duckLevel = options.duckLevel;

    if (!ctx) {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();

      musicIn = ctx.createGain();
      duckGain = ctx.createGain();
      sfxIn = ctx.createGain();
      fxIn = ctx.createGain();
      master = ctx.createGain();

      muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 20000;
      muffle.Q.value = 0.7;

      // Reverb send
      convolver = ctx.createConvolver();
      convolver.buffer = createReverbImpulse(ctx, 2.5, 3);
      reverbWet = ctx.createGain();
      reverbWet.gain.value = 0;

      // Echo send
      delayNode = ctx.createDelay(2.0);
      delayNode.delayTime.value = 0.35;
      delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.4;
      echoWet = ctx.createGain();
      echoWet.gain.value = 0;

      // Routing:
      // musicIn -> duckGain -> fxIn
      // sfxIn -> fxIn
      // fxIn -> muffle -> master -> destination
      musicIn.connect(duckGain);
      duckGain.connect(fxIn);
      sfxIn.connect(fxIn);
      fxIn.connect(muffle);
      muffle.connect(master);

      // Parallel sends off muffle
      muffle.connect(convolver);
      convolver.connect(reverbWet);
      reverbWet.connect(master);

      muffle.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(echoWet);
      echoWet.connect(master);

      master.connect(ctx.destination);

      if (typeof options.masterVolume === 'number') {
        master.gain.value = options.masterVolume;
      }

      ctx.onstatechange = function () {
        if (onEngineStateCb) onEngineStateCb(ctx.state);
      };
    }

    return ctx.resume().then(function () {
      if (onEngineStateCb) onEngineStateCb(ctx.state);
      return ctx.state;
    });
  }

  function isReady() {
    return !!ctx;
  }

  function getContextState() {
    return ctx ? ctx.state : 'uninitialized';
  }

  function updateDuck(activeDelta) {
    if (!ctx) return;
    if (activeDelta > 0) {
      duckCount += activeDelta;
      if (duckCount > 0) {
        rampTo(duckGain.gain, duckLevel, 0.3);
      }
    } else if (activeDelta < 0) {
      duckCount = Math.max(0, duckCount + activeDelta);
      if (duckCount === 0) {
        rampTo(duckGain.gain, 1, 0.6);
      }
    }
  }

  // ---- MusicPlayer ----
  function MusicPlayer(cue) {
    this.id = cue.id;
    this.state = 'stopped';
    this.pendingTimer = null;
    this.objectUrl = URL.createObjectURL(cue.blob);

    this.audio = document.createElement('audio');
    this.audio.src = this.objectUrl;
    this.audio.preload = 'auto';
    this.audio.loop = !!cue.loop;

    // Create MediaElementAudioSourceNode strictly once per audio element
    this.source = ctx.createMediaElementSource(this.audio);
    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = 0;
    this.volGain = ctx.createGain();
    this.volGain.gain.value = typeof cue.volume === 'number' ? cue.volume : 1;

    this.source.connect(this.fadeGain);
    this.fadeGain.connect(this.volGain);
    this.volGain.connect(musicIn);

    var self = this;
    this._onEnded = function () {
      if (self.audio.loop) return;
      clearTimeout(self.pendingTimer);
      self.pendingTimer = null;
      self.audio.currentTime = 0;
      self._setState('stopped');
    };
    this.audio.addEventListener('ended', this._onEnded);
  }

  MusicPlayer.prototype._setState = function (next) {
    if (this.state === next) return;
    this.state = next;
    if (onMusicStateCb) onMusicStateCb(this.id, next);
  };

  MusicPlayer.prototype._clearTimer = function () {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
  };

  MusicPlayer.prototype.play = function (fadeIn) {
    var self = this;
    var dur = (typeof fadeIn === 'number' && fadeIn >= 0) ? fadeIn : 0;
    this._clearTimer();

    if (this.state === 'stopped' || this.state === 'stopping') {
      try {
        this.audio.currentTime = 0;
      } catch (err) {
        // Ignore if metadata not loaded yet
      }
    }

    var t = ctx.currentTime;
    this.fadeGain.gain.cancelScheduledValues(t);
    this.fadeGain.gain.setValueAtTime(0, t);

    var p = this.audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function (err) {
        console.warn('Music play rejected:', err);
      });
    }

    rampTo(this.fadeGain.gain, 1, dur);
    this._setState('fadingIn');

    this.pendingTimer = setTimeout(function () {
      self.pendingTimer = null;
      if (self.state === 'fadingIn') {
        self._setState('playing');
      }
    }, Math.max(dur, 0.01) * 1000);
  };

  MusicPlayer.prototype.pause = function (fadeOut) {
    var self = this;
    var dur = (typeof fadeOut === 'number' && fadeOut >= 0) ? fadeOut : 0;
    this._clearTimer();

    rampTo(this.fadeGain.gain, 0, dur);
    this._setState('pausing');

    this.pendingTimer = setTimeout(function () {
      self.pendingTimer = null;
      self.audio.pause();
      if (self.state === 'pausing') {
        self._setState('paused');
      }
    }, Math.max(dur, 0.01) * 1000);
  };

  MusicPlayer.prototype.resume = function (fadeIn) {
    var self = this;
    var dur = (typeof fadeIn === 'number' && fadeIn >= 0) ? fadeIn : 0;
    this._clearTimer();

    if (this.audio.paused) {
      var p = this.audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          console.warn('Music resume rejected:', err);
        });
      }
    }

    // Ramp up from current gain value (smooth reversal if called while pausing)
    rampTo(this.fadeGain.gain, 1, dur);
    this._setState('fadingIn');

    this.pendingTimer = setTimeout(function () {
      self.pendingTimer = null;
      if (self.state === 'fadingIn') {
        self._setState('playing');
      }
    }, Math.max(dur, 0.01) * 1000);
  };

  MusicPlayer.prototype.stop = function (fadeOut) {
    var self = this;
    var dur = (typeof fadeOut === 'number' && fadeOut >= 0) ? fadeOut : 0;
    this._clearTimer();

    if (this.state === 'stopped' && this.audio.paused && this.audio.currentTime === 0) {
      return;
    }

    rampTo(this.fadeGain.gain, 0, dur);
    this._setState('stopping');

    this.pendingTimer = setTimeout(function () {
      self.pendingTimer = null;
      self.audio.pause();
      try {
        self.audio.currentTime = 0;
      } catch (err) {
        // ignore
      }
      if (self.state === 'stopping') {
        self._setState('stopped');
      }
    }, Math.max(dur, 0.01) * 1000);
  };

  MusicPlayer.prototype.toggle = function (fadeIn, fadeOut) {
    if (this.state === 'playing' || this.state === 'fadingIn') {
      this.pause(fadeOut);
      return 'pause';
    }
    if (this.state === 'paused' || this.state === 'pausing') {
      this.resume(fadeIn);
      return 'resume';
    }
    this.play(fadeIn);
    return 'play';
  };

  MusicPlayer.prototype.setVolume = function (v) {
    this.volGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  };

  MusicPlayer.prototype.setLoop = function (loop) {
    this.audio.loop = !!loop;
  };

  MusicPlayer.prototype.seek = function (timeSec) {
    if (!isFinite(this.audio.duration) || this.audio.duration <= 0) return;
    var clamped = Math.max(0, Math.min(this.audio.duration, timeSec));
    this.audio.currentTime = clamped;
  };

  Object.defineProperty(MusicPlayer.prototype, 'currentTime', {
    get: function () { return this.audio.currentTime || 0; }
  });

  Object.defineProperty(MusicPlayer.prototype, 'duration', {
    get: function () {
      return isFinite(this.audio.duration) ? this.audio.duration : 0;
    }
  });

  MusicPlayer.prototype.destroy = function () {
    this._clearTimer();
    this.audio.removeEventListener('ended', this._onEnded);
    try { this.audio.pause(); } catch (err) {}
    try { this.source.disconnect(); } catch (err) {}
    try { this.fadeGain.disconnect(); } catch (err) {}
    try { this.volGain.disconnect(); } catch (err) {}
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  };

  // ---- SfxPlayer ----
  function SfxPlayer(cue) {
    this.id = cue.id;
    this.buffer = null;
    this.loading = true;
    this.error = null;
    this.loop = !!cue.loop;
    this.duck = !!cue.duck;
    this.voices = new Set();

    this.volGain = ctx.createGain();
    this.volGain.gain.value = typeof cue.volume === 'number' ? cue.volume : 1;
    this.volGain.connect(sfxIn);

    this._decode(cue.blob);
  }

  SfxPlayer.prototype._notify = function () {
    if (onSfxStateCb) {
      onSfxStateCb(this.id, {
        loading: this.loading,
        error: this.error,
        activeCount: this.voices.size
      });
    }
  };

  SfxPlayer.prototype._decode = function (blob) {
    var self = this;
    this.loading = true;
    this.error = null;
    this._notify();

    blob.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf);
    }).then(function (decoded) {
      self.buffer = decoded;
      self.loading = false;
      self.error = null;
      self._notify();
    }).catch(function (err) {
      console.error('SFX decode error:', err);
      self.loading = false;
      self.error = "Can't decode file";
      self._notify();
    });
  };

  SfxPlayer.prototype.trigger = function (fadeIn) {
    if (!this.buffer || !ctx) return false;
    var self = this;
    var src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = this.loop;

    var voiceGain = ctx.createGain();
    var dur = (typeof fadeIn === 'number' && fadeIn > 0.01) ? fadeIn : 0;
    var t = ctx.currentTime;
    if (dur > 0) {
      voiceGain.gain.setValueAtTime(0, t);
      voiceGain.gain.linearRampToValueAtTime(1, t + dur);
    } else {
      voiceGain.gain.setValueAtTime(1, t);
    }

    src.connect(voiceGain);
    voiceGain.connect(this.volGain);

    var voice = {
      src: src,
      gain: voiceGain,
      duckApplied: this.duck,
      ended: false
    };

    this.voices.add(voice);
    if (voice.duckApplied) {
      updateDuck(1);
    }

    src.onended = function () {
      if (voice.ended) return;
      voice.ended = true;
      self.voices.delete(voice);
      try { src.disconnect(); } catch (err) {}
      try { voiceGain.disconnect(); } catch (err) {}
      if (voice.duckApplied) {
        updateDuck(-1);
      }
      self._notify();
    };

    src.start(t);
    this._notify();
    return true;
  };

  SfxPlayer.prototype.stopAll = function (fadeOut) {
    if (!ctx || this.voices.size === 0) return;
    var dur = (typeof fadeOut === 'number' && fadeOut > 0.01) ? fadeOut : 0.01;
    var stopAt = ctx.currentTime + dur + 0.05;
    this.voices.forEach(function (voice) {
      rampTo(voice.gain.gain, 0, dur);
      try {
        voice.src.stop(stopAt);
      } catch (err) {
        // Already stopped
      }
    });
  };

  SfxPlayer.prototype.setVolume = function (v) {
    this.volGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  };

  SfxPlayer.prototype.setLoop = function (loop) {
    this.loop = !!loop;
  };

  SfxPlayer.prototype.setDuck = function (duck) {
    this.duck = !!duck;
  };

  SfxPlayer.prototype.destroy = function () {
    this.stopAll(0.05);
    var self = this;
    setTimeout(function () {
      try { self.volGain.disconnect(); } catch (err) {}
    }, 120);
  };

  // ---- Engine API ----
  function addCue(cue) {
    if (!ctx) return null;
    if (cue.type === 'music') {
      if (musicPlayers.has(cue.id)) return musicPlayers.get(cue.id);
      var mp = new MusicPlayer(cue);
      musicPlayers.set(cue.id, mp);
      return mp;
    } else {
      if (sfxPlayers.has(cue.id)) return sfxPlayers.get(cue.id);
      var sp = new SfxPlayer(cue);
      sfxPlayers.set(cue.id, sp);
      return sp;
    }
  }

  function removeCue(id) {
    if (musicPlayers.has(id)) {
      musicPlayers.get(id).destroy();
      musicPlayers.delete(id);
    }
    if (sfxPlayers.has(id)) {
      sfxPlayers.get(id).destroy();
      sfxPlayers.delete(id);
    }
  }

  function getMusicPlayer(id) {
    return musicPlayers.get(id) || null;
  }

  function getSfxPlayer(id) {
    return sfxPlayers.get(id) || null;
  }

  function crossfadeOthers(activeId, getFadeOutForId) {
    musicPlayers.forEach(function (player, id) {
      if (id === activeId) return;
      if (player.state === 'playing' || player.state === 'fadingIn') {
        var fo = typeof getFadeOutForId === 'function' ? getFadeOutForId(id) : 3;
        player.pause(fo);
      }
    });
  }

  function toggleFx(name, fxFade) {
    if (!ctx || !Object.prototype.hasOwnProperty.call(fxState, name)) return false;
    var next = !fxState[name];
    fxState[name] = next;
    var dur = (typeof fxFade === 'number' && fxFade > 0.01) ? fxFade : 0.01;
    var t = ctx.currentTime;

    if (name === 'muffle') {
      var curFreq = Math.max(20, muffle.frequency.value);
      muffle.frequency.cancelScheduledValues(t);
      muffle.frequency.setValueAtTime(curFreq, t);
      muffle.frequency.exponentialRampToValueAtTime(next ? 700 : 20000, t + dur);
    } else if (name === 'reverb') {
      rampTo(reverbWet.gain, next ? 0.6 : 0, dur);
    } else if (name === 'echo') {
      rampTo(echoWet.gain, next ? 0.5 : 0, dur);
    }

    if (onFxStateCb) onFxStateCb(Object.assign({}, fxState));
    return next;
  }

  function getFxState() {
    return Object.assign({}, fxState);
  }

  function setMaster(v) {
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  }

  function setDuckLevel(v) {
    duckLevel = v;
    if (ctx && duckCount > 0) {
      rampTo(duckGain.gain, duckLevel, 0.15);
    }
  }

  function panic(fade) {
    var dur = (typeof fade === 'number' && fade >= 0) ? fade : 3;
    musicPlayers.forEach(function (mp) {
      mp.stop(dur);
    });
    sfxPlayers.forEach(function (sp) {
      sp.stopAll(dur);
    });
  }

  function resetFx() {
    fxState.muffle = false;
    fxState.reverb = false;
    fxState.echo = false;
    if (ctx) {
      var t = ctx.currentTime;
      var curFreq = Math.max(20, muffle.frequency.value);
      muffle.frequency.cancelScheduledValues(t);
      muffle.frequency.setValueAtTime(curFreq, t);
      muffle.frequency.exponentialRampToValueAtTime(20000, t + 0.05);
      rampTo(reverbWet.gain, 0, 0.05);
      rampTo(echoWet.gain, 0, 0.05);
    }
    if (onFxStateCb) onFxStateCb(Object.assign({}, fxState));
  }

  function isAnythingPlaying() {
    var playing = false;
    musicPlayers.forEach(function (mp) {
      if (mp.state === 'fadingIn' || mp.state === 'playing' || mp.state === 'pausing' || mp.state === 'stopping') {
        playing = true;
      }
    });
    if (playing) return true;
    sfxPlayers.forEach(function (sp) {
      if (sp.voices.size > 0) {
        playing = true;
      }
    });
    return playing;
  }

  function clearAllPlayers() {
    musicPlayers.forEach(function (mp) { mp.destroy(); });
    musicPlayers.clear();
    sfxPlayers.forEach(function (sp) { sp.destroy(); });
    sfxPlayers.clear();
    duckCount = 0;
    if (ctx && duckGain) rampTo(duckGain.gain, 1, 0.1);
  }

  function getAllStates() {
    var music = {};
    musicPlayers.forEach(function (mp, id) {
      music[id] = {
        state: mp.state,
        currentTime: mp.currentTime,
        duration: mp.duration
      };
    });
    var sfx = {};
    sfxPlayers.forEach(function (sp, id) {
      sfx[id] = {
        loading: sp.loading,
        error: sp.error,
        activeCount: sp.voices.size
      };
    });
    return {
      contextState: getContextState(),
      music: music,
      sfx: sfx,
      fx: getFxState(),
      duckCount: duckCount
    };
  }

  window.AudioEngine = {
    init: init,
    isReady: isReady,
    getContextState: getContextState,
    addCue: addCue,
    removeCue: removeCue,
    getMusicPlayer: getMusicPlayer,
    getSfxPlayer: getSfxPlayer,
    crossfadeOthers: crossfadeOthers,
    toggleFx: toggleFx,
    getFxState: getFxState,
    resetFx: resetFx,
    isAnythingPlaying: isAnythingPlaying,
    setMaster: setMaster,
    setDuckLevel: setDuckLevel,
    panic: panic,
    clearAllPlayers: clearAllPlayers,
    getAllStates: getAllStates
  };
})();
