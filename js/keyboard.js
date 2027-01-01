(function () {
  'use strict';

  var captureCb = null;
  var handlers = null;
  var lastEscapeTime = 0;

  var RESERVED = ['Space', 'Escape', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown'];

  var SPECIAL_LABELS = {
    Space: 'Space',
    Escape: 'Esc',
    Enter: 'Enter',
    NumpadEnter: 'Num ↵',
    Tab: 'Tab',
    Backspace: 'Bksp',
    Delete: 'Del',
    Insert: 'Ins',
    Home: 'Home',
    End: 'End',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    NumpadAdd: 'Num +',
    NumpadSubtract: 'Num -',
    NumpadMultiply: 'Num *',
    NumpadDivide: 'Num /',
    NumpadDecimal: 'Num .'
  };

  function formatCode(code) {
    if (!code) return '—';
    if (SPECIAL_LABELS[code]) return SPECIAL_LABELS[code];
    if (code.indexOf('Key') === 0) return code.slice(3);
    if (code.indexOf('Digit') === 0) return code.slice(5);
    if (code.indexOf('Numpad') === 0) return 'Num ' + code.slice(6);
    if (/^F\d+$/.test(code)) return code;
    return code;
  }

  function isEditableTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  function capture(callback) {
    captureCb = callback;
  }

  function cancelCapture() {
    if (captureCb) {
      var cb = captureCb;
      captureCb = null;
      cb(null, { cancelled: true });
    }
  }

  function isCapturing() {
    return !!captureCb;
  }

  function init(opts) {
    handlers = opts || {};

    // Blur buttons on pointerup so Space/Enter never accidentally re-click a focused button
    window.addEventListener('pointerup', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (btn) {
        setTimeout(function () { btn.blur(); }, 0);
      }
    }, true);

    window.addEventListener('keyup', function (e) {
      if (e.code === 'Space' && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
    }, true);

    window.addEventListener('keydown', function (e) {
      // Allow start overlay / modals to intercept before anything else if configured
      if (handlers.onAnyKeyDown && handlers.onAnyKeyDown(e) === true) {
        return;
      }

      // Key-assign capture mode
      if (captureCb) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelCapture();
          return;
        }
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        if (RESERVED.indexOf(e.code) !== -1) {
          e.preventDefault();
          e.stopPropagation();
          if (handlers.onReservedKey) {
            handlers.onReservedKey(formatCode(e.code) + ' is reserved (GO / standby / toggle / stop)');
          }
          return;
        }
        // Ignore pure modifier presses during key assignment
        if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        var cb = captureCb;
        captureCb = null;
        cb(e.code, { cancelled: false });
        return;
      }

      // Typing in fields: allow Escape to blur, otherwise ignore
      if (isEditableTarget(e.target)) {
        if (e.code === 'Escape') {
          e.target.blur();
          e.preventDefault();
        }
        return;
      }

      // Ignore repeats and browser modifier shortcuts
      if (e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Reserved: Escape (fade out all; double-tap within 1s = hard stop)
      if (e.code === 'Escape') {
        e.preventDefault();
        var now = Date.now();
        var isHard = (now - lastEscapeTime) <= 1000;
        lastEscapeTime = now;
        if (handlers.onPanic) handlers.onPanic(isHard);
        return;
      }

      // Reserved: Space (toggle last-used or first music cue)
      if (e.code === 'Space') {
        e.preventDefault();
        if (handlers.onSpace) handlers.onSpace();
        return;
      }

      // Reserved: Enter / NumpadEnter (Sequential GO)
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        if (handlers.onGo) handlers.onGo();
        return;
      }

      // Reserved: ArrowDown / ArrowUp (Standby next / prev)
      if (e.code === 'ArrowDown') {
        e.preventDefault();
        if (handlers.onStandbyNext) handlers.onStandbyNext();
        return;
      }
      if (e.code === 'ArrowUp') {
        e.preventDefault();
        if (handlers.onStandbyPrev) handlers.onStandbyPrev();
        return;
      }

      // Mapped keys (with Shift = stop that cue)
      if (handlers.onKey) {
        var handled = handlers.onKey(e.code, !!e.shiftKey);
        if (handled) {
          e.preventDefault();
        }
      }
    }, true);
  }

  window.Keyboard = {
    init: init,
    capture: capture,
    cancelCapture: cancelCapture,
    isCapturing: isCapturing,
    formatCode: formatCode,
    RESERVED: RESERVED
  };
})();
