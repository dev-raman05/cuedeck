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

  // Soundcheck test signal state (routes straight to destination, bypassing master & FX)
  var testSignal = {
    active: false,
    type: 'pink',
    channel: 'left',
    level: 0.2,
    activeSide: 'left',
    source: null,
    gL: null,
    gR: null,
    merger: null,
    altTimer: null,
    pinkBuffer: null
  };

  var onMusicStateCb = null;
  var onSfxStateCb = null;
  var onFxStateCb = null;
  var onEngineStateCb = null;

  function makeFadeCurve(from, to, shape, n) {
    var count = (typeof n === 'number' && n >= 2) ? Math.floor(n) : 64;
    var arr = new Float32Array(count);
    var mode = shape || 'equalpower';
    var rising = to >= from;
    var delta = to - from;

    for (var i = 0; i < count; i++) {
      var x = i / (count - 1);
      var g;
      if (mode === 'linear') {
        g = x;
      } else if (mode === 'scurve') {
        g = (1 - Math.cos(Math.PI * x)) / 2;
      } else {
        // equalpower
        if (rising) {
          g = Math.sin((x * Math.PI) / 2);
        } else {
          g = 1 - Math.cos((x * Math.PI) / 2);
        }
      }
      arr[i] = from + delta * g;
    }
    arr[0] = from;
    arr[count - 1] = to;
    return arr;
  }

  function automate(param, target, seconds, shape) {
    if (!ctx || !param) return;
    var t = ctx.currentTime;
    var v = param.value;
    if (typeof param.cancelAndHoldAtTime === 'function') {
      try {
        param.cancelAndHoldAtTime(t);
        v = param.value;
      } catch (err) {
        // fallback to cancelScheduledValues below
      }
    }
    param.cancelScheduledValues(0);
    if (!(typeof seconds === 'number' && seconds > 0.01)) {
      param.setValueAtTime(target, t);
      return;
    }
    var n = Math.max(16, Math.min(512, Math.round(seconds * 60)));
    var curve = makeFadeCurve(v, target, shape || 'linear', n);
    param.setValueCurveAtTime(curve, t, seconds);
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

  function createPinkNoiseBuffer(audioCtx) {
    var rate = audioCtx.sampleRate || 44100;
    var len = Math.floor(rate * 4);
    var buf = audioCtx.createBuffer(1, len, rate);
    var out = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    var maxAbs = 0;

    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      var pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      out[i] = pink;
      var a = Math.abs(pink);
      if (a > maxAbs) maxAbs = a;
    }

    if (maxAbs > 0) {
      var scale = 0.9 / maxAbs;
      for (var j = 0; j < len; j++) {
        out[j] *= scale;
      }
    }
    return buf;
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
        automate(duckGain.gain, duckLevel, 0.3, 'scurve');
      }
    } else if (activeDelta < 0) {
      duckCount = Math.max(0, duckCount + activeDelta);
      if (duckCount === 0) {
        automate(duckGain.gain, 1, 0.6, 'scurve');
      }
    }
  }

  function clampPan(v) {
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    return Math.max(-1, Math.min(1, v));
  }

  // ---- MusicPlayer ----
  function MusicPlayer(cue) {
    this.id = cue.id;
    this.state = 'stopped';
    this.pendingTimer = null;
    this.watchdogTimer = null;
    this._autoEnding = false;
    this.objectUrl = URL.createObjectURL(cue.blob);

    this.loop = false;
    this.manualLoop = false;
    this._trimStart = 0;
    this.trimEnd = null;
    this.endMode = 'fade';
    this.fadeOut = 3;
    this.curve = 'equalpower';
    this.pan = 0;
    this.panEnd = null;
    this.panTime = 5;

    this.audio = document.createElement('audio');
    this.audio.src = this.objectUrl;
    this.audio.preload = 'auto';

    // Create MediaElementAudioSourceNode strictly once per audio element
    this.source = ctx.createMediaElementSource(this.audio);
    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = 0;
    this.volGain = ctx.createGain();
    this.volGain.gain.value = typeof cue.volume === 'number' ? cue.volume : 1;
    this.panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;

    this.source.connect(this.fadeGain);
    this.fadeGain.connect(this.volGain);
    if (this.panner) {
      this.panner.pan.value = 0;
      this.volGain.connect(this.panner);
      this.panner.connect(musicIn);
    } else {
      this.volGain.connect(musicIn);
    }

    this.configure({
      loop: !!cue.loop,
      trimStart: cue.trimStart,
      trimEnd: cue.trimEnd,
      endMode: cue.endMode,
      fadeOut: cue.fadeOut,
      curve: cue.curve,
      pan: cue.pan,
      panEnd: cue.panEnd,
      panTime: cue.panTime
    });

    var self = this;
    this._onEnded = function () {
      if (self.manualLoop) {
        try {
          self.audio.currentTime = self._trimStart;
        } catch (err) {}
        var p = self.audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function (err) { console.warn('Manual loop replay rejected:', err); });
        }
        return;
      }
      if (self.audio.loop) return;
      self._clearTimer();
      self._stopWatchdog();
      self._autoEnding = false;
      try {
        self.audio.currentTime = self._trimStart;
      } catch (err) {}
      self._setState('stopped');
    };
    this.audio.addEventListener('ended', this._onEnded);
  }

  MusicPlayer.prototype.configure = function (opts) {
    opts = opts || {};
    if (opts.loop !== undefined) this.loop = !!opts.loop;
    if (opts.trimStart !== undefined) {
      this._trimStart = (typeof opts.trimStart === 'number' && opts.trimStart > 0) ? opts.trimStart : 0;
    }
    if (opts.trimEnd !== undefined) {
      this.trimEnd = (typeof opts.trimEnd === 'number' && opts.trimEnd > this._trimStart) ? opts.trimEnd : null;
    }
    if (opts.endMode !== undefined) this.endMode = opts.endMode || 'fade';
    if (opts.fadeOut !== undefined && typeof opts.fadeOut === 'number' && opts.fadeOut >= 0) {
      this.fadeOut = opts.fadeOut;
    }
    if (opts.curve !== undefined) this.curve = opts.curve || 'equalpower';
    if (opts.pan !== undefined) this.pan = clampPan(opts.pan);
    if (opts.panEnd !== undefined) {
      this.panEnd = (opts.panEnd === null || opts.panEnd === undefined) ? null : clampPan(opts.panEnd);
    }
    if (opts.panTime !== undefined) {
      this.panTime = (typeof opts.panTime === 'number' && opts.panTime > 0) ? opts.panTime : 5;
    }

    this.manualLoop = this.loop && (this._trimStart > 0 || this.trimEnd !== null);
    this.audio.loop = this.loop && !this.manualLoop;
  };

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

  MusicPlayer.prototype._startWatchdog = function () {
    this._stopWatchdog();
    var self = this;
    this.watchdogTimer = setInterval(function () {
      if (self.state !== 'fadingIn' && self.state !== 'playing') return;
      var dur = self.duration;
      var end = self.trimEnd !== null ? (dur > 0 ? Math.min(self.trimEnd, dur) : self.trimEnd) : dur;
      if (!(end > 0)) return;
      var cur = self.currentTime;

      if (self.manualLoop) {
        if (cur >= end - 0.02) {
          try {
            self.audio.currentTime = self._trimStart;
          } catch (err) {}
        }
        return;
      }

      if (self.endMode === 'fade' && self.fadeOut > 0.05) {
        if (!self._autoEnding && cur >= end - self.fadeOut) {
          self._autoEnding = true;
          self.stop(Math.max(0.05, end - cur));
        }
      } else if (self.trimEnd !== null) {
        if (!self._autoEnding && cur >= end - 0.02) {
          self._autoEnding = true;
          self.stop(0.02);
        }
      }
    }, 20);
  };

  MusicPlayer.prototype._stopWatchdog = function () {
    if (this.watchdogTimer !== null) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  };

  MusicPlayer.prototype.play = function (fadeIn) {
    var self = this;
    var dur = (typeof fadeIn === 'number' && fadeIn >= 0) ? fadeIn : 0;
    this._clearTimer();
    this._autoEnding = false;

    if (this.state === 'stopped' || this.state === 'stopping') {
      try {
        this.audio.currentTime = this._trimStart;
      } catch (err) {
        // Ignore if metadata not loaded yet
      }
    }

    if (this.panner) {
      var pt = ctx.currentTime;
      this.panner.pan.cancelScheduledValues(0);
      this.panner.pan.setValueAtTime(this.pan, pt);
      if (this.panEnd !== null && this.panTime > 0.01) {
        var pn = Math.max(16, Math.min(512, Math.round(this.panTime * 60)));
        this.panner.pan.setValueCurveAtTime(makeFadeCurve(this.pan, this.panEnd, 'scurve', pn), pt, this.panTime);
      }
    }

    this.fadeGain.gain.cancelScheduledValues(0);
    this.fadeGain.gain.setValueAtTime(0, ctx.currentTime);

    var p = this.audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function (err) {
        console.warn('Music play rejected:', err);
      });
    }

    automate(this.fadeGain.gain, 1, dur, this.curve);
    this._setState('fadingIn');
    this._startWatchdog();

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
    this._stopWatchdog();

    automate(this.fadeGain.gain, 0, dur, this.curve);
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
    this._autoEnding = false;

    if (this.audio.paused) {
      var p = this.audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          console.warn('Music resume rejected:', err);
        });
      }
    }

    // Smoothly ramp from current gain value (handles rapid pause -> resume reversals)
    automate(this.fadeGain.gain, 1, dur, this.curve);
    this._setState('fadingIn');
    this._startWatchdog();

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
    this._stopWatchdog();

    if (this.state === 'stopped' && this.audio.paused && this.audio.currentTime === this._trimStart) {
      return;
    }

    automate(this.fadeGain.gain, 0, dur, this.curve);
    this._setState('stopping');

    this.pendingTimer = setTimeout(function () {
      self.pendingTimer = null;
      self.audio.pause();
      self._autoEnding = false;
      try {
        self.audio.currentTime = self._trimStart;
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

  MusicPlayer.prototype.setPan = function (v) {
    this.pan = clampPan(v);
    if (this.panner) {
      automate(this.panner.pan, this.pan, 0.05, 'linear');
    }
  };

  MusicPlayer.prototype.seek = function (timeSec) {
    var dur = this.duration;
    if (!isFinite(dur) || dur <= 0) return;
    var minT = this._trimStart;
    var maxT = this.effectiveEnd;
    if (maxT <= minT) maxT = dur;
    var clamped = Math.max(minT, Math.min(maxT, timeSec));
    this.audio.currentTime = clamped;
    this._autoEnding = false;
  };

  Object.defineProperty(MusicPlayer.prototype, 'currentTime', {
    get: function () { return this.audio.currentTime || 0; }
  });

  Object.defineProperty(MusicPlayer.prototype, 'duration', {
    get: function () {
      return isFinite(this.audio.duration) ? this.audio.duration : 0;
    }
  });

  Object.defineProperty(MusicPlayer.prototype, 'trimStart', {
    get: function () { return this._trimStart; }
  });

  Object.defineProperty(MusicPlayer.prototype, 'effectiveEnd', {
    get: function () {
      var dur = this.duration;
      if (this.trimEnd !== null) {
        return dur > 0 ? Math.min(this.trimEnd, dur) : this.trimEnd;
      }
      return dur;
    }
  });

  MusicPlayer.prototype.destroy = function () {
    this._clearTimer();
    this._stopWatchdog();
    this.audio.removeEventListener('ended', this._onEnded);
    try { this.audio.pause(); } catch (err) {}
    try { this.source.disconnect(); } catch (err) {}
    try { this.fadeGain.disconnect(); } catch (err) {}
    try { this.volGain.disconnect(); } catch (err) {}
    if (this.panner) {
      try { this.panner.disconnect(); } catch (err) {}
    }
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
    this.loop = false;
    this.duck = false;
    this._trimStart = 0;
    this.trimEnd = null;
    this.endMode = 'fade';
    this.fadeOut = 3;
    this.curve = 'equalpower';
    this.pan = 0;
    this.panEnd = null;
    this.panTime = 5;
    this.voices = new Set();

    this.volGain = ctx.createGain();
    this.volGain.gain.value = typeof cue.volume === 'number' ? cue.volume : 1;
    this.volGain.connect(sfxIn);

    this.configure({
      loop: !!cue.loop,
      duck: !!cue.duck,
      trimStart: cue.trimStart,
      trimEnd: cue.trimEnd,
      endMode: cue.endMode,
      fadeOut: cue.fadeOut,
      curve: cue.curve,
      pan: cue.pan,
      panEnd: cue.panEnd,
      panTime: cue.panTime
    });

    this._decode(cue.blob);
  }

  SfxPlayer.prototype.configure = function (opts) {
    opts = opts || {};
    if (opts.loop !== undefined) this.loop = !!opts.loop;
    if (opts.duck !== undefined) this.duck = !!opts.duck;
    if (opts.trimStart !== undefined) {
      this._trimStart = (typeof opts.trimStart === 'number' && opts.trimStart > 0) ? opts.trimStart : 0;
    }
    if (opts.trimEnd !== undefined) {
      this.trimEnd = (typeof opts.trimEnd === 'number' && opts.trimEnd > this._trimStart) ? opts.trimEnd : null;
    }
    if (opts.endMode !== undefined) this.endMode = opts.endMode || 'fade';
    if (opts.fadeOut !== undefined && typeof opts.fadeOut === 'number' && opts.fadeOut >= 0) {
      this.fadeOut = opts.fadeOut;
    }
    if (opts.curve !== undefined) this.curve = opts.curve || 'equalpower';
    if (opts.pan !== undefined) this.pan = clampPan(opts.pan);
    if (opts.panEnd !== undefined) {
      this.panEnd = (opts.panEnd === null || opts.panEnd === undefined) ? null : clampPan(opts.panEnd);
    }
    if (opts.panTime !== undefined) {
      this.panTime = (typeof opts.panTime === 'number' && opts.panTime > 0) ? opts.panTime : 5;
    }
  };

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

    var bufDur = (this.buffer && typeof this.buffer.duration === 'number') ? this.buffer.duration : 1;
    var start = Math.max(0, Math.min(this._trimStart, Math.max(0, bufDur - 0.01)));
    var end = this.trimEnd !== null ? Math.max(start + 0.01, Math.min(this.trimEnd, bufDur)) : bufDur;
    var playDur = Math.max(0.01, end - start);

    var voiceGain = ctx.createGain();
    var voicePanner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    var t = ctx.currentTime;
    var fi = (typeof fadeIn === 'number' && fadeIn > 0.01) ? fadeIn : 0;

    if (fi > 0) {
      var fiLen = Math.min(fi, playDur);
      var fiN = Math.max(16, Math.min(512, Math.round(fiLen * 60)));
      voiceGain.gain.setValueCurveAtTime(makeFadeCurve(0, 1, this.curve, fiN), t, fiLen);
    } else {
      voiceGain.gain.setValueAtTime(1, t);
    }

    if (!this.loop && this.endMode === 'fade' && this.fadeOut > 0.05) {
      var fs = t + Math.max(fi, playDur - this.fadeOut);
      var foLen = Math.min(this.fadeOut, (t + playDur) - fs);
      if (foLen > 0.02) {
        var foN = Math.max(16, Math.min(512, Math.round(foLen * 60)));
        voiceGain.gain.setValueCurveAtTime(makeFadeCurve(1, 0, this.curve, foN), fs, foLen);
      }
    }

    if (voicePanner) {
      voicePanner.pan.setValueAtTime(this.pan, t);
      if (this.panEnd !== null && this.panTime > 0.01) {
        var pn = Math.max(16, Math.min(512, Math.round(this.panTime * 60)));
        voicePanner.pan.setValueCurveAtTime(makeFadeCurve(this.pan, this.panEnd, 'scurve', pn), t, this.panTime);
      }
      src.connect(voiceGain);
      voiceGain.connect(voicePanner);
      voicePanner.connect(this.volGain);
    } else {
      src.connect(voiceGain);
      voiceGain.connect(this.volGain);
    }

    var voice = {
      src: src,
      gain: voiceGain,
      panner: voicePanner,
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
      if (voicePanner) {
        try { voicePanner.disconnect(); } catch (err) {}
      }
      if (voice.duckApplied) {
        updateDuck(-1);
      }
      self._notify();
    };

    if (this.loop) {
      src.loop = true;
      src.loopStart = start;
      src.loopEnd = end;
      src.start(t, start);
    } else {
      src.start(t, start, playDur);
    }
    this._notify();
    return true;
  };

  SfxPlayer.prototype.stopAll = function (fadeOut) {
    if (!ctx || this.voices.size === 0) return;
    var dur = (typeof fadeOut === 'number' && fadeOut > 0.01) ? fadeOut : 0.01;
    var stopAt = ctx.currentTime + dur + 0.05;
    var shape = this.curve;
    this.voices.forEach(function (voice) {
      automate(voice.gain.gain, 0, dur, shape);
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

  SfxPlayer.prototype.setPan = function (v) {
    this.pan = clampPan(v);
    this.voices.forEach(function (voice) {
      if (voice.panner) {
        automate(voice.panner.pan, v, 0.05, 'linear');
      }
    });
  };

  SfxPlayer.prototype.destroy = function () {
    this.stopAll(0.05);
    var self = this;
    setTimeout(function () {
      try { self.volGain.disconnect(); } catch (err) {}
    }, 120);
  };

  // ---- Soundcheck Test Signal ----
  function applyTestChannelGains() {
    if (!testSignal.active || !testSignal.gL || !testSignal.gR) return;
    var lv = testSignal.level;
    var side = testSignal.channel === 'alternate' ? testSignal.activeSide : testSignal.channel;
    var lVal = (side === 'left' || side === 'both') ? lv : 0;
    var rVal = (side === 'right' || side === 'both') ? lv : 0;
    automate(testSignal.gL.gain, lVal, 0.03, 'linear');
    automate(testSignal.gR.gain, rVal, 0.03, 'linear');
  }

  function clearTestAltTimer() {
    if (testSignal.altTimer !== null) {
      clearInterval(testSignal.altTimer);
      testSignal.altTimer = null;
    }
  }

  function startTestAltTimer() {
    clearTestAltTimer();
    if (testSignal.channel !== 'alternate') return;
    testSignal.activeSide = 'left';
    applyTestChannelGains();
    testSignal.altTimer = setInterval(function () {
      if (!testSignal.active) {
        clearTestAltTimer();
        return;
      }
      testSignal.activeSide = testSignal.activeSide === 'left' ? 'right' : 'left';
      applyTestChannelGains();
    }, 1000);
  }

  function teardownTestNodes(fadeSec) {
    clearTestAltTimer();
    var src = testSignal.source;
    var gL = testSignal.gL;
    var gR = testSignal.gR;
    var merger = testSignal.merger;
    testSignal.source = null;
    testSignal.gL = null;
    testSignal.gR = null;
    testSignal.merger = null;
    testSignal.active = false;

    if (!src) return;
    var dur = fadeSec || 0.05;
    if (gL) automate(gL.gain, 0, dur, 'linear');
    if (gR) automate(gR.gain, 0, dur, 'linear');
    setTimeout(function () {
      try { src.stop(); } catch (err) {}
      try { src.disconnect(); } catch (err) {}
      if (gL) { try { gL.disconnect(); } catch (err) {} }
      if (gR) { try { gR.disconnect(); } catch (err) {} }
      if (merger) { try { merger.disconnect(); } catch (err) {} }
    }, Math.ceil((dur + 0.03) * 1000));
  }

  function startTestSignal(opts) {
    if (!ctx) return;
    opts = opts || {};
    var nextType = opts.type || testSignal.type || 'pink';
    var nextChannel = opts.channel || testSignal.channel || 'left';
    var nextLevel = typeof opts.level === 'number' ? Math.max(0, Math.min(1, opts.level)) : testSignal.level;

    if (testSignal.active && nextType === testSignal.type) {
      updateTestSignal({ channel: nextChannel, level: nextLevel });
      return;
    }

    teardownTestNodes(0.02);

    testSignal.type = nextType;
    testSignal.channel = nextChannel;
    testSignal.level = nextLevel;
    testSignal.activeSide = nextChannel === 'right' ? 'right' : 'left';

    var gL = ctx.createGain();
    var gR = ctx.createGain();
    gL.gain.value = 0;
    gR.gain.value = 0;
    var merger = ctx.createChannelMerger(2);
    var src;

    if (nextType === 'tone') {
      src = ctx.createOscillator();
      src.type = 'sine';
      src.frequency.value = 1000;
    } else {
      if (!testSignal.pinkBuffer) {
        testSignal.pinkBuffer = createPinkNoiseBuffer(ctx);
      }
      src = ctx.createBufferSource();
      src.buffer = testSignal.pinkBuffer;
      src.loop = true;
    }

    src.connect(gL);
    src.connect(gR);
    gL.connect(merger, 0, 0);
    gR.connect(merger, 0, 1);
    merger.connect(ctx.destination);
    src.start();

    testSignal.source = src;
    testSignal.gL = gL;
    testSignal.gR = gR;
    testSignal.merger = merger;
    testSignal.active = true;

    applyTestChannelGains();
    if (nextChannel === 'alternate') {
      startTestAltTimer();
    }
  }

  function updateTestSignal(partial) {
    if (!partial) return;
    var prevType = testSignal.type;
    var prevChannel = testSignal.channel;
    if (partial.type !== undefined) testSignal.type = partial.type;
    if (partial.channel !== undefined) testSignal.channel = partial.channel;
    if (typeof partial.level === 'number') {
      testSignal.level = Math.max(0, Math.min(1, partial.level));
    }

    if (!testSignal.active) return;

    if (partial.type !== undefined && partial.type !== prevType) {
      startTestSignal({
        type: testSignal.type,
        channel: testSignal.channel,
        level: testSignal.level
      });
      return;
    }

    if (partial.channel !== undefined && partial.channel !== prevChannel) {
      if (testSignal.channel === 'alternate') {
        startTestAltTimer();
      } else {
        clearTestAltTimer();
        testSignal.activeSide = testSignal.channel === 'right' ? 'right' : 'left';
        applyTestChannelGains();
      }
      return;
    }

    applyTestChannelGains();
  }

  function stopTestSignal() {
    if (!testSignal.active) return;
    teardownTestNodes(0.05);
  }

  function isTestSignalActive() {
    return !!testSignal.active;
  }

  function getTestSignalState() {
    return {
      active: !!testSignal.active,
      type: testSignal.type,
      channel: testSignal.channel,
      level: testSignal.level,
      activeSide: testSignal.channel === 'alternate' ? testSignal.activeSide : testSignal.channel
    };
  }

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

  function hardCutOthers(activeId) {
    musicPlayers.forEach(function (player, id) {
      if (id === activeId) return;
      if (player.state === 'playing' || player.state === 'fadingIn' || player.state === 'pausing' || player.state === 'stopping') {
        player.stop(0.02);
      }
    });
    sfxPlayers.forEach(function (player, id) {
      if (id === activeId) return;
      if (player.voices.size > 0) {
        player.stopAll(0.02);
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
      muffle.frequency.cancelScheduledValues(0);
      muffle.frequency.setValueAtTime(curFreq, t);
      muffle.frequency.exponentialRampToValueAtTime(next ? 700 : 20000, t + dur);
    } else if (name === 'reverb') {
      automate(reverbWet.gain, next ? 0.6 : 0, dur, 'scurve');
    } else if (name === 'echo') {
      automate(echoWet.gain, next ? 0.5 : 0, dur, 'scurve');
    }

    if (onFxStateCb) onFxStateCb(Object.assign({}, fxState));
    return next;
  }

  function getFxState() {
    return Object.assign({}, fxState);
  }

  function resetFx() {
    fxState.muffle = false;
    fxState.reverb = false;
    fxState.echo = false;
    if (ctx) {
      var t = ctx.currentTime;
      var curFreq = Math.max(20, muffle.frequency.value);
      muffle.frequency.cancelScheduledValues(0);
      muffle.frequency.setValueAtTime(curFreq, t);
      muffle.frequency.exponentialRampToValueAtTime(20000, t + 0.05);
      automate(reverbWet.gain, 0, 0.05, 'linear');
      automate(echoWet.gain, 0, 0.05, 'linear');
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

  function setMaster(v) {
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
  }

  function setDuckLevel(v) {
    duckLevel = v;
    if (ctx && duckCount > 0) {
      automate(duckGain.gain, duckLevel, 0.15, 'scurve');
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
    stopTestSignal();
  }

  function clearAllPlayers() {
    musicPlayers.forEach(function (mp) { mp.destroy(); });
    musicPlayers.clear();
    sfxPlayers.forEach(function (sp) { sp.destroy(); });
    sfxPlayers.clear();
    duckCount = 0;
    if (ctx && duckGain) automate(duckGain.gain, 1, 0.1, 'linear');
  }

  function getAllStates() {
    var music = {};
    musicPlayers.forEach(function (mp, id) {
      music[id] = {
        state: mp.state,
        currentTime: mp.currentTime,
        duration: mp.duration,
        trimStart: mp.trimStart,
        effectiveEnd: mp.effectiveEnd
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
      duckCount: duckCount,
      testSignal: getTestSignalState()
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
    hardCutOthers: hardCutOthers,
    toggleFx: toggleFx,
    getFxState: getFxState,
    resetFx: resetFx,
    isAnythingPlaying: isAnythingPlaying,
    setMaster: setMaster,
    setDuckLevel: setDuckLevel,
    panic: panic,
    clearAllPlayers: clearAllPlayers,
    getAllStates: getAllStates,
    makeFadeCurve: makeFadeCurve,
    startTestSignal: startTestSignal,
    updateTestSignal: updateTestSignal,
    stopTestSignal: stopTestSignal,
    isTestSignalActive: isTestSignalActive,
    getTestSignalState: getTestSignalState
  };
})();
