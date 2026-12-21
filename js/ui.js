(function () {
  'use strict';

  var FX_META = [
    { id: 'muffle', name: 'Muffle', desc: 'Low-pass underwater / backstage filter' },
    { id: 'reverb', name: 'Reverb', desc: 'Spacious hall tail' },
    { id: 'echo', name: 'Echo', desc: 'Repeating delay tail' }
  ];

  var STATE_LABELS = {
    stopped: 'Stopped',
    fadingIn: 'Fading in',
    playing: 'Playing',
    pausing: 'Pausing',
    paused: 'Paused',
    stopping: 'Stopping'
  };

  var musicRefs = new Map();
  var sfxRefs = new Map();
  var fxRefs = {};
  var dom = {};
  var toastTimer = null;
  var listeningTarget = null; // { type: 'cue'|'fx', id }
  var callbacks = {};
  var namePromptResolve = null;

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.floor(sec);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function setTextIfChanged(el, text) {
    if (el && el.textContent !== text) {
      el.textContent = text;
    }
  }

  function cacheStaticDom() {
    dom.startOverlay = document.getElementById('start-overlay');
    dom.startBtn = document.getElementById('start-btn');
    dom.startShows = document.getElementById('start-shows');
    dom.startShowsList = document.getElementById('start-shows-list');

    dom.engineDot = document.getElementById('engine-dot');
    dom.showSwitcherBtn = document.getElementById('show-switcher-btn');
    dom.showSwitcherName = document.getElementById('show-switcher-name');
    dom.saveAsBtn = document.getElementById('save-as-btn');
    dom.saveStatus = document.getElementById('save-status');

    dom.masterVol = document.getElementById('master-vol');
    dom.masterVolVal = document.getElementById('master-vol-val');
    dom.fadeInNum = document.getElementById('global-fade-in-num');
    dom.fadeInRange = document.getElementById('global-fade-in-range');
    dom.fadeOutNum = document.getElementById('global-fade-out-num');
    dom.fadeOutRange = document.getElementById('global-fade-out-range');
    dom.fxFadeNum = document.getElementById('fx-fade-num');
    dom.duckLevel = document.getElementById('duck-level');
    dom.duckLevelVal = document.getElementById('duck-level-val');
    dom.autoCrossfade = document.getElementById('auto-crossfade');
    dom.showMode = document.getElementById('show-mode');
    dom.panicBtn = document.getElementById('panic-btn');

    dom.musicDrop = document.getElementById('music-dropzone');
    dom.musicInput = document.getElementById('music-file-input');
    dom.addMusicBtn = document.getElementById('add-music-btn');
    dom.musicCount = document.getElementById('music-count');
    dom.musicList = document.getElementById('music-list');

    dom.sfxDrop = document.getElementById('sfx-dropzone');
    dom.sfxInput = document.getElementById('sfx-file-input');
    dom.addSfxBtn = document.getElementById('add-sfx-btn');
    dom.sfxCount = document.getElementById('sfx-count');
    dom.sfxList = document.getElementById('sfx-list');

    dom.fxPads = document.getElementById('fx-pads');

    dom.npState = document.getElementById('np-state');
    dom.npName = document.getElementById('np-name');
    dom.npTime = document.getElementById('np-time');
    dom.helpToggle = document.getElementById('help-toggle-btn');
    dom.helpPanel = document.getElementById('help-panel');
    dom.toast = document.getElementById('toast');

    // Modals
    dom.libraryModal = document.getElementById('library-modal');
    dom.libraryList = document.getElementById('library-list');
    dom.libNewBtn = document.getElementById('lib-new-btn');
    dom.libImportBtn = document.getElementById('lib-import-btn');
    dom.libCloseBtn = document.getElementById('lib-close-btn');
    dom.importInput = document.getElementById('import-input');

    dom.nameModal = document.getElementById('name-modal');
    dom.nameModalTitle = document.getElementById('name-modal-title');
    dom.nameModalForm = document.getElementById('name-modal-form');
    dom.nameModalInput = document.getElementById('name-modal-input');
    dom.nameModalCancel = document.getElementById('name-modal-cancel');
  }

  function wireDropzone(el, type) {
    var depth = 0;
    el.addEventListener('dragenter', function (e) {
      if (document.body.classList.contains('show-mode')) return;
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') === -1) return;
      e.preventDefault();
      depth++;
      el.classList.add('drag-over');
    });
    el.addEventListener('dragover', function (e) {
      if (document.body.classList.contains('show-mode')) return;
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') === -1) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    el.addEventListener('dragleave', function () {
      depth = Math.max(0, depth - 1);
      if (depth === 0) el.classList.remove('drag-over');
    });
    el.addEventListener('drop', function (e) {
      e.preventDefault();
      depth = 0;
      el.classList.remove('drag-over');
      if (document.body.classList.contains('show-mode')) return;
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        callbacks.onAddFiles(type, e.dataTransfer.files);
      }
    });
  }

  function clampFade(v, fallback) {
    var n = parseFloat(v);
    if (!isFinite(n) || n < 0) return fallback;
    return Math.min(60, Math.round(n * 10) / 10);
  }

  function init(cbs) {
    callbacks = cbs || {};
    cacheStaticDom();

    dom.startOverlay.addEventListener('click', function () {
      callbacks.onStartEngine();
    });
    dom.startBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      callbacks.onStartEngine();
    });

    dom.showSwitcherBtn.addEventListener('click', function () {
      if (callbacks.onOpenLibrary) callbacks.onOpenLibrary();
      else openLibrary();
    });
    dom.saveAsBtn.addEventListener('click', function () {
      if (callbacks.onSaveAs) callbacks.onSaveAs();
    });

    dom.masterVol.addEventListener('input', function () {
      var v = parseFloat(dom.masterVol.value);
      setTextIfChanged(dom.masterVolVal, Math.round(v * 100) + '%');
      callbacks.onSettingChange('masterVolume', v, true);
    });

    // Global Fade In (number + range synced)
    dom.fadeInNum.addEventListener('input', function () {
      var v = clampFade(dom.fadeInNum.value, 0);
      dom.fadeInRange.value = String(v);
      callbacks.onSettingChange('fadeIn', v, true);
      updateFadePlaceholders(v, null);
    });
    dom.fadeInRange.addEventListener('input', function () {
      var v = clampFade(dom.fadeInRange.value, 0);
      dom.fadeInNum.value = String(v);
      callbacks.onSettingChange('fadeIn', v, true);
      updateFadePlaceholders(v, null);
    });

    // Global Fade Out (number + range synced)
    dom.fadeOutNum.addEventListener('input', function () {
      var v = clampFade(dom.fadeOutNum.value, 0);
      dom.fadeOutRange.value = String(v);
      callbacks.onSettingChange('fadeOut', v, true);
      updateFadePlaceholders(null, v);
    });
    dom.fadeOutRange.addEventListener('input', function () {
      var v = clampFade(dom.fadeOutRange.value, 0);
      dom.fadeOutNum.value = String(v);
      callbacks.onSettingChange('fadeOut', v, true);
      updateFadePlaceholders(null, v);
    });

    dom.fxFadeNum.addEventListener('input', function () {
      var n = parseFloat(dom.fxFadeNum.value);
      var v = (isFinite(n) && n >= 0) ? Math.min(15, Math.round(n * 10) / 10) : 0;
      callbacks.onSettingChange('fxFade', v, true);
    });

    dom.duckLevel.addEventListener('input', function () {
      var v = parseFloat(dom.duckLevel.value);
      setTextIfChanged(dom.duckLevelVal, Math.round(v * 100) + '%');
      callbacks.onSettingChange('duckLevel', v, true);
    });

    dom.autoCrossfade.addEventListener('change', function () {
      callbacks.onSettingChange('autoCrossfade', dom.autoCrossfade.checked, false);
    });

    dom.showMode.addEventListener('change', function () {
      callbacks.onSettingChange('showMode', dom.showMode.checked, false);
    });

    dom.panicBtn.addEventListener('click', function () {
      callbacks.onPanic(false);
    });

    // Add file buttons
    dom.addMusicBtn.addEventListener('click', function () {
      dom.musicInput.value = '';
      dom.musicInput.click();
    });
    dom.musicInput.addEventListener('change', function () {
      if (dom.musicInput.files && dom.musicInput.files.length > 0) {
        callbacks.onAddFiles('music', dom.musicInput.files);
      }
    });

    dom.addSfxBtn.addEventListener('click', function () {
      dom.sfxInput.value = '';
      dom.sfxInput.click();
    });
    dom.sfxInput.addEventListener('change', function () {
      if (dom.sfxInput.files && dom.sfxInput.files.length > 0) {
        callbacks.onAddFiles('sfx', dom.sfxInput.files);
      }
    });

    wireDropzone(dom.musicDrop, 'music');
    wireDropzone(dom.sfxDrop, 'sfx');

    // Collapsible keyboard help
    dom.helpToggle.addEventListener('click', function () {
      var hidden = dom.helpPanel.classList.toggle('hidden');
      dom.helpToggle.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    });

    // Library modal controls
    dom.libNewBtn.addEventListener('click', function () {
      if (callbacks.onNewShow) callbacks.onNewShow();
    });
    dom.libImportBtn.addEventListener('click', function () {
      triggerImport();
    });
    dom.importInput.addEventListener('change', function () {
      if (dom.importInput.files && dom.importInput.files.length > 0 && callbacks.onImportFile) {
        callbacks.onImportFile(dom.importInput.files[0]);
      }
      dom.importInput.value = '';
    });
    dom.libCloseBtn.addEventListener('click', function () {
      dom.libraryModal.classList.add('hidden');
    });
    dom.libraryModal.addEventListener('click', function (e) {
      if (e.target === dom.libraryModal) {
        dom.libraryModal.classList.add('hidden');
      }
    });

    // Name prompt modal controls
    dom.nameModalForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var val = dom.nameModalInput.value.trim();
      if (!val) {
        dom.nameModalInput.classList.add('modal-input-invalid');
        dom.nameModalInput.focus();
        return;
      }
      dom.nameModalInput.classList.remove('modal-input-invalid');
      dom.nameModal.classList.add('hidden');
      var res = namePromptResolve;
      namePromptResolve = null;
      if (res) res(val);
    });
    dom.nameModalInput.addEventListener('input', function () {
      if (dom.nameModalInput.value.trim()) {
        dom.nameModalInput.classList.remove('modal-input-invalid');
      }
    });
    dom.nameModalCancel.addEventListener('click', function () {
      cancelNameModal();
    });
    dom.nameModal.addEventListener('click', function (e) {
      if (e.target === dom.nameModal) {
        cancelNameModal();
      }
    });
  }

  function cancelNameModal() {
    dom.nameModalInput.classList.remove('modal-input-invalid');
    dom.nameModal.classList.add('hidden');
    var res = namePromptResolve;
    namePromptResolve = null;
    if (res) res(null);
  }

  function promptName(title, defaultValue) {
    if (namePromptResolve) {
      var prev = namePromptResolve;
      namePromptResolve = null;
      prev(null);
    }
    dom.nameModalTitle.textContent = title || 'Show Name';
    dom.nameModalInput.value = defaultValue || '';
    dom.nameModalInput.classList.remove('modal-input-invalid');
    dom.nameModal.classList.remove('hidden');
    setTimeout(function () {
      dom.nameModalInput.focus();
      dom.nameModalInput.select();
    }, 0);
    return new Promise(function (resolve) {
      namePromptResolve = resolve;
    });
  }

  function openLibrary() {
    dom.libraryModal.classList.remove('hidden');
  }

  function closeModals() {
    if (dom.nameModal && !dom.nameModal.classList.contains('hidden')) {
      cancelNameModal();
    }
    if (dom.libraryModal) {
      dom.libraryModal.classList.add('hidden');
    }
  }

  function closeTopModal() {
    if (dom.nameModal && !dom.nameModal.classList.contains('hidden')) {
      cancelNameModal();
      return true;
    }
    if (dom.libraryModal && !dom.libraryModal.classList.contains('hidden')) {
      dom.libraryModal.classList.add('hidden');
      return true;
    }
    return false;
  }

  function isModalOpen() {
    var libOpen = dom.libraryModal && !dom.libraryModal.classList.contains('hidden');
    var nameOpen = dom.nameModal && !dom.nameModal.classList.contains('hidden');
    return !!(libOpen || nameOpen);
  }

  function triggerImport() {
    if (!dom.importInput) return;
    dom.importInput.value = '';
    dom.importInput.click();
  }

  function setSaveStatus(status) {
    if (!dom.saveStatus) return;
    dom.saveStatus.className = 'save-status ' + status;
    if (status === 'saving') {
      setTextIfChanged(dom.saveStatus, 'Saving…');
    } else if (status === 'error') {
      setTextIfChanged(dom.saveStatus, 'Save failed');
    } else {
      setTextIfChanged(dom.saveStatus, 'Saved ✓');
    }
  }

  function updateFadePlaceholders(fadeIn, fadeOut) {
    musicRefs.forEach(function (ref) {
      if (fadeIn !== null && ref.fadeInInput) ref.fadeInInput.placeholder = String(fadeIn);
      if (fadeOut !== null && ref.fadeOutInput) ref.fadeOutInput.placeholder = String(fadeOut);
    });
    sfxRefs.forEach(function (ref) {
      if (fadeOut !== null && ref.fadeOutInput) ref.fadeOutInput.placeholder = String(fadeOut);
    });
  }

  function hideStartOverlay() {
    if (dom.startOverlay) {
      dom.startOverlay.classList.add('hidden');
    }
  }

  function renderStartShows(shows, currentId) {
    if (!dom.startShows || !dom.startShowsList) return;
    dom.startShowsList.innerHTML = '';

    var list = (shows || []).slice(0, 8);
    if (list.length === 0) {
      dom.startShows.classList.add('hidden');
      return;
    }

    var currentShow = null;
    for (var i = 0; i < shows.length; i++) {
      if (shows[i].id === currentId) {
        currentShow = shows[i];
        break;
      }
    }
    var currentName = (currentShow && currentShow.name) || 'My Show';
    setTextIfChanged(dom.startBtn, 'Start "' + currentName + '"');

    if (list.length <= 1) {
      dom.startShows.classList.add('hidden');
      return;
    }

    dom.startShows.classList.remove('hidden');
    list.forEach(function (s) {
      var btn = el('button', 'start-show-btn');
      btn.type = 'button';
      var total = (s.musicCount || 0) + (s.sfxCount || 0);
      var label = s.name + (s.id === currentId ? ' (last used)' : '');
      btn.appendChild(el('span', '', label));
      btn.appendChild(el('span', 'start-show-meta', total + (total === 1 ? ' cue' : ' cues')));
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (callbacks.onStartAndOpenShow) {
          callbacks.onStartAndOpenShow(s.id);
        }
      });
      dom.startShowsList.appendChild(btn);
    });
  }

  function renderLibrary(shows, currentId) {
    if (!dom.libraryList) return;
    dom.libraryList.innerHTML = '';

    if (!shows || shows.length === 0) {
      var empty = el('div', 'empty-state');
      empty.appendChild(el('strong', '', 'No saved shows yet'));
      empty.appendChild(document.createTextNode('Click "+ New Show" or "Import…" to get started.'));
      dom.libraryList.appendChild(empty);
      return;
    }

    shows.forEach(function (s) {
      var row = el('div', 'show-row' + (s.id === currentId ? ' current' : ''));

      var openBtn = el('button', 'show-row-open');
      openBtn.type = 'button';
      openBtn.title = 'Click to open "' + s.name + '"';

      var title = el('div', 'show-row-title');
      title.appendChild(el('span', 'show-row-name', s.name));
      if (s.id === currentId) {
        title.appendChild(el('span', 'show-current-badge', 'Current'));
      }

      var openedStr = s.lastOpenedAt ? new Date(s.lastOpenedAt).toLocaleString() : 'Never';
      var metaText = (s.musicCount || 0) + ' music · ' + (s.sfxCount || 0) + ' SFX · opened ' + openedStr;
      var meta = el('div', 'show-row-meta', metaText);

      openBtn.appendChild(title);
      openBtn.appendChild(meta);
      openBtn.addEventListener('click', function () {
        if (callbacks.onOpenShow) callbacks.onOpenShow(s.id);
      });

      var actions = el('div', 'show-row-actions');

      var renameBtn = el('button', 'btn-small edit-only', 'Rename');
      renameBtn.type = 'button';
      renameBtn.addEventListener('click', function () {
        if (callbacks.onRenameShow) callbacks.onRenameShow(s.id);
      });

      var dupBtn = el('button', 'btn-small edit-only', 'Duplicate');
      dupBtn.type = 'button';
      dupBtn.addEventListener('click', function () {
        if (callbacks.onDuplicateShow) callbacks.onDuplicateShow(s.id);
      });

      var expBtn = el('button', 'btn-small', 'Export');
      expBtn.type = 'button';
      expBtn.addEventListener('click', function () {
        if (callbacks.onExportShow) callbacks.onExportShow(s.id);
      });

      var delBtn = el('button', 'btn-small btn-delete edit-only', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () {
        if (callbacks.onDeleteShow) callbacks.onDeleteShow(s.id);
      });

      actions.appendChild(renameBtn);
      actions.appendChild(dupBtn);
      actions.appendChild(expBtn);
      actions.appendChild(delBtn);

      row.appendChild(openBtn);
      row.appendChild(actions);
      dom.libraryList.appendChild(row);
    });
  }

  function setEngineStatus(state) {
    if (!dom.engineDot) return;
    dom.engineDot.classList.remove('ready', 'suspended');
    if (state === 'running') {
      dom.engineDot.classList.add('ready');
      dom.engineDot.title = 'Audio engine ready';
    } else if (state === 'suspended') {
      dom.engineDot.classList.add('suspended');
      dom.engineDot.title = 'Audio engine suspended — click to resume';
    } else {
      dom.engineDot.title = 'Audio engine idle';
    }
  }

  function applySettingsToTopbar(settings) {
    document.body.classList.toggle('show-mode', !!settings.showMode);
    var showName = settings.showName || 'My Show';
    setTextIfChanged(dom.showSwitcherName, showName);
    setTextIfChanged(dom.startBtn, 'Start "' + showName + '"');

    dom.masterVol.value = String(settings.masterVolume);
    setTextIfChanged(dom.masterVolVal, Math.round(settings.masterVolume * 100) + '%');

    dom.fadeInNum.value = String(settings.fadeIn);
    dom.fadeInRange.value = String(settings.fadeIn);
    dom.fadeOutNum.value = String(settings.fadeOut);
    dom.fadeOutRange.value = String(settings.fadeOut);
    dom.fxFadeNum.value = String(settings.fxFade);

    dom.duckLevel.value = String(settings.duckLevel);
    setTextIfChanged(dom.duckLevelVal, Math.round(settings.duckLevel * 100) + '%');

    dom.autoCrossfade.checked = !!settings.autoCrossfade;
    dom.showMode.checked = !!settings.showMode;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function renderFxPads(settings, fxState) {
    dom.fxPads.innerHTML = '';
    fxRefs = {};

    FX_META.forEach(function (meta) {
      var pad = el('div', 'fx-pad');
      pad.dataset.fx = meta.id;
      pad.title = meta.desc;
      var active = !!(fxState && fxState[meta.id]);
      if (active) pad.classList.add('active');

      var top = el('div', 'fx-pad-top');
      var toggleBtn = el('button', 'fx-toggle-btn');
      toggleBtn.type = 'button';
      var nameEl = el('span', 'fx-name', meta.name);
      var statusEl = el('span', 'fx-status', active ? 'ON' : 'OFF');
      toggleBtn.appendChild(nameEl);
      toggleBtn.appendChild(statusEl);
      toggleBtn.addEventListener('click', function () {
        callbacks.onToggleFx(meta.id);
      });

      var keyCode = settings.fx && settings.fx[meta.id] ? settings.fx[meta.id].key : null;
      var badge = el('span', 'key-badge ' + (keyCode ? 'assigned' : 'unassigned'),
        keyCode ? window.Keyboard.formatCode(keyCode) : 'No key');
      top.appendChild(toggleBtn);
      top.appendChild(badge);

      var bottom = el('div', 'fx-pad-bottom edit-only');
      var assignBtn = el('button', 'btn-small', 'Assign key');
      assignBtn.type = 'button';
      assignBtn.addEventListener('click', function () {
        callbacks.onAssignFxKey(meta.id);
      });
      bottom.appendChild(assignBtn);

      if (keyCode) {
        var clearBtn = el('button', 'btn-small', '×');
        clearBtn.type = 'button';
        clearBtn.title = 'Clear key';
        clearBtn.addEventListener('click', function () {
          callbacks.onClearFxKey(meta.id);
        });
        bottom.appendChild(clearBtn);
      }

      pad.appendChild(top);
      pad.appendChild(bottom);
      dom.fxPads.appendChild(pad);

      fxRefs[meta.id] = { pad: pad, statusEl: statusEl, badge: badge, assignBtn: assignBtn };

      if (listeningTarget && listeningTarget.type === 'fx' && listeningTarget.id === meta.id) {
        badge.classList.add('listening');
        badge.textContent = 'Press…';
        assignBtn.classList.add('listening');
        assignBtn.textContent = 'Cancel (Esc)';
      }
    });
  }

  function buildMusicCard(cue, index, total, settings, playerState) {
    var card = el('div', 'cue-card music-card');
    card.dataset.cueId = cue.id;

    var st = playerState || 'stopped';
    if (st === 'fadingIn' || st === 'playing' || st === 'pausing') {
      card.classList.add('is-active');
    }

    // Top row
    var rowTop = el('div', 'cue-row-top');
    var orderEl = el('div', 'cue-order', String(index + 1));

    var titleBlock = el('div', 'cue-title-block');
    var nameInput = el('input', 'cue-name-input');
    nameInput.type = 'text';
    nameInput.value = cue.name;
    nameInput.disabled = !!settings.showMode;
    nameInput.setAttribute('aria-label', 'Cue name');
    nameInput.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { name: nameInput.value }, true);
    });

    var meta = el('div', 'cue-meta');
    var statePill = el('span', 'state-pill state-' + st, STATE_LABELS[st] || st);
    var fileLabel = el('span', 'cue-filename', cue.fileName || '');
    fileLabel.title = cue.fileName || '';
    meta.appendChild(statePill);
    meta.appendChild(fileLabel);

    titleBlock.appendChild(nameInput);
    titleBlock.appendChild(meta);

    var badge = el('span', 'key-badge ' + (cue.key ? 'assigned' : 'unassigned'),
      cue.key ? window.Keyboard.formatCode(cue.key) : 'No key');
    badge.title = cue.key ? ('Shortcut: ' + window.Keyboard.formatCode(cue.key) + ' (Shift+' + window.Keyboard.formatCode(cue.key) + ' to stop)') : 'No keyboard shortcut assigned';

    rowTop.appendChild(orderEl);
    rowTop.appendChild(titleBlock);
    rowTop.appendChild(badge);

    // Progress bar row
    var progressRow = el('div', 'progress-row');
    var progressBar = el('div', 'progress-bar');
    progressBar.title = 'Click to seek';
    var progressFill = el('div', 'progress-fill');
    progressBar.appendChild(progressFill);
    progressBar.addEventListener('click', function (e) {
      var rect = progressBar.getBoundingClientRect();
      if (rect.width <= 0) return;
      var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      callbacks.onSeekMusic(cue.id, ratio);
    });

    var timeLabel = el('span', 'time-label', '0:00 / -0:00');
    progressRow.appendChild(progressBar);
    progressRow.appendChild(timeLabel);

    // Controls row
    var controls = el('div', 'cue-controls');

    var isPlayablePause = (st === 'playing' || st === 'fadingIn');
    var playBtn = el('button', 'btn-transport btn-play', isPlayablePause ? '⏸ Pause' : '▶ Play');
    playBtn.type = 'button';
    playBtn.addEventListener('click', function () {
      callbacks.onToggleCue(cue.id);
    });

    var stopBtn = el('button', 'btn-transport', '■ Stop');
    stopBtn.type = 'button';
    stopBtn.title = 'Stop and rewind with fade';
    stopBtn.addEventListener('click', function () {
      callbacks.onStopCue(cue.id);
    });

    var assignBtn = el('button', 'btn-small edit-only', 'Assign key');
    assignBtn.type = 'button';
    assignBtn.addEventListener('click', function () {
      callbacks.onAssignCueKey(cue.id);
    });

    controls.appendChild(playBtn);
    controls.appendChild(stopBtn);
    controls.appendChild(assignBtn);

    if (cue.key) {
      var clearKeyBtn = el('button', 'btn-small edit-only', '×');
      clearKeyBtn.type = 'button';
      clearKeyBtn.title = 'Clear key';
      clearKeyBtn.addEventListener('click', function () {
        callbacks.onClearCueKey(cue.id);
      });
      controls.appendChild(clearKeyBtn);
    }

    // Volume slider
    var volField = el('label', 'inline-field');
    volField.appendChild(document.createTextNode('Vol'));
    var volInput = el('input');
    volInput.type = 'range';
    volInput.min = '0';
    volInput.max = '1';
    volInput.step = '0.01';
    volInput.value = String(typeof cue.volume === 'number' ? cue.volume : 1);
    volInput.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { volume: parseFloat(volInput.value) }, true);
    });
    volField.appendChild(volInput);
    controls.appendChild(volField);

    // Per-song Fade In override (visible in BOTH Edit and Show Mode)
    var fiField = el('label', 'inline-field');
    fiField.title = 'Fade in seconds for this song (blank = use global Fade In)';
    fiField.appendChild(document.createTextNode('In'));
    var fiInput = el('input');
    fiInput.type = 'number';
    fiInput.min = '0';
    fiInput.max = '60';
    fiInput.step = '0.1';
    fiInput.placeholder = String(settings.fadeIn);
    fiInput.value = (cue.fadeIn !== null && cue.fadeIn !== undefined) ? String(cue.fadeIn) : '';
    fiInput.addEventListener('input', function () {
      var val = fiInput.value.trim() === '' ? null : clampFade(fiInput.value, 0);
      callbacks.onCueChange(cue.id, { fadeIn: val }, true);
    });
    fiField.appendChild(fiInput);
    controls.appendChild(fiField);

    // Per-song Fade Out override (visible in BOTH Edit and Show Mode)
    var foField = el('label', 'inline-field');
    foField.title = 'Fade out seconds for this song (blank = use global Fade Out)';
    foField.appendChild(document.createTextNode('Out'));
    var foInput = el('input');
    foInput.type = 'number';
    foInput.min = '0';
    foInput.max = '60';
    foInput.step = '0.1';
    foInput.placeholder = String(settings.fadeOut);
    foInput.value = (cue.fadeOut !== null && cue.fadeOut !== undefined) ? String(cue.fadeOut) : '';
    foInput.addEventListener('input', function () {
      var val = foInput.value.trim() === '' ? null : clampFade(foInput.value, 0);
      callbacks.onCueChange(cue.id, { fadeOut: val }, true);
    });
    foField.appendChild(foInput);
    controls.appendChild(foField);

    // Loop checkbox
    var loopLabel = el('label', 'inline-check edit-only');
    var loopInput = el('input');
    loopInput.type = 'checkbox';
    loopInput.checked = !!cue.loop;
    loopInput.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { loop: loopInput.checked }, false);
    });
    loopLabel.appendChild(loopInput);
    loopLabel.appendChild(document.createTextNode('Loop'));
    controls.appendChild(loopLabel);

    // Edit actions (reorder + delete)
    var editActions = el('div', 'edit-actions edit-only');
    var upBtn = el('button', 'btn-small', '↑');
    upBtn.type = 'button';
    upBtn.title = 'Move up';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, -1); });

    var downBtn = el('button', 'btn-small', '↓');
    downBtn.type = 'button';
    downBtn.title = 'Move down';
    downBtn.disabled = index === total - 1;
    downBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, 1); });

    var delBtn = el('button', 'btn-small btn-delete', '🗑');
    delBtn.type = 'button';
    delBtn.title = 'Delete cue';
    delBtn.addEventListener('click', function () { callbacks.onDeleteCue(cue.id); });

    editActions.appendChild(upBtn);
    editActions.appendChild(downBtn);
    editActions.appendChild(delBtn);
    controls.appendChild(editActions);

    card.appendChild(rowTop);
    card.appendChild(progressRow);
    card.appendChild(controls);

    if (listeningTarget && listeningTarget.type === 'cue' && listeningTarget.id === cue.id) {
      badge.classList.add('listening');
      badge.textContent = 'Press…';
      assignBtn.classList.add('listening');
      assignBtn.textContent = 'Cancel (Esc)';
    }

    musicRefs.set(cue.id, {
      card: card,
      statePill: statePill,
      playBtn: playBtn,
      progressFill: progressFill,
      timeLabel: timeLabel,
      badge: badge,
      assignBtn: assignBtn,
      fadeInInput: fiInput,
      fadeOutInput: foInput
    });

    return card;
  }

  function buildSfxCard(cue, index, total, settings, sfxInfo) {
    var card = el('div', 'cue-card sfx-card');
    card.dataset.cueId = cue.id;
    var activeCount = sfxInfo ? sfxInfo.activeCount : 0;
    if (activeCount > 0) card.classList.add('is-active');

    var rowTop = el('div', 'cue-row-top');
    var orderEl = el('div', 'cue-order', String(index + 1));

    var titleBlock = el('div', 'cue-title-block');
    var nameInput = el('input', 'cue-name-input');
    nameInput.type = 'text';
    nameInput.value = cue.name;
    nameInput.disabled = !!settings.showMode;
    nameInput.setAttribute('aria-label', 'SFX name');
    nameInput.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { name: nameInput.value }, true);
    });

    var meta = el('div', 'cue-meta');
    var statusPill = el('span', 'state-pill');
    applySfxPill(statusPill, sfxInfo);
    var fileLabel = el('span', 'cue-filename', cue.fileName || '');
    fileLabel.title = cue.fileName || '';
    meta.appendChild(statusPill);
    meta.appendChild(fileLabel);

    titleBlock.appendChild(nameInput);
    titleBlock.appendChild(meta);

    var badge = el('span', 'key-badge ' + (cue.key ? 'assigned' : 'unassigned'),
      cue.key ? window.Keyboard.formatCode(cue.key) : 'No key');
    badge.title = cue.key ? ('Shortcut: ' + window.Keyboard.formatCode(cue.key) + ' (Shift+' + window.Keyboard.formatCode(cue.key) + ' to stop)') : 'No keyboard shortcut assigned';

    rowTop.appendChild(orderEl);
    rowTop.appendChild(titleBlock);
    rowTop.appendChild(badge);

    // Controls row
    var controls = el('div', 'cue-controls');
    var playBtn = el('button', 'btn-transport btn-play', cue.mode === 'toggle' ? (activeCount > 0 ? '■ Stop' : '▶ Start') : '⚡ Trigger');
    playBtn.type = 'button';
    playBtn.addEventListener('click', function () {
      callbacks.onToggleCue(cue.id);
    });

    var stopBtn = el('button', 'btn-transport', '■');
    stopBtn.type = 'button';
    stopBtn.title = 'Stop all active plays with fade';
    stopBtn.addEventListener('click', function () {
      callbacks.onStopCue(cue.id);
    });

    var assignBtn = el('button', 'btn-small edit-only', 'Assign key');
    assignBtn.type = 'button';
    assignBtn.addEventListener('click', function () {
      callbacks.onAssignCueKey(cue.id);
    });

    controls.appendChild(playBtn);
    controls.appendChild(stopBtn);
    controls.appendChild(assignBtn);

    if (cue.key) {
      var clearKeyBtn = el('button', 'btn-small edit-only', '×');
      clearKeyBtn.type = 'button';
      clearKeyBtn.title = 'Clear key';
      clearKeyBtn.addEventListener('click', function () {
        callbacks.onClearCueKey(cue.id);
      });
      controls.appendChild(clearKeyBtn);
    }

    // Volume slider
    var volField = el('label', 'inline-field');
    volField.appendChild(document.createTextNode('Vol'));
    var volInput = el('input');
    volInput.type = 'range';
    volInput.min = '0';
    volInput.max = '1';
    volInput.step = '0.01';
    volInput.value = String(typeof cue.volume === 'number' ? cue.volume : 1);
    volInput.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { volume: parseFloat(volInput.value) }, true);
    });
    volField.appendChild(volInput);
    controls.appendChild(volField);

    // Mode select
    var modeField = el('label', 'inline-field edit-only');
    var modeSelect = el('select');
    var optOne = el('option', '', 'One-shot');
    optOne.value = 'oneshot';
    var optTog = el('option', '', 'Toggle');
    optTog.value = 'toggle';
    modeSelect.appendChild(optOne);
    modeSelect.appendChild(optTog);
    modeSelect.value = cue.mode || 'oneshot';
    modeSelect.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { mode: modeSelect.value }, false);
    });
    modeField.appendChild(modeSelect);
    controls.appendChild(modeField);

    // Duck music checkbox
    var duckLabel = el('label', 'inline-check edit-only');
    duckLabel.title = 'Lower playing music while this SFX plays';
    var duckInput = el('input');
    duckInput.type = 'checkbox';
    duckInput.checked = !!cue.duck;
    duckInput.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { duck: duckInput.checked }, false);
    });
    duckLabel.appendChild(duckInput);
    duckLabel.appendChild(document.createTextNode('Duck'));
    controls.appendChild(duckLabel);

    // Loop checkbox
    var loopLabel = el('label', 'inline-check edit-only');
    var loopInput = el('input');
    loopInput.type = 'checkbox';
    loopInput.checked = !!cue.loop;
    loopInput.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { loop: loopInput.checked }, false);
    });
    loopLabel.appendChild(loopInput);
    loopLabel.appendChild(document.createTextNode('Loop'));
    controls.appendChild(loopLabel);

    // Per-SFX Fade In (visible in BOTH Edit and Show Mode)
    var fiField = el('label', 'inline-field');
    fiField.title = 'Fade in seconds for this SFX (blank = 0 instant)';
    fiField.appendChild(document.createTextNode('In'));
    var fiInput = el('input');
    fiInput.type = 'number';
    fiInput.min = '0';
    fiInput.max = '60';
    fiInput.step = '0.1';
    fiInput.placeholder = '0';
    fiInput.value = (cue.fadeIn !== null && cue.fadeIn !== undefined) ? String(cue.fadeIn) : '';
    fiInput.addEventListener('input', function () {
      var val = fiInput.value.trim() === '' ? null : clampFade(fiInput.value, 0);
      callbacks.onCueChange(cue.id, { fadeIn: val }, true);
    });
    fiField.appendChild(fiInput);
    controls.appendChild(fiField);

    // Per-SFX Fade Out (visible in BOTH Edit and Show Mode)
    var foField = el('label', 'inline-field');
    foField.title = 'Fade out seconds for this SFX (blank = use global Fade Out)';
    foField.appendChild(document.createTextNode('Out'));
    var foInput = el('input');
    foInput.type = 'number';
    foInput.min = '0';
    foInput.max = '60';
    foInput.step = '0.1';
    foInput.placeholder = String(settings.fadeOut);
    foInput.value = (cue.fadeOut !== null && cue.fadeOut !== undefined) ? String(cue.fadeOut) : '';
    foInput.addEventListener('input', function () {
      var val = foInput.value.trim() === '' ? null : clampFade(foInput.value, 0);
      callbacks.onCueChange(cue.id, { fadeOut: val }, true);
    });
    foField.appendChild(foInput);
    controls.appendChild(foField);

    // Edit actions
    var editActions = el('div', 'edit-actions edit-only');
    var upBtn = el('button', 'btn-small', '↑');
    upBtn.type = 'button';
    upBtn.title = 'Move up';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, -1); });

    var downBtn = el('button', 'btn-small', '↓');
    downBtn.type = 'button';
    downBtn.title = 'Move down';
    downBtn.disabled = index === total - 1;
    downBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, 1); });

    var delBtn = el('button', 'btn-small btn-delete', '🗑');
    delBtn.type = 'button';
    delBtn.title = 'Delete cue';
    delBtn.addEventListener('click', function () { callbacks.onDeleteCue(cue.id); });

    editActions.appendChild(upBtn);
    editActions.appendChild(downBtn);
    editActions.appendChild(delBtn);
    controls.appendChild(editActions);

    card.appendChild(rowTop);
    card.appendChild(controls);

    if (listeningTarget && listeningTarget.type === 'cue' && listeningTarget.id === cue.id) {
      badge.classList.add('listening');
      badge.textContent = 'Press…';
      assignBtn.classList.add('listening');
      assignBtn.textContent = 'Cancel (Esc)';
    }

    sfxRefs.set(cue.id, {
      card: card,
      statusPill: statusPill,
      playBtn: playBtn,
      badge: badge,
      assignBtn: assignBtn,
      fadeInInput: fiInput,
      fadeOutInput: foInput,
      mode: cue.mode || 'oneshot'
    });

    return card;
  }

  function applySfxPill(pill, info) {
    if (!pill) return;
    pill.className = 'state-pill';
    if (!info) {
      pill.classList.add('state-stopped');
      setTextIfChanged(pill, 'Ready');
      return;
    }
    if (info.loading) {
      pill.classList.add('state-loading');
      setTextIfChanged(pill, 'Loading…');
      return;
    }
    if (info.error) {
      pill.classList.add('state-error');
      setTextIfChanged(pill, info.error);
      return;
    }
    if (info.activeCount > 0) {
      pill.classList.add('sfx-active-pill');
      setTextIfChanged(pill, info.activeCount > 1 ? ('Playing ×' + info.activeCount) : 'Playing');
      return;
    }
    pill.classList.add('state-stopped');
    setTextIfChanged(pill, 'Ready');
  }

  function render(state) {
    applySettingsToTopbar(state.settings);
    renderFxPads(state.settings, state.fxState);

    var musicCues = state.cues.filter(function (c) { return c.type === 'music'; });
    var sfxCues = state.cues.filter(function (c) { return c.type === 'sfx'; });

    setTextIfChanged(dom.musicCount, String(musicCues.length));
    setTextIfChanged(dom.sfxCount, String(sfxCues.length));

    musicRefs.clear();
    dom.musicList.innerHTML = '';
    if (musicCues.length === 0) {
      var emptyM = el('div', 'empty-state');
      emptyM.appendChild(el('strong', '', 'No music cues yet'));
      emptyM.appendChild(document.createTextNode('Click "+ Add Music" or drag & drop MP3 / WAV / OGG / M4A files here.'));
      dom.musicList.appendChild(emptyM);
    } else {
      musicCues.forEach(function (cue, idx) {
        var mp = window.AudioEngine.getMusicPlayer(cue.id);
        var st = mp ? mp.state : 'stopped';
        dom.musicList.appendChild(buildMusicCard(cue, idx, musicCues.length, state.settings, st));
      });
    }

    sfxRefs.clear();
    dom.sfxList.innerHTML = '';
    if (sfxCues.length === 0) {
      var emptyS = el('div', 'empty-state');
      emptyS.appendChild(el('strong', '', 'No SFX or ambience yet'));
      emptyS.appendChild(document.createTextNode('Add thunder, doors, applause, or rain loops. Use "Toggle" mode for looping ambiences.'));
      dom.sfxList.appendChild(emptyS);
    } else {
      sfxCues.forEach(function (cue, idx) {
        var sp = window.AudioEngine.getSfxPlayer(cue.id);
        var info = sp ? { loading: sp.loading, error: sp.error, activeCount: sp.voices.size } : null;
        dom.sfxList.appendChild(buildSfxCard(cue, idx, sfxCues.length, state.settings, info));
      });
    }
  }

  function updateMusicState(id, state) {
    var ref = musicRefs.get(id);
    if (!ref) return;
    ref.statePill.className = 'state-pill state-' + state;
    setTextIfChanged(ref.statePill, STATE_LABELS[state] || state);

    var active = (state === 'fadingIn' || state === 'playing' || state === 'pausing');
    ref.card.classList.toggle('is-active', active);

    var showPause = (state === 'playing' || state === 'fadingIn');
    setTextIfChanged(ref.playBtn, showPause ? '⏸ Pause' : '▶ Play');
  }

  function updateMusicProgress(id, currentTime, duration) {
    var ref = musicRefs.get(id);
    if (!ref) return;
    var pct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
    ref.progressFill.style.width = pct.toFixed(2) + '%';
    var rem = duration > 0 ? Math.max(0, duration - currentTime) : 0;
    setTextIfChanged(ref.timeLabel, formatTime(currentTime) + ' / -' + formatTime(rem));
  }

  function updateSfxState(id, info) {
    var ref = sfxRefs.get(id);
    if (!ref) return;
    applySfxPill(ref.statusPill, info);
    ref.card.classList.toggle('is-active', info.activeCount > 0);
    if (ref.mode === 'toggle') {
      setTextIfChanged(ref.playBtn, info.activeCount > 0 ? '■ Stop' : '▶ Start');
    }
  }

  function updateFxState(fxState) {
    FX_META.forEach(function (meta) {
      var ref = fxRefs[meta.id];
      if (!ref) return;
      var active = !!fxState[meta.id];
      ref.pad.classList.toggle('active', active);
      setTextIfChanged(ref.statusEl, active ? 'ON' : 'OFF');
    });
  }

  function updateNowPlaying(name, state, currentTime, duration) {
    if (!name) {
      dom.npState.className = 'np-state state-stopped';
      setTextIfChanged(dom.npState, 'Idle');
      setTextIfChanged(dom.npName, 'No music active');
      setTextIfChanged(dom.npTime, '0:00 / 0:00');
      return;
    }
    dom.npState.className = 'np-state state-' + state;
    setTextIfChanged(dom.npState, STATE_LABELS[state] || state);
    setTextIfChanged(dom.npName, name);
    setTextIfChanged(dom.npTime, formatTime(currentTime) + ' / ' + formatTime(duration));
  }

  function flashElement(elNode) {
    if (!elNode) return;
    elNode.classList.remove('flash');
    void elNode.offsetWidth;
    elNode.classList.add('flash');
    setTimeout(function () {
      elNode.classList.remove('flash');
    }, 220);
  }

  function flashCue(id) {
    var m = musicRefs.get(id);
    if (m) {
      flashElement(m.card);
      return;
    }
    var s = sfxRefs.get(id);
    if (s) flashElement(s.card);
  }

  function flashFx(name) {
    var ref = fxRefs[name];
    if (ref) flashElement(ref.pad);
  }

  function setListening(target) {
    listeningTarget = target;
  }

  function toast(message, kind) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.className = 'toast show' + (kind ? (' ' + kind) : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom.toast.classList.remove('show');
    }, 2400);
  }

  window.UI = {
    init: init,
    render: render,
    hideStartOverlay: hideStartOverlay,
    openLibrary: openLibrary,
    closeModals: closeModals,
    closeTopModal: closeTopModal,
    isModalOpen: isModalOpen,
    renderLibrary: renderLibrary,
    renderStartShows: renderStartShows,
    promptName: promptName,
    setSaveStatus: setSaveStatus,
    triggerImport: triggerImport,
    setEngineStatus: setEngineStatus,
    updateMusicState: updateMusicState,
    updateMusicProgress: updateMusicProgress,
    updateSfxState: updateSfxState,
    updateFxState: updateFxState,
    updateNowPlaying: updateNowPlaying,
    flashCue: flashCue,
    flashFx: flashFx,
    setListening: setListening,
    toast: toast,
    FX_META: FX_META
  };
})();
