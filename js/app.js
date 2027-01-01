(function () {
  'use strict';

  var DEFAULT_SETTINGS = {
    showName: 'My Show',
    masterVolume: 1,
    fadeIn: 3,
    fadeOut: 3,
    fadeCurve: 'equalpower',
    fxFade: 1,
    autoCrossfade: true,
    duckLevel: 0.35,
    showMode: false,
    view: 'deck',
    fx: {
      muffle: { key: null },
      reverb: { key: null },
      echo: { key: null }
    }
  };

  var state = {
    currentShowId: null,
    currentShow: null,
    shows: [],
    settings: cloneSettings(DEFAULT_SETTINGS),
    cues: [],
    lastMusicId: null,
    standbyId: null,
    nowId: null,
    firedIds: new Set(),
    engineStarted: false,
    fxState: { muffle: false, reverb: false, echo: false }
  };

  var settingsSaveTimer = null;
  var cueSaveTimers = new Map();
  var pendingSaves = 0;
  var rafId = null;

  var peakQueue = [];
  var peakBusy = false;

  function cloneSettings(src) {
    src = src || {};
    var curve = (src.fadeCurve === 'scurve' || src.fadeCurve === 'linear' || src.fadeCurve === 'equalpower')
      ? src.fadeCurve : DEFAULT_SETTINGS.fadeCurve;
    var view = src.view === 'go' ? 'go' : 'deck';
    return {
      showName: typeof src.showName === 'string' ? src.showName : DEFAULT_SETTINGS.showName,
      masterVolume: typeof src.masterVolume === 'number' ? src.masterVolume : DEFAULT_SETTINGS.masterVolume,
      fadeIn: typeof src.fadeIn === 'number' ? src.fadeIn : DEFAULT_SETTINGS.fadeIn,
      fadeOut: typeof src.fadeOut === 'number' ? src.fadeOut : DEFAULT_SETTINGS.fadeOut,
      fadeCurve: curve,
      fxFade: typeof src.fxFade === 'number' ? src.fxFade : DEFAULT_SETTINGS.fxFade,
      autoCrossfade: typeof src.autoCrossfade === 'boolean' ? src.autoCrossfade : DEFAULT_SETTINGS.autoCrossfade,
      duckLevel: typeof src.duckLevel === 'number' ? src.duckLevel : DEFAULT_SETTINGS.duckLevel,
      showMode: typeof src.showMode === 'boolean' ? src.showMode : DEFAULT_SETTINGS.showMode,
      view: view,
      fx: {
        muffle: { key: (src.fx && src.fx.muffle && src.fx.muffle.key) || null },
        reverb: { key: (src.fx && src.fx.reverb && src.fx.reverb.key) || null },
        echo: { key: (src.fx && src.fx.echo && src.fx.echo.key) || null }
      }
    };
  }

  function normalizeCue(c) {
    c = c || {};
    return Object.assign({}, c, {
      fileName: c.fileName || '',
      key: c.key || null,
      volume: typeof c.volume === 'number' ? c.volume : 1,
      fadeIn: (c.fadeIn !== null && c.fadeIn !== undefined) ? c.fadeIn : null,
      fadeOut: (c.fadeOut !== null && c.fadeOut !== undefined) ? c.fadeOut : null,
      loop: !!c.loop,
      mode: c.mode || 'oneshot',
      duck: !!c.duck,
      order: typeof c.order === 'number' ? c.order : 0,
      trimStart: (typeof c.trimStart === 'number' && c.trimStart > 0) ? c.trimStart : 0,
      trimEnd: (typeof c.trimEnd === 'number' && c.trimEnd > 0) ? c.trimEnd : null,
      endMode: c.endMode === 'cut' ? 'cut' : 'fade',
      curve: (c.curve === 'equalpower' || c.curve === 'scurve' || c.curve === 'linear') ? c.curve : null,
      transition: (c.transition === 'crossfade' || c.transition === 'hardcut' || c.transition === 'layer') ? c.transition : null,
      pan: (typeof c.pan === 'number' && isFinite(c.pan)) ? Math.max(-1, Math.min(1, c.pan)) : 0,
      panEnd: (typeof c.panEnd === 'number' && isFinite(c.panEnd)) ? Math.max(-1, Math.min(1, c.panEnd)) : null,
      panTime: (typeof c.panTime === 'number' && c.panTime > 0) ? c.panTime : 5,
      scene: typeof c.scene === 'string' ? c.scene : '',
      triggerIn: typeof c.triggerIn === 'string' ? c.triggerIn : '',
      triggerOut: typeof c.triggerOut === 'string' ? c.triggerOut : '',
      notes: typeof c.notes === 'string' ? c.notes : '',
      color: typeof c.color === 'string' ? c.color : '',
      inSequence: c.inSequence !== false,
      seq: (typeof c.seq === 'number' && isFinite(c.seq)) ? c.seq : null,
      peaks: Array.isArray(c.peaks) ? c.peaks : null,
      duration: (typeof c.duration === 'number' && isFinite(c.duration)) ? c.duration : null
    });
  }

  function makeId() {
    if (window.CueStorage && typeof window.CueStorage.makeId === 'function') {
      return window.CueStorage.makeId();
    }
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function stripExtension(fileName) {
    var idx = fileName.lastIndexOf('.');
    return idx > 0 ? fileName.slice(0, idx) : fileName;
  }

  function getCue(id) {
    for (var i = 0; i < state.cues.length; i++) {
      if (state.cues[i].id === id) return state.cues[i];
    }
    return null;
  }

  function getSequence() {
    return state.cues
      .filter(function (c) { return c.inSequence !== false; })
      .sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); });
  }

  function getEffectiveFadeIn(cue) {
    if (cue.type === 'music') {
      return (cue.fadeIn !== null && cue.fadeIn !== undefined) ? cue.fadeIn : state.settings.fadeIn;
    }
    return (cue.fadeIn !== null && cue.fadeIn !== undefined) ? cue.fadeIn : 0;
  }

  function getEffectiveFadeOut(cue) {
    return (cue.fadeOut !== null && cue.fadeOut !== undefined) ? cue.fadeOut : state.settings.fadeOut;
  }

  function getEffectiveCurve(cue) {
    return cue.curve || state.settings.fadeCurve || 'equalpower';
  }

  function getEffectiveTransition(cue) {
    if (cue.transition) return cue.transition;
    if (cue.type === 'music') {
      return state.settings.autoCrossfade ? 'crossfade' : 'layer';
    }
    return 'layer';
  }

  function buildPlayerOpts(cue) {
    return {
      loop: !!cue.loop,
      duck: !!cue.duck,
      trimStart: cue.trimStart || 0,
      trimEnd: cue.trimEnd,
      endMode: cue.endMode || 'fade',
      fadeOut: getEffectiveFadeOut(cue),
      curve: getEffectiveCurve(cue),
      pan: cue.pan || 0,
      panEnd: cue.panEnd,
      panTime: cue.panTime || 5
    };
  }

  function reconfigureAllPlayers() {
    if (!state.engineStarted) return;
    state.cues.forEach(function (cue) {
      var p = cue.type === 'music'
        ? window.AudioEngine.getMusicPlayer(cue.id)
        : window.AudioEngine.getSfxPlayer(cue.id);
      if (p && typeof p.configure === 'function') {
        p.configure(buildPlayerOpts(cue));
      }
    });
  }

  function trackSave(promise) {
    pendingSaves++;
    window.UI.setSaveStatus('saving');
    return promise.then(function (res) {
      pendingSaves = Math.max(0, pendingSaves - 1);
      if (pendingSaves === 0 && !settingsSaveTimer && cueSaveTimers.size === 0) {
        window.UI.setSaveStatus('saved');
      }
      return res;
    }).catch(function (err) {
      pendingSaves = Math.max(0, pendingSaves - 1);
      console.error('Save failed:', err);
      window.UI.setSaveStatus('error');
      throw err;
    });
  }

  function writeSettingsNow() {
    if (!state.currentShow) return Promise.resolve();
    state.currentShow.settings = cloneSettings(state.settings);
    state.currentShow.updatedAt = Date.now();
    return trackSave(window.CueStorage.putShow(state.currentShow)).catch(function () {});
  }

  function saveSettings(debounce) {
    if (settingsSaveTimer) {
      clearTimeout(settingsSaveTimer);
      settingsSaveTimer = null;
    }
    if (!state.currentShow) return;
    if (debounce) {
      window.UI.setSaveStatus('saving');
      settingsSaveTimer = setTimeout(function () {
        settingsSaveTimer = null;
        writeSettingsNow();
      }, 300);
    } else {
      writeSettingsNow();
    }
  }

  function saveCue(cue, debounce) {
    if (!cue) return Promise.resolve();
    if (!cue.showId) cue.showId = state.currentShowId;

    if (cueSaveTimers.has(cue.id)) {
      clearTimeout(cueSaveTimers.get(cue.id));
      cueSaveTimers.delete(cue.id);
    }
    if (debounce) {
      window.UI.setSaveStatus('saving');
      var timer = setTimeout(function () {
        cueSaveTimers.delete(cue.id);
        trackSave(window.CueStorage.putCue(cue)).catch(function () {});
      }, 300);
      cueSaveTimers.set(cue.id, timer);
      return Promise.resolve();
    } else {
      return trackSave(window.CueStorage.putCue(cue)).catch(function () {});
    }
  }

  function flushPendingSaves() {
    var promises = [];
    if (settingsSaveTimer) {
      clearTimeout(settingsSaveTimer);
      settingsSaveTimer = null;
      promises.push(writeSettingsNow());
    }
    cueSaveTimers.forEach(function (timer, cueId) {
      clearTimeout(timer);
      var cue = getCue(cueId);
      if (cue) {
        if (!cue.showId) cue.showId = state.currentShowId;
        promises.push(trackSave(window.CueStorage.putCue(cue)).catch(function () {}));
      }
    });
    cueSaveTimers.clear();
    return Promise.all(promises);
  }

  // Sequential background waveform peak queue
  function enqueuePeaks(cue) {
    if (!cue || !cue.blob || !window.Waveform) return;
    if (Array.isArray(cue.peaks)) return;
    if (peakQueue.some(function (q) { return q.id === cue.id; })) return;
    peakQueue.push(cue);
    processNextPeak();
  }

  function processNextPeak() {
    if (peakBusy || peakQueue.length === 0) return;
    peakBusy = true;
    var cue = peakQueue.shift();
    if (Array.isArray(cue.peaks)) {
      peakBusy = false;
      processNextPeak();
      return;
    }
    window.Waveform.computePeaks(cue.blob, 600).then(function (res) {
      cue.peaks = res.peaks;
      cue.duration = res.duration;
      saveCue(cue, false);
      window.UI.updateWaveform(cue);
    }).catch(function (err) {
      console.warn('Waveform analysis failed for', cue.name, err);
      cue.peaks = [];
      saveCue(cue, false);
      window.UI.updateWaveform(cue);
    }).then(function () {
      peakBusy = false;
      processNextPeak();
    });
  }

  function refreshShows() {
    return window.CueStorage.listShows().then(function (list) {
      state.shows = list;
      window.UI.renderLibrary(state.shows, state.currentShowId);
      window.UI.renderStartShows(state.shows, state.currentShowId);
      return list;
    });
  }

  function loadShowData(id) {
    return Promise.all([
      window.CueStorage.getShow(id),
      window.CueStorage.getCuesForShow(id)
    ]).then(function (results) {
      var show = results[0];
      var rawCues = results[1] || [];
      if (!show) {
        throw new Error('Show not found');
      }
      state.currentShowId = show.id;
      state.currentShow = show;
      state.settings = cloneSettings(show.settings || {});
      state.settings.showName = show.name;

      var normalized = rawCues.map(function (c) {
        var nc = normalizeCue(c);
        nc.showId = show.id;
        return nc;
      });

      var missingSeq = normalized.some(function (c) { return c.seq === null; });
      var seqSaves = [];
      if (missingSeq) {
        var music = normalized.filter(function (c) { return c.type === 'music'; }).sort(function (a, b) { return a.order - b.order; });
        var sfx = normalized.filter(function (c) { return c.type !== 'music'; }).sort(function (a, b) { return a.order - b.order; });
        music.concat(sfx).forEach(function (c, idx) {
          c.seq = idx;
          seqSaves.push(window.CueStorage.putCue(c).catch(function () {}));
        });
      }

      state.cues = normalized;
      state.lastMusicId = null;
      state.nowId = null;
      state.firedIds = new Set();
      peakQueue = [];

      var seq = getSequence();
      state.standbyId = seq.length > 0 ? seq[0].id : null;

      show.lastOpenedAt = Date.now();
      return Promise.all([
        window.CueStorage.putShow(show),
        window.CueStorage.setMeta('lastShowId', show.id)
      ].concat(seqSaves)).then(function () {
        state.cues.forEach(enqueuePeaks);
        return show;
      });
    });
  }

  function createShow(name, opts) {
    opts = opts || {};
    var shouldOpen = opts.open !== false;
    var now = Date.now();
    var settings = cloneSettings(DEFAULT_SETTINGS);
    settings.showName = name;
    var show = {
      id: makeId(),
      name: name,
      settings: settings,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now
    };
    return trackSave(window.CueStorage.putShow(show)).then(function () {
      if (shouldOpen) {
        return openShow(show.id, { skipConfirm: opts.skipConfirm });
      }
      return refreshShows().then(function () { return show; });
    });
  }

  function openShow(id, opts) {
    opts = opts || {};
    if (id === state.currentShowId && !opts.force) {
      window.UI.closeModals();
      return Promise.resolve(state.currentShow);
    }

    var target = null;
    for (var i = 0; i < state.shows.length; i++) {
      if (state.shows[i].id === id) { target = state.shows[i]; break; }
    }
    var targetName = (target && target.name) || 'show';

    if (!opts.skipConfirm && window.AudioEngine.isAnythingPlaying()) {
      var ok = window.confirm('Stop all sound and open "' + targetName + '"?');
      if (!ok) return Promise.resolve(null);
    }

    if (window.Keyboard.isCapturing()) {
      window.Keyboard.cancelCapture();
      window.UI.setListening(null);
    }

    return flushPendingSaves().then(function () {
      if (state.engineStarted) {
        window.AudioEngine.clearAllPlayers();
        window.AudioEngine.resetFx();
      }
      return loadShowData(id);
    }).then(function (show) {
      if (state.engineStarted) {
        window.AudioEngine.setMaster(state.settings.masterVolume);
        window.AudioEngine.setDuckLevel(state.settings.duckLevel);
        state.cues.forEach(function (cue) {
          addConfiguredPlayer(cue);
        });
      }
      return refreshShows().then(function () {
        window.UI.render(state);
        window.UI.updateNowPlaying(null);
        window.UI.closeModals();
        window.UI.toast('Opened "' + show.name + '"');
        return show;
      });
    });
  }

  function addConfiguredPlayer(cue) {
    var p = window.AudioEngine.addCue(cue);
    if (p && typeof p.configure === 'function') {
      p.configure(buildPlayerOpts(cue));
    }
    return p;
  }

  function promptNewShow() {
    window.UI.promptName('New Show', '').then(function (name) {
      if (!name) return;
      createShow(name, { open: true }).catch(function (err) {
        console.error('Failed to create show:', err);
        window.UI.toast('Failed to create show', 'error');
      });
    });
  }

  function saveAsNewShow() {
    if (!state.currentShow) return Promise.resolve(null);
    var defaultName = state.currentShow.name + ' copy';
    return window.UI.promptName('Save As New Show', defaultName).then(function (name) {
      if (!name) return null;
      if (window.AudioEngine.isAnythingPlaying()) {
        var ok = window.confirm('Stop all sound and switch to "' + name + '"?');
        if (!ok) return null;
      }
      return flushPendingSaves().then(function () {
        return window.CueStorage.duplicateShow(state.currentShowId, name);
      }).then(function (newShow) {
        return openShow(newShow.id, { skipConfirm: true });
      });
    }).catch(function (err) {
      console.error('Save As failed:', err);
      window.UI.toast('Failed to save copy', 'error');
    });
  }

  function renameShow(id) {
    window.CueStorage.getShow(id).then(function (show) {
      if (!show) return;
      return window.UI.promptName('Rename Show', show.name).then(function (newName) {
        if (!newName || newName === show.name) return;
        show.name = newName;
        if (!show.settings) show.settings = cloneSettings(DEFAULT_SETTINGS);
        show.settings.showName = newName;
        show.updatedAt = Date.now();
        return trackSave(window.CueStorage.putShow(show)).then(function () {
          if (id === state.currentShowId) {
            state.currentShow.name = newName;
            state.settings.showName = newName;
            window.UI.render(state);
          }
          return refreshShows();
        }).then(function () {
          window.UI.toast('Renamed to "' + newName + '"');
        });
      });
    }).catch(function (err) {
      console.error('Rename failed:', err);
      window.UI.toast('Failed to rename show', 'error');
    });
  }

  function duplicateShowFromLibrary(id) {
    window.CueStorage.getShow(id).then(function (show) {
      if (!show) return;
      return window.UI.promptName('Duplicate Show', show.name + ' copy').then(function (newName) {
        if (!newName) return;
        return flushPendingSaves().then(function () {
          return window.CueStorage.duplicateShow(id, newName);
        }).then(function () {
          return refreshShows();
        }).then(function () {
          window.UI.toast('Duplicated as "' + newName + '"');
        });
      });
    }).catch(function (err) {
      console.error('Duplicate failed:', err);
      window.UI.toast('Failed to duplicate show', 'error');
    });
  }

  function deleteShow(id) {
    window.CueStorage.getShow(id).then(function (show) {
      if (!show) return;
      var ok = window.confirm('Delete show "' + show.name + '" and all its cues? This cannot be undone.');
      if (!ok) return;

      var wasCurrent = (id === state.currentShowId);
      if (wasCurrent) {
        if (settingsSaveTimer) { clearTimeout(settingsSaveTimer); settingsSaveTimer = null; }
        cueSaveTimers.forEach(function (timer) { clearTimeout(timer); });
        cueSaveTimers.clear();
        if (state.engineStarted) {
          window.AudioEngine.clearAllPlayers();
          window.AudioEngine.resetFx();
        }
      }

      return window.CueStorage.deleteShow(id).then(function () {
        return refreshShows();
      }).then(function (remaining) {
        if (wasCurrent) {
          if (remaining.length > 0) {
            return openShow(remaining[0].id, { skipConfirm: true, force: true });
          } else {
            return createShow('My Show', { open: true, skipConfirm: true });
          }
        }
        window.UI.toast('Deleted "' + show.name + '"');
      });
    }).catch(function (err) {
      console.error('Delete show failed:', err);
      window.UI.toast('Failed to delete show', 'error');
    });
  }

  function exportShow(id) {
    var prep = (id === state.currentShowId) ? flushPendingSaves() : Promise.resolve();
    return prep.then(function () {
      return Promise.all([
        window.CueStorage.getShow(id),
        window.CueStorage.getCuesForShow(id)
      ]);
    }).then(function (results) {
      var show = results[0];
      var cues = results[1] || [];
      if (!show) {
        window.UI.toast('Show not found', 'error');
        return;
      }
      var blob = window.ShowFile.buildShowFile(show, cues);
      window.ShowFile.downloadBlob(blob, show.name + '.cuedeck');
      window.UI.toast('Exported "' + show.name + '.cuedeck"');
    }).catch(function (err) {
      console.error('Export failed:', err);
      window.UI.toast('Export failed', 'error');
    });
  }

  function importShowFile(file) {
    if (!file) return Promise.resolve();
    return window.ShowFile.parseShowFile(file).then(function (parsed) {
      return window.CueStorage.listShows().then(function (existingShows) {
        var name = parsed.show.name || 'Imported Show';
        var taken = existingShows.some(function (s) { return s.name === name; });
        if (taken) name = name + ' (imported)';

        var now = Date.now();
        var showId = makeId();
        var settings = cloneSettings(parsed.show.settings || {});
        settings.showName = name;

        var show = {
          id: showId,
          name: name,
          settings: settings,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now
        };

        return window.CueStorage.putShow(show).then(function () {
          return Promise.all(parsed.cues.map(function (c, idx) {
            var cue = normalizeCue(Object.assign({}, c, {
              id: makeId(),
              showId: showId,
              order: typeof c.order === 'number' ? c.order : idx,
              seq: (typeof c.seq === 'number' && isFinite(c.seq)) ? c.seq : idx
            }));
            return window.CueStorage.putCue(cue);
          }));
        }).then(function () {
          return refreshShows();
        }).then(function () {
          window.UI.openLibrary();
          window.UI.toast('Imported "' + name + '" — click to open');
        });
      });
    }).catch(function (err) {
      console.error('Import failed:', err);
      window.UI.toast('Could not import file: ' + (err.message || 'Invalid format'), 'error');
    });
  }

  function openLibrary() {
    refreshShows().then(function () {
      window.UI.openLibrary();
    });
  }

  function openSoundcheck() {
    return startEngine().then(function () {
      window.UI.openSoundcheck();
    });
  }

  function startEngine() {
    if (state.engineStarted) {
      return window.AudioEngine.init({});
    }
    return window.AudioEngine.init({
      masterVolume: state.settings.masterVolume,
      duckLevel: state.settings.duckLevel,
      onMusicState: function (id, nextState) {
        window.UI.updateMusicState(id, nextState);
      },
      onSfxState: function (id, info) {
        window.UI.updateSfxState(id, info);
      },
      onFxState: function (fxState) {
        state.fxState = fxState;
        window.UI.updateFxState(fxState);
      },
      onEngineState: function (ctxState) {
        window.UI.setEngineStatus(ctxState);
      }
    }).then(function () {
      state.engineStarted = true;
      window.UI.hideStartOverlay();
      state.cues.forEach(function (cue) {
        addConfiguredPlayer(cue);
      });
      window.UI.render(state);
      startProgressLoop();
    }).catch(function (err) {
      console.error('Failed to start audio engine:', err);
      window.UI.toast('Could not start audio engine', 'error');
    });
  }

  function advanceStandbyIfMatches(id) {
    if (id !== state.standbyId) return;
    var seq = getSequence();
    for (var i = 0; i < seq.length; i++) {
      if (seq[i].id === id) {
        state.standbyId = (i + 1 < seq.length) ? seq[i + 1].id : null;
        return;
      }
    }
  }

  function applyTransition(cue, isStarting) {
    if (!isStarting) return;
    var tr = getEffectiveTransition(cue);
    if (tr === 'crossfade') {
      window.AudioEngine.crossfadeOthers(cue.id, function (otherId) {
        var other = getCue(otherId);
        return other ? getEffectiveFadeOut(other) : state.settings.fadeOut;
      });
    }
  }

  function prepareHardCutIfNeeded(cue) {
    if (getEffectiveTransition(cue) === 'hardcut') {
      window.AudioEngine.hardCutOthers(cue.id);
    }
  }

  // GO-style start (never pauses an already-playing cue)
  function startCue(id) {
    var cue = getCue(id);
    if (!cue) return Promise.resolve();
    if (!state.engineStarted) {
      return startEngine().then(function () { return startCue(id); });
    }

    if (cue.type === 'music') {
      var mp = window.AudioEngine.getMusicPlayer(id);
      if (!mp) return Promise.resolve();
      state.lastMusicId = id;
      var fi = getEffectiveFadeIn(cue);
      if (mp.state === 'stopped' || mp.state === 'stopping') {
        prepareHardCutIfNeeded(cue);
        mp.play(fi);
        applyTransition(cue, true);
      } else if (mp.state === 'paused' || mp.state === 'pausing') {
        prepareHardCutIfNeeded(cue);
        mp.resume(fi);
        applyTransition(cue, true);
      }
    } else {
      var sp = window.AudioEngine.getSfxPlayer(id);
      if (!sp) return Promise.resolve();
      if (sp.loading) {
        window.UI.toast('Still loading "' + cue.name + '"…', 'warn');
        return Promise.resolve();
      }
      if (sp.error) {
        window.UI.toast('Cannot play "' + cue.name + '": ' + sp.error, 'error');
        return Promise.resolve();
      }
      if (cue.mode === 'oneshot' || sp.voices.size === 0) {
        prepareHardCutIfNeeded(cue);
        sp.trigger(getEffectiveFadeIn(cue));
        applyTransition(cue, true);
      }
    }

    state.nowId = id;
    state.firedIds.add(id);
    window.UI.flashCue(id);
    window.UI.renderGo(state);
    return Promise.resolve();
  }

  // Hotkey / card Play button toggle behaviour
  function triggerCue(id) {
    var cue = getCue(id);
    if (!cue) return;
    if (!state.engineStarted) {
      startEngine().then(function () { triggerCue(id); });
      return;
    }

    if (cue.type === 'music') {
      var mp = window.AudioEngine.getMusicPlayer(id);
      if (!mp) return;
      state.lastMusicId = id;
      var fi = getEffectiveFadeIn(cue);
      var fo = getEffectiveFadeOut(cue);
      var willStart = (mp.state === 'stopped' || mp.state === 'stopping' || mp.state === 'paused' || mp.state === 'pausing');
      if (willStart) {
        prepareHardCutIfNeeded(cue);
      }
      var action = mp.toggle(fi, fo);
      if (action === 'play' || action === 'resume') {
        applyTransition(cue, true);
        state.nowId = id;
        state.firedIds.add(id);
        advanceStandbyIfMatches(id);
      }
      window.UI.flashCue(id);
      window.UI.renderGo(state);
    } else {
      var sp = window.AudioEngine.getSfxPlayer(id);
      if (!sp) return;
      if (sp.loading) {
        window.UI.toast('Still loading "' + cue.name + '"…', 'warn');
        return;
      }
      if (sp.error) {
        window.UI.toast('Cannot play "' + cue.name + '": ' + sp.error, 'error');
        return;
      }
      var sfi = getEffectiveFadeIn(cue);
      var sfo = getEffectiveFadeOut(cue);
      if (cue.mode === 'toggle' && sp.voices.size > 0) {
        sp.stopAll(sfo);
      } else {
        prepareHardCutIfNeeded(cue);
        sp.trigger(sfi);
        applyTransition(cue, true);
        state.nowId = id;
        state.firedIds.add(id);
        advanceStandbyIfMatches(id);
      }
      window.UI.flashCue(id);
      window.UI.renderGo(state);
    }
  }

  function go() {
    if (!state.standbyId) {
      window.UI.toast('End of sequence', 'warn');
      return Promise.resolve();
    }
    var targetId = state.standbyId;
    var seq = getSequence();
    var nextId = null;
    for (var i = 0; i < seq.length; i++) {
      if (seq[i].id === targetId) {
        nextId = (i + 1 < seq.length) ? seq[i + 1].id : null;
        break;
      }
    }
    state.standbyId = nextId;
    return startCue(targetId);
  }

  function standbyNext() {
    var seq = getSequence();
    if (seq.length === 0) return;
    if (!state.standbyId) {
      state.standbyId = seq[0].id;
    } else {
      for (var i = 0; i < seq.length; i++) {
        if (seq[i].id === state.standbyId) {
          state.standbyId = seq[Math.min(seq.length - 1, i + 1)].id;
          break;
        }
      }
    }
    window.UI.renderGo(state);
  }

  function standbyPrev() {
    var seq = getSequence();
    if (seq.length === 0) return;
    if (!state.standbyId) {
      state.standbyId = seq[seq.length - 1].id;
    } else {
      for (var i = 0; i < seq.length; i++) {
        if (seq[i].id === state.standbyId) {
          state.standbyId = seq[Math.max(0, i - 1)].id;
          break;
        }
      }
    }
    window.UI.renderGo(state);
  }

  function setStandby(id) {
    if (!getCue(id)) return;
    state.standbyId = id;
    window.UI.renderGo(state);
  }

  function resetSequence() {
    var seq = getSequence();
    state.standbyId = seq.length > 0 ? seq[0].id : null;
    state.firedIds = new Set();
    state.nowId = null;
    window.UI.renderGo(state);
    window.UI.toast('GO sequence reset');
  }

  function stopCue(id) {
    var cue = getCue(id);
    if (!cue || !state.engineStarted) return;
    var fo = getEffectiveFadeOut(cue);
    if (cue.type === 'music') {
      var mp = window.AudioEngine.getMusicPlayer(id);
      if (mp) mp.stop(fo);
    } else {
      var sp = window.AudioEngine.getSfxPlayer(id);
      if (sp) sp.stopAll(fo);
    }
    window.UI.flashCue(id);
  }

  function toggleFx(name) {
    if (!state.engineStarted) {
      startEngine().then(function () { toggleFx(name); });
      return;
    }
    window.AudioEngine.toggleFx(name, state.settings.fxFade);
    window.UI.flashFx(name);
  }

  function handleSpace() {
    var musicCues = state.cues.filter(function (c) { return c.type === 'music'; });
    if (musicCues.length === 0) return;
    var targetId = state.lastMusicId && getCue(state.lastMusicId) ? state.lastMusicId : musicCues[0].id;
    triggerCue(targetId);
  }

  function handlePanic(isHard) {
    if (!state.engineStarted) return;
    var fade = isHard ? 0.05 : state.settings.fadeOut;
    window.AudioEngine.panic(fade);
    window.UI.toast(isHard ? 'Hard stop!' : ('Fading out all (' + fade + 's)'), isHard ? 'error' : 'warn');
  }

  function handleKey(code, shiftKey) {
    for (var i = 0; i < state.cues.length; i++) {
      var cue = state.cues[i];
      if (cue.key === code) {
        if (shiftKey) stopCue(cue.id);
        else triggerCue(cue.id);
        return true;
      }
    }
    var fxNames = Object.keys(state.settings.fx);
    for (var j = 0; j < fxNames.length; j++) {
      var name = fxNames[j];
      if (state.settings.fx[name].key === code) {
        toggleFx(name);
        return true;
      }
    }
    return false;
  }

  function findKeyOwner(code, excludeType, excludeId) {
    for (var i = 0; i < state.cues.length; i++) {
      var c = state.cues[i];
      if (c.key === code && !(excludeType === 'cue' && excludeId === c.id)) {
        return { type: 'cue', id: c.id, label: c.name };
      }
    }
    var fxNames = Object.keys(state.settings.fx);
    for (var j = 0; j < fxNames.length; j++) {
      var name = fxNames[j];
      if (state.settings.fx[name].key === code && !(excludeType === 'fx' && excludeId === name)) {
        return { type: 'fx', id: name, label: name.charAt(0).toUpperCase() + name.slice(1) + ' FX' };
      }
    }
    return null;
  }

  function clearKeyOwner(owner) {
    if (owner.type === 'cue') {
      var c = getCue(owner.id);
      if (c) { c.key = null; saveCue(c, false); }
    } else if (owner.type === 'fx') {
      if (state.settings.fx[owner.id]) {
        state.settings.fx[owner.id].key = null;
        saveSettings(false);
      }
    }
  }

  function beginAssignCueKey(id) {
    if (window.Keyboard.isCapturing()) {
      window.Keyboard.cancelCapture();
      window.UI.setListening(null);
      window.UI.render(state);
      return;
    }
    var cue = getCue(id);
    if (!cue) return;
    window.UI.setListening({ type: 'cue', id: id });
    window.UI.render(state);
    window.UI.toast('Press a key for "' + cue.name + '" (Esc to cancel)');

    window.Keyboard.capture(function (code, info) {
      window.UI.setListening(null);
      if (!info.cancelled && code) {
        var existing = findKeyOwner(code, 'cue', id);
        if (existing) {
          var ok = window.confirm(
            window.Keyboard.formatCode(code) + ' is already assigned to "' + existing.label + '". Move it to "' + cue.name + '"?'
          );
          if (!ok) { window.UI.render(state); return; }
          clearKeyOwner(existing);
        }
        cue.key = code;
        saveCue(cue, false);
        window.UI.toast('Assigned ' + window.Keyboard.formatCode(code) + ' → ' + cue.name);
      }
      window.UI.render(state);
    });
  }

  function beginAssignFxKey(name) {
    if (window.Keyboard.isCapturing()) {
      window.Keyboard.cancelCapture();
      window.UI.setListening(null);
      window.UI.render(state);
      return;
    }
    var fxLabel = name.charAt(0).toUpperCase() + name.slice(1) + ' FX';
    window.UI.setListening({ type: 'fx', id: name });
    window.UI.render(state);
    window.UI.toast('Press a key for ' + fxLabel + ' (Esc to cancel)');

    window.Keyboard.capture(function (code, info) {
      window.UI.setListening(null);
      if (!info.cancelled && code) {
        var existing = findKeyOwner(code, 'fx', name);
        if (existing) {
          var ok = window.confirm(
            window.Keyboard.formatCode(code) + ' is already assigned to "' + existing.label + '". Move it to ' + fxLabel + '?'
          );
          if (!ok) { window.UI.render(state); return; }
          clearKeyOwner(existing);
        }
        state.settings.fx[name].key = code;
        saveSettings(false);
        window.UI.toast('Assigned ' + window.Keyboard.formatCode(code) + ' → ' + fxLabel);
      }
      window.UI.render(state);
    });
  }

  function clearCueKey(id) {
    var cue = getCue(id);
    if (!cue) return;
    cue.key = null;
    saveCue(cue, false);
    window.UI.render(state);
  }

  function clearFxKey(name) {
    if (!state.settings.fx[name]) return;
    state.settings.fx[name].key = null;
    saveSettings(false);
    window.UI.render(state);
  }

  function addFiles(type, fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var audioFiles = files.filter(function (f) {
      if (f.type && f.type.indexOf('audio/') === 0) return true;
      return /\.(mp3|wav|ogg|m4a|flac|aac|webm|opus)$/i.test(f.name);
    });

    if (audioFiles.length === 0) {
      window.UI.toast('No supported audio files found', 'warn');
      return Promise.resolve([]);
    }

    var sameType = state.cues.filter(function (c) { return c.type === type; });
    var nextOrder = sameType.reduce(function (max, c) { return Math.max(max, c.order); }, -1) + 1;
    var nextSeq = state.cues.reduce(function (max, c) { return Math.max(max, typeof c.seq === 'number' ? c.seq : -1); }, -1) + 1;

    var added = [];
    var savePromises = [];
    audioFiles.forEach(function (file) {
      var cue = normalizeCue({
        id: makeId(),
        showId: state.currentShowId,
        type: type,
        name: stripExtension(file.name),
        fileName: file.name,
        blob: file,
        order: nextOrder++,
        seq: nextSeq++
      });
      state.cues.push(cue);
      added.push(cue);
      savePromises.push(saveCue(cue, false));
      if (state.engineStarted) {
        addConfiguredPlayer(cue);
      }
      enqueuePeaks(cue);
    });

    if (!state.standbyId && added.length > 0) {
      state.standbyId = added[0].id;
    }

    window.UI.render(state);
    refreshShows();
    window.UI.toast('Added ' + added.length + (type === 'music' ? ' music cue' : ' SFX cue') + (added.length > 1 ? 's' : ''));
    return Promise.all(savePromises).then(function () { return added; });
  }

  function updateCue(id, patch, debounceSave) {
    var cue = getCue(id);
    if (!cue) return;
    Object.assign(cue, patch);

    if (state.engineStarted) {
      var player = cue.type === 'music'
        ? window.AudioEngine.getMusicPlayer(id)
        : window.AudioEngine.getSfxPlayer(id);
      if (player) {
        if (patch.volume !== undefined) player.setVolume(cue.volume);
        if (patch.pan !== undefined && typeof player.setPan === 'function') player.setPan(cue.pan);
        if (typeof player.configure === 'function') {
          player.configure(buildPlayerOpts(cue));
        }
      }
    }

    saveCue(cue, debounceSave);

    var needsStructural = (
      patch.mode !== undefined ||
      patch.inSequence !== undefined ||
      patch.color !== undefined ||
      patch.seq !== undefined ||
      patch.name !== undefined ||
      patch.transition !== undefined ||
      patch.scene !== undefined ||
      patch.panEnd !== undefined
    );

    if (needsStructural) {
      if (patch.inSequence === false && state.standbyId === id) {
        var seq = getSequence();
        state.standbyId = seq.length > 0 ? seq[0].id : null;
      } else if (patch.inSequence === true && !state.standbyId) {
        state.standbyId = id;
      }
      window.UI.render(state);
    } else {
      if (patch.trimStart !== undefined || patch.trimEnd !== undefined ||
          patch.fadeIn !== undefined || patch.fadeOut !== undefined || patch.endMode !== undefined) {
        window.UI.updateWaveform(cue);
      }
      if (patch.triggerIn !== undefined || patch.triggerOut !== undefined || patch.notes !== undefined) {
        window.UI.renderGo(state);
      }
    }
  }

  function moveCue(id, dir) {
    var cue = getCue(id);
    if (!cue) return;
    var list = state.cues.filter(function (c) { return c.type === cue.type; }).sort(function (a, b) {
      return a.order - b.order;
    });
    var idx = list.indexOf(cue);
    var targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;

    var other = list[targetIdx];
    var tmp = cue.order;
    cue.order = other.order;
    other.order = tmp;
    if (cue.order === other.order) { cue.order = targetIdx; other.order = idx; }

    state.cues.sort(function (a, b) { return a.order - b.order; });
    saveCue(cue, false);
    saveCue(other, false);
    window.UI.render(state);
  }

  function moveSeq(id, dir) {
    var seq = getSequence();
    var idx = -1;
    for (var i = 0; i < seq.length; i++) {
      if (seq[i].id === id) { idx = i; break; }
    }
    var targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= seq.length) return;

    var a = seq[idx];
    var b = seq[targetIdx];
    var tmp = a.seq;
    a.seq = b.seq;
    b.seq = tmp;
    if (a.seq === b.seq) { a.seq = targetIdx; b.seq = idx; }

    saveCue(a, false);
    saveCue(b, false);
    window.UI.render(state);
  }

  function setTrimFromPlayhead(id, which) {
    if (!state.engineStarted) return;
    var mp = window.AudioEngine.getMusicPlayer(id);
    var cue = getCue(id);
    if (!mp || !cue) return;
    var t = Math.round(mp.currentTime * 100) / 100;
    if (which === 'start') {
      var maxStart = (cue.trimEnd !== null && cue.trimEnd !== undefined ? cue.trimEnd : (mp.duration || t + 1)) - 0.1;
      updateCue(id, { trimStart: Math.max(0, Math.min(maxStart, t)) }, false);
    } else if (which === 'end') {
      var minEnd = (cue.trimStart || 0) + 0.1;
      updateCue(id, { trimEnd: Math.max(minEnd, t) }, false);
    }
  }

  function deleteCue(id) {
    var cue = getCue(id);
    if (!cue) return;
    if (!window.confirm('Delete "' + cue.name + '"?')) return;

    if (cueSaveTimers.has(id)) {
      clearTimeout(cueSaveTimers.get(id));
      cueSaveTimers.delete(id);
    }
    if (state.engineStarted) {
      window.AudioEngine.removeCue(id);
    }
    state.cues = state.cues.filter(function (c) { return c.id !== id; });
    if (state.lastMusicId === id) state.lastMusicId = null;
    if (state.nowId === id) state.nowId = null;
    state.firedIds.delete(id);
    if (state.standbyId === id) {
      var seq = getSequence();
      state.standbyId = seq.length > 0 ? seq[0].id : null;
    }

    trackSave(window.CueStorage.deleteCue(id)).then(function () {
      refreshShows();
    }).catch(function () {});
    window.UI.render(state);
  }

  function seekMusic(id, ratio) {
    if (!state.engineStarted) return;
    var mp = window.AudioEngine.getMusicPlayer(id);
    if (mp && mp.duration > 0) {
      mp.seek(mp.duration * ratio);
    }
  }

  function updateSetting(key, value, debounce) {
    if (key === 'showName') return;
    state.settings[key] = value;
    if (key === 'masterVolume') window.AudioEngine.setMaster(value);
    if (key === 'duckLevel') window.AudioEngine.setDuckLevel(value);
    if (key === 'fadeOut' || key === 'fadeCurve') {
      reconfigureAllPlayers();
      if (key === 'fadeOut') {
        state.cues.forEach(function (c) { window.UI.updateWaveform(c); });
      }
    }
    if (key === 'showMode' || key === 'view') {
      window.UI.render(state);
    }
    saveSettings(debounce);
  }

  function setView(view) {
    var next = view === 'go' ? 'go' : 'deck';
    updateSetting('view', next, false);
  }

  function startProgressLoop() {
    if (rafId !== null) return;
    function tick() {
      var activeCue = null;
      var activeMp = null;

      for (var i = 0; i < state.cues.length; i++) {
        var cue = state.cues[i];
        if (cue.type !== 'music') continue;
        var mp = window.AudioEngine.getMusicPlayer(cue.id);
        if (!mp) continue;
        window.UI.updateMusicProgress(cue.id, mp.currentTime, mp.duration, mp.trimStart, mp.effectiveEnd);

        if (!activeMp && (mp.state === 'playing' || mp.state === 'fadingIn')) {
          activeCue = cue;
          activeMp = mp;
        }
      }

      if (!activeMp) {
        for (var j = 0; j < state.cues.length; j++) {
          var c2 = state.cues[j];
          if (c2.type !== 'music') continue;
          var mp2 = window.AudioEngine.getMusicPlayer(c2.id);
          if (mp2 && (mp2.state === 'pausing' || mp2.state === 'paused' || mp2.state === 'stopping')) {
            activeCue = c2;
            activeMp = mp2;
            break;
          }
        }
      }

      if (activeCue && activeMp) {
        var elapsed = Math.max(0, activeMp.currentTime - activeMp.trimStart);
        var span = Math.max(0, activeMp.effectiveEnd - activeMp.trimStart);
        window.UI.updateNowPlaying(activeCue.name, activeMp.state, elapsed, span);
      } else {
        window.UI.updateNowPlaying(null);
      }

      if (state.nowId) {
        var nowCue = getCue(state.nowId);
        if (nowCue && nowCue.type === 'music') {
          var nmp = window.AudioEngine.getMusicPlayer(nowCue.id);
          if (nmp) {
            var nRem = nmp.effectiveEnd > 0 ? Math.max(0, nmp.effectiveEnd - nmp.currentTime) : null;
            window.UI.updatePrompterNow(nowCue, nmp.state, nRem);
          }
        } else if (nowCue) {
          var nsp = window.AudioEngine.getSfxPlayer(nowCue.id);
          window.UI.updatePrompterNow(nowCue, (nsp && nsp.voices.size > 0) ? 'playing' : 'stopped', null);
        }
      }

      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
  }

  function isEditableEl(elNode) {
    if (!elNode || !elNode.tagName) return false;
    var tag = elNode.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || elNode.isContentEditable;
  }

  function boot() {
    window.UI.init({
      onStartEngine: startEngine,
      onStartAndOpenShow: function (id) {
        startEngine().then(function () {
          return openShow(id, { skipConfirm: true });
        });
      },
      onOpenLibrary: openLibrary,
      onOpenSoundcheck: openSoundcheck,
      onSaveAs: saveAsNewShow,
      onOpenShow: function (id) { openShow(id); },
      onNewShow: promptNewShow,
      onRenameShow: renameShow,
      onDuplicateShow: duplicateShowFromLibrary,
      onExportShow: exportShow,
      onDeleteShow: deleteShow,
      onImportFile: importShowFile,
      onSettingChange: updateSetting,
      onPanic: handlePanic,
      onAddFiles: addFiles,
      onToggleCue: triggerCue,
      onStopCue: stopCue,
      onCueChange: updateCue,
      onMoveCue: moveCue,
      onMoveSeq: moveSeq,
      onDeleteCue: deleteCue,
      onSeekMusic: seekMusic,
      onSetTrimFromPlayhead: setTrimFromPlayhead,
      onAssignCueKey: beginAssignCueKey,
      onClearCueKey: clearCueKey,
      onToggleFx: toggleFx,
      onAssignFxKey: beginAssignFxKey,
      onClearFxKey: clearFxKey,
      onGo: go,
      onStandbyNext: standbyNext,
      onStandbyPrev: standbyPrev,
      onSetStandby: setStandby,
      onResetSequence: resetSequence
    });

    window.Keyboard.init({
      onAnyKeyDown: function (e) {
        if (window.UI.isModalOpen()) {
          if (e.code === 'Escape') {
            e.preventDefault();
            window.UI.closeTopModal();
            return true;
          }
          if (isEditableEl(e.target)) return false;
          return true;
        }
        if (!state.engineStarted) {
          if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return false;
          if (e.code === 'Escape') return true;
          if (e.target && e.target.closest && e.target.closest('#start-overlay button')) return false;
          e.preventDefault();
          startEngine();
          return true;
        }
        return false;
      },
      onSpace: handleSpace,
      onGo: go,
      onStandbyNext: standbyNext,
      onStandbyPrev: standbyPrev,
      onPanic: handlePanic,
      onKey: handleKey,
      onReservedKey: function (msg) {
        window.UI.toast(msg, 'warn');
      }
    });

    window.CueStorage.open().then(function () {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(function () {});
      }
      return window.CueStorage.listShows();
    }).then(function (shows) {
      if (shows.length === 0) {
        return createShow('My Show', { open: false }).then(function () {
          return window.CueStorage.listShows();
        });
      }
      return shows;
    }).then(function (shows) {
      state.shows = shows;
      return window.CueStorage.getMeta('lastShowId').then(function (lastId) {
        var found = lastId && shows.some(function (s) { return s.id === lastId; });
        var targetId = found ? lastId : shows[0].id;
        return loadShowData(targetId);
      });
    }).then(function () {
      return refreshShows();
    }).then(function () {
      window.UI.render(state);
      window.UI.renderStartShows(state.shows, state.currentShowId);
      window.UI.setSaveStatus('saved');
    }).catch(function (err) {
      console.error('Failed to load show library:', err);
      window.UI.render(state);
      window.UI.setSaveStatus('error');
      window.UI.toast('Local storage unavailable — cues will not persist', 'warn');
    });
  }

  window.CueDeck = {
    getState: function () { return state; },
    openShow: openShow,
    createShow: createShow,
    openLibrary: openLibrary,
    saveAsNewShow: saveAsNewShow,
    exportCurrentShow: function () { return exportShow(state.currentShowId); },
    importShow: function () { window.UI.triggerImport(); },
    listShows: function () { return window.CueStorage.listShows(); },
    startEngine: startEngine,
    addFiles: addFiles,
    go: go,
    standbyNext: standbyNext,
    standbyPrev: standbyPrev,
    setStandby: setStandby,
    resetSequence: resetSequence,
    setView: setView,
    openSoundcheck: openSoundcheck
  };

  document.addEventListener('DOMContentLoaded', boot);
})();
