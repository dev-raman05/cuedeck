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

  var COLOR_HEX = {
    red: '#ef4444',
    amber: '#f59e0b',
    green: '#22c55e',
    blue: '#3b82f6',
    purple: '#a855f7',
    cyan: '#06b6d4'
  };

  var COLOR_OPTIONS = [
    { value: '', label: 'Default' },
    { value: 'amber', label: 'Amber (warm)' },
    { value: 'red', label: 'Red (danger/cut)' },
    { value: 'green', label: 'Green (hope/calm)' },
    { value: 'blue', label: 'Blue (grief/night)' },
    { value: 'purple', label: 'Purple (dream/FX)' },
    { value: 'cyan', label: 'Cyan (SFX)' }
  ];

  var musicRefs = new Map();
  var sfxRefs = new Map();
  var fxRefs = {};
  var expandedIds = new Set();
  var dom = {};
  var toastTimer = null;
  var scPollTimer = null;
  var scType = 'pink';
  var scChannel = 'left';
  var listeningTarget = null;
  var callbacks = {};
  var namePromptResolve = null;
  var resizeObserver = null;
  var lastRenderState = null;

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.floor(sec);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function formatPan(v) {
    if (typeof v !== 'number' || Math.abs(v) < 0.01) return 'C';
    var pct = Math.round(Math.abs(v) * 100);
    return (v < 0 ? 'L ' : 'R ') + pct;
  }

  function formatPanShort(pan, panEnd) {
    var a = formatPan(pan).replace(' ', '');
    if (panEnd !== null && panEnd !== undefined) {
      return a + '→' + formatPan(panEnd).replace(' ', '');
    }
    return a === 'C' ? '' : a;
  }

  function setTextIfChanged(elNode, text) {
    if (elNode && elNode.textContent !== text) {
      elNode.textContent = text;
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

    dom.viewDeckBtn = document.getElementById('view-deck-btn');
    dom.viewGoBtn = document.getElementById('view-go-btn');
    dom.masterVol = document.getElementById('master-vol');
    dom.masterVolVal = document.getElementById('master-vol-val');
    dom.fadeInNum = document.getElementById('global-fade-in-num');
    dom.fadeInRange = document.getElementById('global-fade-in-range');
    dom.fadeOutNum = document.getElementById('global-fade-out-num');
    dom.fadeOutRange = document.getElementById('global-fade-out-range');
    dom.fadeCurve = document.getElementById('fade-curve');
    dom.fxFadeNum = document.getElementById('fx-fade-num');
    dom.duckLevel = document.getElementById('duck-level');
    dom.duckLevelVal = document.getElementById('duck-level-val');
    dom.autoCrossfade = document.getElementById('auto-crossfade');
    dom.showMode = document.getElementById('show-mode');
    dom.soundcheckBtn = document.getElementById('soundcheck-btn');
    dom.panicBtn = document.getElementById('panic-btn');

    dom.goStrip = document.getElementById('go-strip');
    dom.goStripNum = document.getElementById('go-strip-num');
    dom.goStripName = document.getElementById('go-strip-name');
    dom.goStripScene = document.getElementById('go-strip-scene');
    dom.goStripTrigger = document.getElementById('go-strip-trigger');
    dom.goStripBtn = document.getElementById('go-strip-btn');

    dom.deckView = document.getElementById('deck-view');
    dom.goView = document.getElementById('go-view');
    dom.seqCount = document.getElementById('seq-count');
    dom.seqList = document.getElementById('seq-list');

    dom.prompterNowState = document.getElementById('prompter-now-state');
    dom.prompterNowRem = document.getElementById('prompter-now-rem');
    dom.prompterNowName = document.getElementById('prompter-now-name');
    dom.prompterNowOut = document.getElementById('prompter-now-out');
    dom.prompterNowNotes = document.getElementById('prompter-now-notes');
    dom.prompterSbMeta = document.getElementById('prompter-sb-meta');
    dom.prompterSbName = document.getElementById('prompter-sb-name');
    dom.prompterSbTrigger = document.getElementById('prompter-sb-trigger');
    dom.prompterSbNotes = document.getElementById('prompter-sb-notes');
    dom.prompterGoBtn = document.getElementById('prompter-go-btn');
    dom.prompterPrevBtn = document.getElementById('prompter-prev-btn');
    dom.prompterNextBtn = document.getElementById('prompter-next-btn');
    dom.prompterResetBtn = document.getElementById('prompter-reset-btn');
    dom.prompterFadeAllBtn = document.getElementById('prompter-fadeall-btn');
    dom.prompterFx = document.getElementById('prompter-fx');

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

    dom.scModal = document.getElementById('soundcheck-modal');
    dom.scCloseBtn = document.getElementById('sc-close-btn');
    dom.scStatus = document.getElementById('sc-status');
    dom.scTypePink = document.getElementById('sc-type-pink');
    dom.scTypeTone = document.getElementById('sc-type-tone');
    dom.scChLeft = document.getElementById('sc-ch-left');
    dom.scChBoth = document.getElementById('sc-ch-both');
    dom.scChRight = document.getElementById('sc-ch-right');
    dom.scChAlt = document.getElementById('sc-ch-alt');
    dom.scLevel = document.getElementById('sc-level');
    dom.scLevelVal = document.getElementById('sc-level-val');
    dom.scStopBtn = document.getElementById('sc-stop-btn');

    dom.nameModal = document.getElementById('name-modal');
    dom.nameModalTitle = document.getElementById('name-modal-title');
    dom.nameModalForm = document.getElementById('name-modal-form');
    dom.nameModalInput = document.getElementById('name-modal-input');
    dom.nameModalCancel = document.getElementById('name-modal-cancel');
  }

  function wireDropzone(elNode, type) {
    var depth = 0;
    elNode.addEventListener('dragenter', function (e) {
      if (document.body.classList.contains('show-mode')) return;
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') === -1) return;
      e.preventDefault();
      depth++;
      elNode.classList.add('drag-over');
    });
    elNode.addEventListener('dragover', function (e) {
      if (document.body.classList.contains('show-mode')) return;
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') === -1) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    elNode.addEventListener('dragleave', function () {
      depth = Math.max(0, depth - 1);
      if (depth === 0) elNode.classList.remove('drag-over');
    });
    elNode.addEventListener('drop', function (e) {
      e.preventDefault();
      depth = 0;
      elNode.classList.remove('drag-over');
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

  function initSoundcheckControls() {
    function syncButtons() {
      dom.scTypePink.classList.toggle('active', scType === 'pink');
      dom.scTypeTone.classList.toggle('active', scType === 'tone');
      dom.scChLeft.classList.toggle('active', scChannel === 'left');
      dom.scChBoth.classList.toggle('active', scChannel === 'both');
      dom.scChRight.classList.toggle('active', scChannel === 'right');
      dom.scChAlt.classList.toggle('active', scChannel === 'alternate');
    }

    dom.scTypePink.addEventListener('click', function () {
      scType = 'pink';
      syncButtons();
      if (window.AudioEngine.isTestSignalActive()) {
        window.AudioEngine.updateTestSignal({ type: 'pink' });
      }
      updateSoundcheckStatus();
    });

    dom.scTypeTone.addEventListener('click', function () {
      scType = 'tone';
      syncButtons();
      if (window.AudioEngine.isTestSignalActive()) {
        window.AudioEngine.updateTestSignal({ type: 'tone' });
      }
      updateSoundcheckStatus();
    });

    function selectChannel(ch) {
      scChannel = ch;
      syncButtons();
      var lv = parseFloat(dom.scLevel.value);
      window.AudioEngine.startTestSignal({ type: scType, channel: scChannel, level: lv });
      updateSoundcheckStatus();
    }

    dom.scChLeft.addEventListener('click', function () { selectChannel('left'); });
    dom.scChBoth.addEventListener('click', function () { selectChannel('both'); });
    dom.scChRight.addEventListener('click', function () { selectChannel('right'); });
    dom.scChAlt.addEventListener('click', function () { selectChannel('alternate'); });

    dom.scLevel.addEventListener('input', function () {
      var lv = parseFloat(dom.scLevel.value);
      setTextIfChanged(dom.scLevelVal, Math.round(lv * 100) + '%');
      window.AudioEngine.updateTestSignal({ level: lv });
    });

    dom.scStopBtn.addEventListener('click', function () {
      window.AudioEngine.stopTestSignal();
      updateSoundcheckStatus();
    });

    dom.scCloseBtn.addEventListener('click', function () {
      closeSoundcheck();
    });
    dom.scModal.addEventListener('click', function (e) {
      if (e.target === dom.scModal) closeSoundcheck();
    });

    syncButtons();
  }

  function updateSoundcheckStatus() {
    if (!dom.scStatus || !window.AudioEngine) return;
    var st = window.AudioEngine.getTestSignalState ? window.AudioEngine.getTestSignalState() : null;
    if (!st || !st.active) {
      dom.scStatus.classList.remove('active');
      setTextIfChanged(dom.scStatus, 'Idle — choose a signal & speaker channel');
      return;
    }
    dom.scStatus.classList.add('active');
    var sigLabel = st.type === 'tone' ? '1 kHz TONE' : 'PINK NOISE';
    var sideLabel = (st.activeSide || st.channel).toUpperCase();
    var msg = st.channel === 'alternate'
      ? ('Alternating ' + sigLabel + ' — now on ' + sideLabel)
      : ('Playing ' + sigLabel + ' on ' + sideLabel);
    setTextIfChanged(dom.scStatus, msg);
  }

  function openSoundcheck() {
    if (!dom.scModal) return;
    dom.scModal.classList.remove('hidden');
    updateSoundcheckStatus();
    if (scPollTimer) clearInterval(scPollTimer);
    scPollTimer = setInterval(updateSoundcheckStatus, 200);
  }

  function closeSoundcheck() {
    if (scPollTimer) {
      clearInterval(scPollTimer);
      scPollTimer = null;
    }
    if (window.AudioEngine && typeof window.AudioEngine.stopTestSignal === 'function') {
      window.AudioEngine.stopTestSignal();
    }
    if (dom.scModal) dom.scModal.classList.add('hidden');
    updateSoundcheckStatus();
  }

  function init(cbs) {
    callbacks = cbs || {};
    cacheStaticDom();

    if (typeof window.ResizeObserver === 'function') {
      resizeObserver = new window.ResizeObserver(function () {
        if (!lastRenderState) return;
        lastRenderState.cues.forEach(function (cue) {
          updateWaveform(cue);
        });
      });
    }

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

    dom.viewDeckBtn.addEventListener('click', function () {
      if (callbacks.onSettingChange) callbacks.onSettingChange('view', 'deck', false);
    });
    dom.viewGoBtn.addEventListener('click', function () {
      if (callbacks.onSettingChange) callbacks.onSettingChange('view', 'go', false);
    });

    dom.masterVol.addEventListener('input', function () {
      var v = parseFloat(dom.masterVol.value);
      setTextIfChanged(dom.masterVolVal, Math.round(v * 100) + '%');
      callbacks.onSettingChange('masterVolume', v, true);
    });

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

    dom.fadeCurve.addEventListener('change', function () {
      callbacks.onSettingChange('fadeCurve', dom.fadeCurve.value, false);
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

    dom.soundcheckBtn.addEventListener('click', function () {
      if (callbacks.onOpenSoundcheck) callbacks.onOpenSoundcheck();
      else openSoundcheck();
    });

    dom.panicBtn.addEventListener('click', function () {
      callbacks.onPanic(false);
    });

    // GO strip & prompter controls
    dom.goStripBtn.addEventListener('click', function () {
      if (callbacks.onGo) callbacks.onGo();
    });
    dom.prompterGoBtn.addEventListener('click', function () {
      if (callbacks.onGo) callbacks.onGo();
    });
    dom.prompterPrevBtn.addEventListener('click', function () {
      if (callbacks.onStandbyPrev) callbacks.onStandbyPrev();
    });
    dom.prompterNextBtn.addEventListener('click', function () {
      if (callbacks.onStandbyNext) callbacks.onStandbyNext();
    });
    dom.prompterResetBtn.addEventListener('click', function () {
      if (callbacks.onResetSequence) callbacks.onResetSequence();
    });
    dom.prompterFadeAllBtn.addEventListener('click', function () {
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
      if (e.target === dom.libraryModal) dom.libraryModal.classList.add('hidden');
    });

    initSoundcheckControls();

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
    dom.nameModalCancel.addEventListener('click', cancelNameModal);
    dom.nameModal.addEventListener('click', function (e) {
      if (e.target === dom.nameModal) cancelNameModal();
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
    if (dom.nameModal && !dom.nameModal.classList.contains('hidden')) cancelNameModal();
    if (dom.scModal && !dom.scModal.classList.contains('hidden')) closeSoundcheck();
    if (dom.libraryModal) dom.libraryModal.classList.add('hidden');
  }

  function closeTopModal() {
    if (dom.nameModal && !dom.nameModal.classList.contains('hidden')) {
      cancelNameModal();
      return true;
    }
    if (dom.scModal && !dom.scModal.classList.contains('hidden')) {
      closeSoundcheck();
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
    var scOpen = dom.scModal && !dom.scModal.classList.contains('hidden');
    return !!(libOpen || nameOpen || scOpen);
  }

  function triggerImport() {
    if (!dom.importInput) return;
    dom.importInput.value = '';
    dom.importInput.click();
  }

  function setSaveStatus(status) {
    if (!dom.saveStatus) return;
    dom.saveStatus.className = 'save-status ' + status;
    if (status === 'saving') setTextIfChanged(dom.saveStatus, 'Saving…');
    else if (status === 'error') setTextIfChanged(dom.saveStatus, 'Save failed');
    else setTextIfChanged(dom.saveStatus, 'Saved ✓');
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
    if (dom.startOverlay) dom.startOverlay.classList.add('hidden');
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
      if (shows[i].id === currentId) { currentShow = shows[i]; break; }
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
        if (callbacks.onStartAndOpenShow) callbacks.onStartAndOpenShow(s.id);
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
      if (s.id === currentId) title.appendChild(el('span', 'show-current-badge', 'Current'));
      var openedStr = s.lastOpenedAt ? new Date(s.lastOpenedAt).toLocaleString() : 'Never';
      var meta = el('div', 'show-row-meta', (s.musicCount || 0) + ' music · ' + (s.sfxCount || 0) + ' SFX · opened ' + openedStr);
      openBtn.appendChild(title);
      openBtn.appendChild(meta);
      openBtn.addEventListener('click', function () {
        if (callbacks.onOpenShow) callbacks.onOpenShow(s.id);
      });

      var actions = el('div', 'show-row-actions');
      var renameBtn = el('button', 'btn-small edit-only', 'Rename');
      renameBtn.type = 'button';
      renameBtn.addEventListener('click', function () { if (callbacks.onRenameShow) callbacks.onRenameShow(s.id); });
      var dupBtn = el('button', 'btn-small edit-only', 'Duplicate');
      dupBtn.type = 'button';
      dupBtn.addEventListener('click', function () { if (callbacks.onDuplicateShow) callbacks.onDuplicateShow(s.id); });
      var expBtn = el('button', 'btn-small', 'Export');
      expBtn.type = 'button';
      expBtn.addEventListener('click', function () { if (callbacks.onExportShow) callbacks.onExportShow(s.id); });
      var delBtn = el('button', 'btn-small btn-delete edit-only', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () { if (callbacks.onDeleteShow) callbacks.onDeleteShow(s.id); });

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

    var isGo = settings.view === 'go';
    dom.viewDeckBtn.classList.toggle('active', !isGo);
    dom.viewDeckBtn.setAttribute('aria-selected', isGo ? 'false' : 'true');
    dom.viewGoBtn.classList.toggle('active', isGo);
    dom.viewGoBtn.setAttribute('aria-selected', isGo ? 'true' : 'false');
    dom.deckView.classList.toggle('hidden', isGo);
    dom.goView.classList.toggle('hidden', !isGo);

    dom.masterVol.value = String(settings.masterVolume);
    setTextIfChanged(dom.masterVolVal, Math.round(settings.masterVolume * 100) + '%');

    dom.fadeInNum.value = String(settings.fadeIn);
    dom.fadeInRange.value = String(settings.fadeIn);
    dom.fadeOutNum.value = String(settings.fadeOut);
    dom.fadeOutRange.value = String(settings.fadeOut);
    dom.fadeCurve.value = settings.fadeCurve || 'equalpower';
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

  function drawCueWaveform(canvas, cue, settings) {
    if (!canvas || !window.Waveform) return;
    var dur = cue.duration || 0;
    if (cue.type === 'music' && window.AudioEngine && window.AudioEngine.isReady()) {
      var mp = window.AudioEngine.getMusicPlayer(cue.id);
      if (mp && mp.duration > 0) dur = mp.duration;
    }
    var fi = (cue.fadeIn !== null && cue.fadeIn !== undefined)
      ? cue.fadeIn
      : (cue.type === 'music' ? settings.fadeIn : 0);
    var fo = (cue.fadeOut !== null && cue.fadeOut !== undefined) ? cue.fadeOut : settings.fadeOut;
    var color = (cue.color && COLOR_HEX[cue.color]) || (cue.type === 'music' ? '#f59e0b' : '#06b6d4');

    window.Waveform.draw(canvas, {
      peaks: cue.peaks,
      duration: dur,
      trimStart: cue.trimStart || 0,
      trimEnd: cue.trimEnd,
      fadeIn: fi,
      fadeOut: cue.endMode === 'cut' ? 0 : fo,
      color: color
    });
  }

  function attachWaveformInteractions(wrap, canvas, cue) {
    var dragging = null; // 'start' | 'end'

    function getDuration() {
      var dur = cue.duration || 0;
      if (cue.type === 'music' && window.AudioEngine && window.AudioEngine.isReady()) {
        var mp = window.AudioEngine.getMusicPlayer(cue.id);
        if (mp && mp.duration > 0) dur = mp.duration;
      }
      return dur;
    }

    wrap.addEventListener('pointerdown', function (e) {
      var rect = wrap.getBoundingClientRect();
      if (rect.width <= 0) return;
      var x = e.clientX - rect.left;
      var dur = getDuration();
      var editMode = !document.body.classList.contains('show-mode');

      if (editMode && dur > 0) {
        var startX = ((cue.trimStart || 0) / dur) * rect.width;
        var endSec = cue.trimEnd !== null && cue.trimEnd !== undefined ? cue.trimEnd : dur;
        var endX = (endSec / dur) * rect.width;
        if (Math.abs(x - startX) <= 8) {
          dragging = 'start';
        } else if (Math.abs(x - endX) <= 8) {
          dragging = 'end';
        }
        if (dragging) {
          e.preventDefault();
          if (wrap.setPointerCapture) {
            try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
          }
          return;
        }
      }

      if (cue.type === 'music') {
        var ratio = Math.max(0, Math.min(1, x / rect.width));
        callbacks.onSeekMusic(cue.id, ratio);
      }
    });

    wrap.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var rect = wrap.getBoundingClientRect();
      if (rect.width <= 0) return;
      var dur = getDuration();
      if (!(dur > 0)) return;
      var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      var t = Math.round(ratio * dur * 100) / 100;
      if (dragging === 'start') {
        var maxStart = (cue.trimEnd !== null && cue.trimEnd !== undefined ? cue.trimEnd : dur) - 0.1;
        var nextStart = Math.max(0, Math.min(maxStart, t));
        callbacks.onCueChange(cue.id, { trimStart: nextStart }, true);
      } else if (dragging === 'end') {
        var minEnd = (cue.trimStart || 0) + 0.1;
        var nextEnd = Math.max(minEnd, Math.min(dur, t));
        callbacks.onCueChange(cue.id, { trimEnd: nextEnd >= dur - 0.05 ? null : nextEnd }, true);
      }
    });

    function endDrag() {
      dragging = null;
    }
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);
  }

  function buildDetailsPanel(cue, settings) {
    var panel = el('div', 'cue-details edit-only');
    if (!expandedIds.has(cue.id)) {
      panel.classList.add('hidden');
    }

    // 1. Script & Teleprompter
    var secScript = el('div', 'details-section details-section-full');
    secScript.appendChild(el('div', 'details-heading', 'Script & Teleprompter'));

    var r1 = el('div', 'details-row');
    var fScene = el('label', 'details-field');
    fScene.appendChild(el('span', '', 'Scene / Page'));
    var sceneIn = el('input');
    sceneIn.type = 'text';
    sceneIn.placeholder = 'e.g. Pg 2, P7';
    sceneIn.value = cue.scene || '';
    sceneIn.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { scene: sceneIn.value }, true);
    });
    fScene.appendChild(sceneIn);

    var fColor = el('label', 'details-field');
    fColor.style.maxWidth = '155px';
    fColor.appendChild(el('span', '', 'Color Tag'));
    var colorSel = el('select');
    COLOR_OPTIONS.forEach(function (opt) {
      var o = el('option', '', opt.label);
      o.value = opt.value;
      colorSel.appendChild(o);
    });
    colorSel.value = cue.color || '';
    colorSel.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { color: colorSel.value }, false);
    });
    fColor.appendChild(colorSel);

    var seqCheck = el('label', 'inline-check');
    seqCheck.style.paddingTop = '16px';
    var seqCb = el('input');
    seqCb.type = 'checkbox';
    seqCb.checked = cue.inSequence !== false;
    seqCb.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { inSequence: seqCb.checked }, false);
    });
    seqCheck.appendChild(seqCb);
    seqCheck.appendChild(document.createTextNode('In GO sequence'));

    r1.appendChild(fScene);
    r1.appendChild(fColor);
    r1.appendChild(seqCheck);
    secScript.appendChild(r1);

    var r2 = el('div', 'details-row');
    var fTrigIn = el('label', 'details-field');
    fTrigIn.appendChild(el('span', '', 'GO on (Trigger IN line)'));
    var trigInTa = el('textarea');
    trigInTa.placeholder = 'Exact dialogue line that triggers this cue…';
    trigInTa.value = cue.triggerIn || '';
    trigInTa.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { triggerIn: trigInTa.value }, true);
    });
    fTrigIn.appendChild(trigInTa);

    var fTrigOut = el('label', 'details-field');
    fTrigOut.appendChild(el('span', '', 'Fade / Cut OUT line'));
    var trigOutTa = el('textarea');
    trigOutTa.placeholder = 'Exact line to fade or hard cut…';
    trigOutTa.value = cue.triggerOut || '';
    trigOutTa.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { triggerOut: trigOutTa.value }, true);
    });
    fTrigOut.appendChild(trigOutTa);
    r2.appendChild(fTrigIn);
    r2.appendChild(fTrigOut);
    secScript.appendChild(r2);

    var fNotes = el('label', 'details-field');
    fNotes.appendChild(el('span', '', 'Operator Notes'));
    var notesTa = el('textarea');
    notesTa.placeholder = 'e.g. Nudge to 25%, hold silence after cut…';
    notesTa.value = cue.notes || '';
    notesTa.addEventListener('input', function () {
      callbacks.onCueChange(cue.id, { notes: notesTa.value }, true);
    });
    fNotes.appendChild(notesTa);
    secScript.appendChild(fNotes);
    panel.appendChild(secScript);

    // 2. Playback (Transition & Curve)
    var secPlay = el('div', 'details-section');
    secPlay.appendChild(el('div', 'details-heading', 'Playback'));

    var fTrans = el('label', 'details-field');
    fTrans.appendChild(el('span', '', 'Transition'));
    var transSel = el('select');
    [
      { v: '', l: 'Follow global (' + (cue.type === 'music' ? (settings.autoCrossfade ? 'Crossfade' : 'Layer') : 'Layer') + ')' },
      { v: 'crossfade', l: 'Crossfade others' },
      { v: 'hardcut', l: 'Hard cut all others' },
      { v: 'layer', l: 'Layer (keep others)' }
    ].forEach(function (it) {
      var o = el('option', '', it.l);
      o.value = it.v;
      transSel.appendChild(o);
    });
    transSel.value = cue.transition || '';
    transSel.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { transition: transSel.value || null }, false);
    });
    fTrans.appendChild(transSel);
    secPlay.appendChild(fTrans);

    var fCurve = el('label', 'details-field');
    fCurve.appendChild(el('span', '', 'Fade Curve'));
    var curveSel = el('select');
    [
      { v: '', l: 'Follow global (' + (settings.fadeCurve || 'equalpower') + ')' },
      { v: 'equalpower', l: 'Equal-power' },
      { v: 'scurve', l: 'S-curve' },
      { v: 'linear', l: 'Linear' }
    ].forEach(function (it) {
      var o = el('option', '', it.l);
      o.value = it.v;
      curveSel.appendChild(o);
    });
    curveSel.value = cue.curve || '';
    curveSel.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { curve: curveSel.value || null }, false);
    });
    fCurve.appendChild(curveSel);
    secPlay.appendChild(fCurve);
    panel.appendChild(secPlay);

    // 3. Trim & Auto-End
    var secTrim = el('div', 'details-section');
    secTrim.appendChild(el('div', 'details-heading', 'Trim & Auto-End'));

    var fStart = el('label', 'details-field');
    fStart.appendChild(el('span', '', 'Start (s)'));
    var startWrap = el('div', 'trim-inline');
    var startIn = el('input');
    startIn.type = 'number';
    startIn.min = '0';
    startIn.step = '0.1';
    startIn.value = String(cue.trimStart || 0);
    startIn.addEventListener('input', function () {
      var n = parseFloat(startIn.value);
      callbacks.onCueChange(cue.id, { trimStart: (isFinite(n) && n >= 0) ? n : 0 }, true);
    });
    startWrap.appendChild(startIn);
    if (cue.type === 'music') {
      var setStartBtn = el('button', 'btn-small', '⇤ Playhead');
      setStartBtn.type = 'button';
      setStartBtn.title = 'Set start point to current playhead position';
      setStartBtn.addEventListener('click', function () {
        if (callbacks.onSetTrimFromPlayhead) callbacks.onSetTrimFromPlayhead(cue.id, 'start');
      });
      startWrap.appendChild(setStartBtn);
    }
    fStart.appendChild(startWrap);
    secTrim.appendChild(fStart);

    var fEnd = el('label', 'details-field');
    fEnd.appendChild(el('span', '', 'End (s) — blank = EOF'));
    var endWrap = el('div', 'trim-inline');
    var endIn = el('input');
    endIn.type = 'number';
    endIn.min = '0';
    endIn.step = '0.1';
    endIn.placeholder = cue.duration ? cue.duration.toFixed(1) : 'EOF';
    endIn.value = (cue.trimEnd !== null && cue.trimEnd !== undefined) ? String(cue.trimEnd) : '';
    endIn.addEventListener('input', function () {
      var raw = endIn.value.trim();
      var n = parseFloat(raw);
      callbacks.onCueChange(cue.id, { trimEnd: (raw === '' || !isFinite(n) || n <= 0) ? null : n }, true);
    });
    endWrap.appendChild(endIn);
    if (cue.type === 'music') {
      var setEndBtn = el('button', 'btn-small', '⇥ Playhead');
      setEndBtn.type = 'button';
      setEndBtn.title = 'Set end point to current playhead position';
      setEndBtn.addEventListener('click', function () {
        if (callbacks.onSetTrimFromPlayhead) callbacks.onSetTrimFromPlayhead(cue.id, 'end');
      });
      endWrap.appendChild(setEndBtn);
    }
    fEnd.appendChild(endWrap);
    secTrim.appendChild(fEnd);

    var fEndMode = el('label', 'details-field');
    fEndMode.appendChild(el('span', '', 'At End'));
    var endModeSel = el('select');
    var oFade = el('option', '', 'Fade out');
    oFade.value = 'fade';
    var oCut = el('option', '', 'Hard cut');
    oCut.value = 'cut';
    endModeSel.appendChild(oFade);
    endModeSel.appendChild(oCut);
    endModeSel.value = cue.endMode || 'fade';
    endModeSel.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { endMode: endModeSel.value }, false);
    });
    fEndMode.appendChild(endModeSel);
    secTrim.appendChild(fEndMode);
    panel.appendChild(secTrim);

    // 4. Stage Position (Stereo Pan & Auto-Pan)
    var secPan = el('div', 'details-section details-section-full');
    secPan.appendChild(el('div', 'details-heading', 'Stage Position (Stereo Pan)'));

    var panRow = el('div', 'details-row');
    var panRange = el('input');
    panRange.type = 'range';
    panRange.min = '-100';
    panRange.max = '100';
    panRange.step = '1';
    panRange.style.flex = '1';
    panRange.value = String(Math.round((cue.pan || 0) * 100));
    var panLabel = el('span', 'pan-readout', formatPan(cue.pan || 0));

    function setPanVal(v) {
      var clamped = Math.max(-1, Math.min(1, v));
      panRange.value = String(Math.round(clamped * 100));
      panLabel.textContent = formatPan(clamped);
      callbacks.onCueChange(cue.id, { pan: clamped }, true);
    }

    panRange.addEventListener('input', function () {
      var v = parseInt(panRange.value, 10) / 100;
      panLabel.textContent = formatPan(v);
      callbacks.onCueChange(cue.id, { pan: v }, true);
    });

    var panBtns = el('div', 'pan-btn-group');
    var btnL = el('button', 'btn-small', 'L');
    btnL.type = 'button';
    btnL.addEventListener('click', function () { setPanVal(-1); });
    var btnC = el('button', 'btn-small', 'C');
    btnC.type = 'button';
    btnC.addEventListener('click', function () { setPanVal(0); });
    var btnR = el('button', 'btn-small', 'R');
    btnR.type = 'button';
    btnR.addEventListener('click', function () { setPanVal(1); });
    panBtns.appendChild(btnL);
    panBtns.appendChild(btnC);
    panBtns.appendChild(btnR);

    var sweepCheck = el('label', 'inline-check');
    var sweepCb = el('input');
    sweepCb.type = 'checkbox';
    sweepCb.checked = cue.panEnd !== null && cue.panEnd !== undefined;
    sweepCheck.appendChild(sweepCb);
    sweepCheck.appendChild(document.createTextNode('Auto-pan sweep'));

    panRow.appendChild(panRange);
    panRow.appendChild(panLabel);
    panRow.appendChild(panBtns);
    panRow.appendChild(sweepCheck);
    secPan.appendChild(panRow);

    var sweepRow = el('div', 'details-row' + (sweepCb.checked ? '' : ' hidden'));
    var fPanEnd = el('label', 'details-field');
    var panEndLabelText = el('span', '', 'Sweep to: ' + formatPan(cue.panEnd !== null && cue.panEnd !== undefined ? cue.panEnd : 1));
    fPanEnd.appendChild(panEndLabelText);
    var panEndRange = el('input');
    panEndRange.type = 'range';
    panEndRange.min = '-100';
    panEndRange.max = '100';
    panEndRange.step = '1';
    panEndRange.value = String(Math.round((cue.panEnd !== null && cue.panEnd !== undefined ? cue.panEnd : 1) * 100));
    panEndRange.addEventListener('input', function () {
      var v = parseInt(panEndRange.value, 10) / 100;
      panEndLabelText.textContent = 'Sweep to: ' + formatPan(v);
      callbacks.onCueChange(cue.id, { panEnd: v }, true);
    });
    fPanEnd.appendChild(panEndRange);

    var fPanTime = el('label', 'details-field');
    fPanTime.style.maxWidth = '130px';
    fPanTime.appendChild(el('span', '', 'Over (s)'));
    var panTimeIn = el('input');
    panTimeIn.type = 'number';
    panTimeIn.min = '0.1';
    panTimeIn.max = '120';
    panTimeIn.step = '0.5';
    panTimeIn.value = String(cue.panTime || 5);
    panTimeIn.addEventListener('input', function () {
      var n = parseFloat(panTimeIn.value);
      callbacks.onCueChange(cue.id, { panTime: (isFinite(n) && n > 0) ? n : 5 }, true);
    });
    fPanTime.appendChild(panTimeIn);

    sweepCb.addEventListener('change', function () {
      if (sweepCb.checked) {
        var target = parseInt(panEndRange.value, 10) / 100;
        sweepRow.classList.remove('hidden');
        callbacks.onCueChange(cue.id, { panEnd: target }, false);
      } else {
        sweepRow.classList.add('hidden');
        callbacks.onCueChange(cue.id, { panEnd: null }, false);
      }
    });

    sweepRow.appendChild(fPanEnd);
    sweepRow.appendChild(fPanTime);
    secPan.appendChild(sweepRow);
    panel.appendChild(secPan);

    return {
      panel: panel,
      startIn: startIn,
      endIn: endIn
    };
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
      toggleBtn.addEventListener('click', function () { callbacks.onToggleFx(meta.id); });

      var keyCode = settings.fx && settings.fx[meta.id] ? settings.fx[meta.id].key : null;
      var badge = el('span', 'key-badge ' + (keyCode ? 'assigned' : 'unassigned'),
        keyCode ? window.Keyboard.formatCode(keyCode) : 'No key');
      top.appendChild(toggleBtn);
      top.appendChild(badge);

      var bottom = el('div', 'fx-pad-bottom edit-only');
      var assignBtn = el('button', 'btn-small', 'Assign key');
      assignBtn.type = 'button';
      assignBtn.addEventListener('click', function () { callbacks.onAssignFxKey(meta.id); });
      bottom.appendChild(assignBtn);

      if (keyCode) {
        var clearBtn = el('button', 'btn-small', '×');
        clearBtn.type = 'button';
        clearBtn.title = 'Clear key';
        clearBtn.addEventListener('click', function () { callbacks.onClearFxKey(meta.id); });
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

  function renderPrompterFx(fxState) {
    if (!dom.prompterFx) return;
    dom.prompterFx.innerHTML = '';
    FX_META.forEach(function (meta) {
      var active = !!(fxState && fxState[meta.id]);
      var btn = el('button', 'prompter-fx-chip' + (active ? ' active' : ''), meta.name + (active ? ' ON' : ''));
      btn.type = 'button';
      btn.dataset.fx = meta.id;
      btn.addEventListener('click', function () { callbacks.onToggleFx(meta.id); });
      dom.prompterFx.appendChild(btn);
    });
  }

  function buildCueMetaBadges(cue, meta) {
    if (cue.scene) {
      meta.appendChild(el('span', 'mini-badge', cue.scene));
    }
    if (cue.transition === 'hardcut') {
      meta.appendChild(el('span', 'mini-badge mini-badge-hardcut', 'HARD CUT'));
    } else if (cue.transition === 'layer') {
      meta.appendChild(el('span', 'mini-badge', 'LAYER'));
    }
    var panTag = formatPanShort(cue.pan || 0, cue.panEnd);
    if (panTag) {
      meta.appendChild(el('span', 'mini-badge mini-badge-pan', panTag));
    }
  }

  function buildMusicCard(cue, index, total, settings, playerState) {
    var card = el('div', 'cue-card music-card' + (cue.color ? (' cue-color-' + cue.color) : ''));
    card.dataset.cueId = cue.id;

    var st = playerState || 'stopped';
    if (st === 'fadingIn' || st === 'playing' || st === 'pausing') {
      card.classList.add('is-active');
    }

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
    meta.appendChild(statePill);
    buildCueMetaBadges(cue, meta);
    var fileLabel = el('span', 'cue-filename', cue.fileName || '');
    fileLabel.title = cue.fileName || '';
    meta.appendChild(fileLabel);

    titleBlock.appendChild(nameInput);
    titleBlock.appendChild(meta);

    var badge = el('span', 'key-badge ' + (cue.key ? 'assigned' : 'unassigned'),
      cue.key ? window.Keyboard.formatCode(cue.key) : 'No key');
    badge.title = cue.key ? ('Shortcut: ' + window.Keyboard.formatCode(cue.key) + ' (Shift+' + window.Keyboard.formatCode(cue.key) + ' to stop)') : 'No keyboard shortcut assigned';

    rowTop.appendChild(orderEl);
    rowTop.appendChild(titleBlock);
    rowTop.appendChild(badge);

    // Interactive Waveform row
    var wfRow = el('div', 'waveform-row');
    var wfWrap = el('div', 'waveform-wrap');
    wfWrap.title = 'Click to seek · Drag green/red markers in Edit Mode to trim';
    var wfCanvas = el('canvas', 'waveform-canvas');
    var wfProg = el('div', 'waveform-progress');
    var wfPlayhead = el('div', 'waveform-playhead');
    wfWrap.appendChild(wfCanvas);
    wfWrap.appendChild(wfProg);
    wfWrap.appendChild(wfPlayhead);
    attachWaveformInteractions(wfWrap, wfCanvas, cue);

    var timeLabel = el('span', 'time-label', '0:00 / -0:00');
    wfRow.appendChild(wfWrap);
    wfRow.appendChild(timeLabel);

    // Controls row
    var controls = el('div', 'cue-controls');
    var isPlayablePause = (st === 'playing' || st === 'fadingIn');
    var playBtn = el('button', 'btn-transport btn-play', isPlayablePause ? '⏸ Pause' : '▶ Play');
    playBtn.type = 'button';
    playBtn.addEventListener('click', function () { callbacks.onToggleCue(cue.id); });

    var stopBtn = el('button', 'btn-transport', '■ Stop');
    stopBtn.type = 'button';
    stopBtn.title = 'Stop and rewind to start point';
    stopBtn.addEventListener('click', function () { callbacks.onStopCue(cue.id); });

    var assignBtn = el('button', 'btn-small edit-only', 'Assign key');
    assignBtn.type = 'button';
    assignBtn.addEventListener('click', function () { callbacks.onAssignCueKey(cue.id); });

    controls.appendChild(playBtn);
    controls.appendChild(stopBtn);
    controls.appendChild(assignBtn);

    if (cue.key) {
      var clearKeyBtn = el('button', 'btn-small edit-only', '×');
      clearKeyBtn.type = 'button';
      clearKeyBtn.title = 'Clear key';
      clearKeyBtn.addEventListener('click', function () { callbacks.onClearCueKey(cue.id); });
      controls.appendChild(clearKeyBtn);
    }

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

    var detailsObj = buildDetailsPanel(cue, settings);
    var settingsBtn = el('button', 'btn-small edit-only' + (expandedIds.has(cue.id) ? ' active' : ''), '⚙ Settings');
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', function () {
      if (expandedIds.has(cue.id)) {
        expandedIds.delete(cue.id);
        detailsObj.panel.classList.add('hidden');
        settingsBtn.classList.remove('active');
      } else {
        expandedIds.add(cue.id);
        detailsObj.panel.classList.remove('hidden');
        settingsBtn.classList.add('active');
      }
    });

    var editActions = el('div', 'edit-actions edit-only');
    var upBtn = el('button', 'btn-small', '↑');
    upBtn.type = 'button';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, -1); });
    var downBtn = el('button', 'btn-small', '↓');
    downBtn.type = 'button';
    downBtn.disabled = index === total - 1;
    downBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, 1); });
    var delBtn = el('button', 'btn-small btn-delete', '🗑');
    delBtn.type = 'button';
    delBtn.addEventListener('click', function () { callbacks.onDeleteCue(cue.id); });

    editActions.appendChild(settingsBtn);
    editActions.appendChild(upBtn);
    editActions.appendChild(downBtn);
    editActions.appendChild(delBtn);
    controls.appendChild(editActions);

    card.appendChild(rowTop);
    card.appendChild(wfRow);
    card.appendChild(controls);
    card.appendChild(detailsObj.panel);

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
      wfCanvas: wfCanvas,
      wfProg: wfProg,
      wfPlayhead: wfPlayhead,
      timeLabel: timeLabel,
      badge: badge,
      assignBtn: assignBtn,
      fadeInInput: fiInput,
      fadeOutInput: foInput,
      startIn: detailsObj.startIn,
      endIn: detailsObj.endIn
    });

    if (resizeObserver) resizeObserver.observe(wfCanvas);
    return card;
  }

  function buildSfxCard(cue, index, total, settings, sfxInfo) {
    var card = el('div', 'cue-card sfx-card' + (cue.color ? (' cue-color-' + cue.color) : ''));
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
    meta.appendChild(statusPill);
    buildCueMetaBadges(cue, meta);
    var fileLabel = el('span', 'cue-filename', cue.fileName || '');
    fileLabel.title = cue.fileName || '';
    meta.appendChild(fileLabel);

    titleBlock.appendChild(nameInput);
    titleBlock.appendChild(meta);

    var badge = el('span', 'key-badge ' + (cue.key ? 'assigned' : 'unassigned'),
      cue.key ? window.Keyboard.formatCode(cue.key) : 'No key');
    badge.title = cue.key ? ('Shortcut: ' + window.Keyboard.formatCode(cue.key) + ' (Shift+' + window.Keyboard.formatCode(cue.key) + ' to stop)') : 'No keyboard shortcut assigned';

    rowTop.appendChild(orderEl);
    rowTop.appendChild(titleBlock);
    rowTop.appendChild(badge);

    // Waveform preview (trim handles draggable in Edit Mode)
    var wfRow = el('div', 'waveform-row');
    var wfWrap = el('div', 'waveform-wrap sfx-waveform');
    wfWrap.title = 'Drag green/red markers in Edit Mode to trim';
    var wfCanvas = el('canvas', 'waveform-canvas');
    wfWrap.appendChild(wfCanvas);
    attachWaveformInteractions(wfWrap, wfCanvas, cue);
    wfRow.appendChild(wfWrap);

    var controls = el('div', 'cue-controls');
    var playBtn = el('button', 'btn-transport btn-play', cue.mode === 'toggle' ? (activeCount > 0 ? '■ Stop' : '▶ Start') : '⚡ Trigger');
    playBtn.type = 'button';
    playBtn.addEventListener('click', function () { callbacks.onToggleCue(cue.id); });

    var stopBtn = el('button', 'btn-transport', '■');
    stopBtn.type = 'button';
    stopBtn.title = 'Stop all active plays with fade';
    stopBtn.addEventListener('click', function () { callbacks.onStopCue(cue.id); });

    var assignBtn = el('button', 'btn-small edit-only', 'Assign key');
    assignBtn.type = 'button';
    assignBtn.addEventListener('click', function () { callbacks.onAssignCueKey(cue.id); });

    controls.appendChild(playBtn);
    controls.appendChild(stopBtn);
    controls.appendChild(assignBtn);

    if (cue.key) {
      var clearKeyBtn = el('button', 'btn-small edit-only', '×');
      clearKeyBtn.type = 'button';
      clearKeyBtn.title = 'Clear key';
      clearKeyBtn.addEventListener('click', function () { callbacks.onClearCueKey(cue.id); });
      controls.appendChild(clearKeyBtn);
    }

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

    var duckLabel = el('label', 'inline-check edit-only');
    var duckInput = el('input');
    duckInput.type = 'checkbox';
    duckInput.checked = !!cue.duck;
    duckInput.addEventListener('change', function () {
      callbacks.onCueChange(cue.id, { duck: duckInput.checked }, false);
    });
    duckLabel.appendChild(duckInput);
    duckLabel.appendChild(document.createTextNode('Duck'));
    controls.appendChild(duckLabel);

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

    var detailsObj = buildDetailsPanel(cue, settings);
    var settingsBtn = el('button', 'btn-small edit-only' + (expandedIds.has(cue.id) ? ' active' : ''), '⚙ Settings');
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', function () {
      if (expandedIds.has(cue.id)) {
        expandedIds.delete(cue.id);
        detailsObj.panel.classList.add('hidden');
        settingsBtn.classList.remove('active');
      } else {
        expandedIds.add(cue.id);
        detailsObj.panel.classList.remove('hidden');
        settingsBtn.classList.add('active');
      }
    });

    var editActions = el('div', 'edit-actions edit-only');
    var upBtn = el('button', 'btn-small', '↑');
    upBtn.type = 'button';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, -1); });
    var downBtn = el('button', 'btn-small', '↓');
    downBtn.type = 'button';
    downBtn.disabled = index === total - 1;
    downBtn.addEventListener('click', function () { callbacks.onMoveCue(cue.id, 1); });
    var delBtn = el('button', 'btn-small btn-delete', '🗑');
    delBtn.type = 'button';
    delBtn.addEventListener('click', function () { callbacks.onDeleteCue(cue.id); });

    editActions.appendChild(settingsBtn);
    editActions.appendChild(upBtn);
    editActions.appendChild(downBtn);
    editActions.appendChild(delBtn);
    controls.appendChild(editActions);

    card.appendChild(rowTop);
    card.appendChild(wfRow);
    card.appendChild(controls);
    card.appendChild(detailsObj.panel);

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
      wfCanvas: wfCanvas,
      badge: badge,
      assignBtn: assignBtn,
      fadeOutInput: foInput,
      startIn: detailsObj.startIn,
      endIn: detailsObj.endIn,
      mode: cue.mode || 'oneshot'
    });

    if (resizeObserver) resizeObserver.observe(wfCanvas);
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

  function renderGo(state) {
    var seq = state.cues
      .filter(function (c) { return c.inSequence !== false; })
      .sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); });

    setTextIfChanged(dom.seqCount, String(seq.length));

    // Find standby cue
    var sbIdx = -1;
    var sbCue = null;
    for (var i = 0; i < seq.length; i++) {
      if (seq[i].id === state.standbyId) {
        sbIdx = i;
        sbCue = seq[i];
        break;
      }
    }

    // Slim GO strip above Deck view
    var showStrip = (state.settings.view !== 'go' && seq.length > 0 && sbCue);
    dom.goStrip.classList.toggle('hidden', !showStrip);
    if (showStrip) {
      setTextIfChanged(dom.goStripNum, '#' + (sbIdx + 1));
      setTextIfChanged(dom.goStripName, sbCue.name);
      setTextIfChanged(dom.goStripScene, sbCue.scene ? ('· ' + sbCue.scene) : '');
      setTextIfChanged(dom.goStripTrigger, sbCue.triggerIn ? ('GO on: “' + sbCue.triggerIn + '”') : '');
    }

    // Render GO sequence list
    dom.seqList.innerHTML = '';
    if (seq.length === 0) {
      var empty = el('div', 'empty-state');
      empty.appendChild(el('strong', '', 'No cues in GO sequence'));
      empty.appendChild(document.createTextNode('Add music or SFX in Deck View. Check "In GO sequence" in cue Settings to include them here.'));
      dom.seqList.appendChild(empty);
    } else {
      seq.forEach(function (cue, idx) {
        var mp = cue.type === 'music' && window.AudioEngine ? window.AudioEngine.getMusicPlayer(cue.id) : null;
        var sp = cue.type === 'sfx' && window.AudioEngine ? window.AudioEngine.getSfxPlayer(cue.id) : null;
        var isPlaying = (mp && (mp.state === 'playing' || mp.state === 'fadingIn')) || (sp && sp.voices.size > 0);
        var isPaused = mp && (mp.state === 'paused' || mp.state === 'pausing');
        var isStandby = cue.id === state.standbyId;
        var isDone = state.firedIds && state.firedIds.has(cue.id) && !isPlaying && !isStandby;

        var cls = 'seq-row' + (cue.color ? (' cue-color-' + cue.color) : '');
        if (isStandby) cls += ' is-standby';
        else if (isPlaying) cls += ' is-playing';
        else if (isDone) cls += ' is-done';

        var row = el('div', cls);
        row.dataset.cueId = cue.id;
        row.addEventListener('click', function (e) {
          if (e.target && e.target.closest && e.target.closest('button, input')) return;
          if (callbacks.onSetStandby) callbacks.onSetStandby(cue.id);
        });

        row.appendChild(el('span', 'seq-num', String(idx + 1)));
        row.appendChild(el('span', 'seq-icon', cue.type === 'music' ? '♪' : '⚡'));

        var main = el('div', 'seq-main');
        main.appendChild(el('div', 'seq-name', cue.name));
        var sub = el('div', 'seq-sub');
        if (cue.scene) sub.appendChild(el('span', 'mini-badge', cue.scene));
        if (cue.transition === 'hardcut') sub.appendChild(el('span', 'mini-badge mini-badge-hardcut', 'HARD CUT'));
        var panTag = formatPanShort(cue.pan || 0, cue.panEnd);
        if (panTag) sub.appendChild(el('span', 'mini-badge mini-badge-pan', panTag));
        if (cue.key) sub.appendChild(el('kbd', '', window.Keyboard.formatCode(cue.key)));
        main.appendChild(sub);
        row.appendChild(main);

        var stLabel = 'Ready';
        if (isStandby) stLabel = 'STANDBY';
        else if (mp && mp.state === 'fadingIn') stLabel = 'Fading in';
        else if (isPlaying) stLabel = 'Playing';
        else if (isPaused) stLabel = 'Paused';
        else if (isDone) stLabel = '✓ Done';
        row.appendChild(el('span', 'seq-state', stLabel));

        var vol = el('input', 'seq-vol');
        vol.type = 'range';
        vol.min = '0';
        vol.max = '1';
        vol.step = '0.01';
        vol.value = String(typeof cue.volume === 'number' ? cue.volume : 1);
        vol.title = 'Cue volume';
        vol.addEventListener('input', function () {
          callbacks.onCueChange(cue.id, { volume: parseFloat(vol.value) }, true);
        });
        row.appendChild(vol);

        var actions = el('div', 'seq-actions');
        var stopBtn = el('button', 'btn-small', '■');
        stopBtn.type = 'button';
        stopBtn.title = 'Stop cue';
        stopBtn.addEventListener('click', function () { callbacks.onStopCue(cue.id); });
        actions.appendChild(stopBtn);

        var upBtn = el('button', 'btn-small edit-only', '↑');
        upBtn.type = 'button';
        upBtn.disabled = idx === 0;
        upBtn.addEventListener('click', function () { callbacks.onMoveSeq(cue.id, -1); });
        var dnBtn = el('button', 'btn-small edit-only', '↓');
        dnBtn.type = 'button';
        dnBtn.disabled = idx === seq.length - 1;
        dnBtn.addEventListener('click', function () { callbacks.onMoveSeq(cue.id, 1); });
        var remBtn = el('button', 'btn-small edit-only', '⊘');
        remBtn.type = 'button';
        remBtn.title = 'Remove from GO sequence';
        remBtn.addEventListener('click', function () {
          callbacks.onCueChange(cue.id, { inSequence: false }, false);
        });
        actions.appendChild(upBtn);
        actions.appendChild(dnBtn);
        actions.appendChild(remBtn);
        row.appendChild(actions);

        dom.seqList.appendChild(row);
      });
    }

    // STANDBY card
    if (sbCue) {
      setTextIfChanged(dom.prompterSbName, sbCue.name);
      setTextIfChanged(dom.prompterSbMeta, '#' + (sbIdx + 1) + (sbCue.scene ? (' · ' + sbCue.scene) : ''));
      setTextIfChanged(dom.prompterSbTrigger, sbCue.triggerIn ? ('GO on: “' + sbCue.triggerIn + '”') : 'Ready to GO (no trigger line set)');
      setTextIfChanged(dom.prompterSbNotes, sbCue.notes || '');
      dom.prompterGoBtn.disabled = false;
    } else {
      setTextIfChanged(dom.prompterSbName, 'End of sequence');
      setTextIfChanged(dom.prompterSbMeta, '');
      setTextIfChanged(dom.prompterSbTrigger, 'Click ⟲ Reset or select a cue row');
      setTextIfChanged(dom.prompterSbNotes, '');
      dom.prompterGoBtn.disabled = true;
    }

    // NOW card base info
    var nowCue = null;
    if (state.nowId) {
      for (var j = 0; j < state.cues.length; j++) {
        if (state.cues[j].id === state.nowId) { nowCue = state.cues[j]; break; }
      }
    }
    if (nowCue) {
      setTextIfChanged(dom.prompterNowName, nowCue.name);
      setTextIfChanged(dom.prompterNowOut, nowCue.triggerOut ? ('OUT: “' + nowCue.triggerOut + '”') : '');
      setTextIfChanged(dom.prompterNowNotes, nowCue.notes || '');
    } else {
      setTextIfChanged(dom.prompterNowName, 'No cue fired yet');
      setTextIfChanged(dom.prompterNowOut, '');
      setTextIfChanged(dom.prompterNowNotes, '');
      dom.prompterNowState.className = 'state-pill state-stopped';
      setTextIfChanged(dom.prompterNowState, 'Idle');
      setTextIfChanged(dom.prompterNowRem, '—');
    }

    renderPrompterFx(state.fxState);
  }

  function updatePrompterNow(cue, stateStr, remainingSec) {
    if (!cue || !dom.prompterNowState) return;
    dom.prompterNowState.className = 'state-pill state-' + (stateStr || 'stopped');
    setTextIfChanged(dom.prompterNowState, STATE_LABELS[stateStr] || stateStr || 'Ready');
    if (remainingSec !== null && remainingSec !== undefined && isFinite(remainingSec)) {
      setTextIfChanged(dom.prompterNowRem, '-' + formatTime(remainingSec));
    } else {
      setTextIfChanged(dom.prompterNowRem, '—');
    }
  }

  function render(state) {
    lastRenderState = state;
    if (resizeObserver) resizeObserver.disconnect();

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

    // Draw waveforms after DOM insertion
    state.cues.forEach(function (cue) {
      updateWaveform(cue);
    });

    renderGo(state);
  }

  function updateWaveform(cue) {
    if (!lastRenderState || !cue) return;
    var ref = cue.type === 'music' ? musicRefs.get(cue.id) : sfxRefs.get(cue.id);
    if (!ref || !ref.wfCanvas) return;
    drawCueWaveform(ref.wfCanvas, cue, lastRenderState.settings);
    if (ref.startIn && document.activeElement !== ref.startIn) {
      ref.startIn.value = String(cue.trimStart || 0);
    }
    if (ref.endIn && document.activeElement !== ref.endIn) {
      ref.endIn.value = (cue.trimEnd !== null && cue.trimEnd !== undefined) ? String(cue.trimEnd) : '';
      if (cue.duration) ref.endIn.placeholder = cue.duration.toFixed(1);
    }
  }

  function updatePlayhead(id, pct, isVisible) {
    var ref = musicRefs.get(id);
    if (!ref) return;
    var clamped = Math.max(0, Math.min(100, pct));
    ref.wfProg.style.width = clamped.toFixed(2) + '%';
    ref.wfPlayhead.style.left = clamped.toFixed(2) + '%';
    ref.wfPlayhead.classList.toggle('visible', !!isVisible);
  }

  function updateMusicState(id, stateStr) {
    var ref = musicRefs.get(id);
    if (ref) {
      ref.statePill.className = 'state-pill state-' + stateStr;
      setTextIfChanged(ref.statePill, STATE_LABELS[stateStr] || stateStr);
      var active = (stateStr === 'fadingIn' || stateStr === 'playing' || stateStr === 'pausing');
      ref.card.classList.toggle('is-active', active);
      var showPause = (stateStr === 'playing' || stateStr === 'fadingIn');
      setTextIfChanged(ref.playBtn, showPause ? '⏸ Pause' : '▶ Play');
    }
    if (lastRenderState) renderGo(lastRenderState);
  }

  function updateMusicProgress(id, currentTime, duration, trimStart, effectiveEnd) {
    var ref = musicRefs.get(id);
    if (!ref) return;
    var ts = trimStart || 0;
    var ee = effectiveEnd > ts ? effectiveEnd : duration;
    var elapsed = Math.max(0, currentTime - ts);
    var rem = ee > 0 ? Math.max(0, ee - currentTime) : 0;
    var pct = duration > 0 ? (currentTime / duration) * 100 : 0;
    updatePlayhead(id, pct, currentTime > 0 && duration > 0);
    setTextIfChanged(ref.timeLabel, formatTime(elapsed) + ' / -' + formatTime(rem));
  }

  function updateSfxState(id, info) {
    var ref = sfxRefs.get(id);
    if (ref) {
      applySfxPill(ref.statusPill, info);
      ref.card.classList.toggle('is-active', info.activeCount > 0);
      if (ref.mode === 'toggle') {
        setTextIfChanged(ref.playBtn, info.activeCount > 0 ? '■ Stop' : '▶ Start');
      }
    }
    if (lastRenderState) renderGo(lastRenderState);
  }

  function updateFxState(fxState) {
    FX_META.forEach(function (meta) {
      var ref = fxRefs[meta.id];
      if (!ref) return;
      var active = !!fxState[meta.id];
      ref.pad.classList.toggle('active', active);
      setTextIfChanged(ref.statusEl, active ? 'ON' : 'OFF');
    });
    renderPrompterFx(fxState);
  }

  function updateNowPlaying(name, stateStr, currentTime, duration) {
    if (!name) {
      dom.npState.className = 'np-state state-stopped';
      setTextIfChanged(dom.npState, 'Idle');
      setTextIfChanged(dom.npName, 'No music active');
      setTextIfChanged(dom.npTime, '0:00 / 0:00');
      return;
    }
    dom.npState.className = 'np-state state-' + stateStr;
    setTextIfChanged(dom.npState, STATE_LABELS[stateStr] || stateStr);
    setTextIfChanged(dom.npName, name);
    setTextIfChanged(dom.npTime, formatTime(currentTime) + ' / ' + formatTime(duration));
  }

  function flashElement(elNode) {
    if (!elNode) return;
    elNode.classList.remove('flash');
    void elNode.offsetWidth;
    elNode.classList.add('flash');
    setTimeout(function () { elNode.classList.remove('flash'); }, 220);
  }

  function flashCue(id) {
    var m = musicRefs.get(id);
    if (m) { flashElement(m.card); return; }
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
    renderGo: renderGo,
    updateWaveform: updateWaveform,
    updatePlayhead: updatePlayhead,
    updatePrompterNow: updatePrompterNow,
    hideStartOverlay: hideStartOverlay,
    openLibrary: openLibrary,
    openSoundcheck: openSoundcheck,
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
