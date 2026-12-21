(function () {
  'use strict';

  var DB_NAME = 'cuedeck';
  var DB_VERSION = 2;
  var STORE_SHOWS = 'shows';
  var STORE_CUES = 'cues';
  var STORE_META = 'meta';
  var STORE_LEGACY_SETTINGS = 'settings';

  var dbPromise = null;

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        var tx = e.target.transaction;
        var oldVersion = e.oldVersion;

        var cuesStore;
        if (!db.objectStoreNames.contains(STORE_CUES)) {
          cuesStore = db.createObjectStore(STORE_CUES, { keyPath: 'id' });
        } else {
          cuesStore = tx.objectStore(STORE_CUES);
        }

        if (!cuesStore.indexNames.contains('showId')) {
          cuesStore.createIndex('showId', 'showId', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_SHOWS)) {
          db.createObjectStore(STORE_SHOWS, { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }

        // Migrate v1 single-show data into v2 multi-show schema
        if (oldVersion === 1 && db.objectStoreNames.contains(STORE_LEGACY_SETTINGS)) {
          var settingsStore = tx.objectStore(STORE_LEGACY_SETTINGS);
          var getReq = settingsStore.get('settings');
          getReq.onsuccess = function () {
            var s = getReq.result || null;
            var now = Date.now();
            var showId = makeId();
            var show = {
              id: showId,
              name: (s && s.showName) || 'My Show',
              settings: s,
              createdAt: now,
              updatedAt: now,
              lastOpenedAt: now
            };
            tx.objectStore(STORE_SHOWS).put(show);
            tx.objectStore(STORE_META).put(showId, 'lastShowId');

            var cursorReq = tx.objectStore(STORE_CUES).openCursor();
            cursorReq.onsuccess = function (ev) {
              var cursor = ev.target.result;
              if (!cursor) return;
              var val = cursor.value;
              val.showId = showId;
              cursor.update(val);
              cursor.continue();
            };
          };
        }
      };

      req.onsuccess = function (e) {
        resolve(e.target.result);
      };

      req.onerror = function (e) {
        dbPromise = null;
        reject(e.target.error || new Error('Failed to open IndexedDB'));
      };
    });
    return dbPromise;
  }

  function withTx(storeNames, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeNames, mode);
        var out;
        try {
          out = fn(tx);
        } catch (err) {
          tx.abort();
          reject(err);
          return;
        }
        tx.oncomplete = function () {
          resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
        };
        tx.onerror = function () {
          reject(tx.error || new Error('IndexedDB transaction failed'));
        };
        tx.onabort = function () {
          reject(tx.error || new Error('IndexedDB transaction aborted'));
        };
      });
    });
  }

  function listShows() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([STORE_SHOWS, STORE_CUES], 'readonly');
        var showsReq = tx.objectStore(STORE_SHOWS).getAll();
        var shows = [];
        var counts = {};

        showsReq.onsuccess = function () {
          shows = showsReq.result || [];
          shows.forEach(function (s) {
            counts[s.id] = { musicCount: 0, sfxCount: 0 };
          });

          var idx = tx.objectStore(STORE_CUES).index('showId');
          var cursorReq = idx.openCursor();
          cursorReq.onsuccess = function (ev) {
            var cursor = ev.target.result;
            if (!cursor) return;
            var cue = cursor.value;
            if (!counts[cue.showId]) {
              counts[cue.showId] = { musicCount: 0, sfxCount: 0 };
            }
            if (cue.type === 'music') counts[cue.showId].musicCount++;
            else counts[cue.showId].sfxCount++;
            cursor.continue();
          };
        };

        tx.oncomplete = function () {
          var enriched = shows.map(function (s) {
            var c = counts[s.id] || { musicCount: 0, sfxCount: 0 };
            return Object.assign({}, s, {
              musicCount: c.musicCount,
              sfxCount: c.sfxCount
            });
          });
          enriched.sort(function (a, b) {
            var ta = a.lastOpenedAt || a.updatedAt || 0;
            var tb = b.lastOpenedAt || b.updatedAt || 0;
            return tb - ta;
          });
          resolve(enriched);
        };

        tx.onerror = function () {
          reject(tx.error || new Error('Failed to list shows'));
        };
      });
    });
  }

  function getShow(id) {
    return withTx(STORE_SHOWS, 'readonly', function (tx) {
      return tx.objectStore(STORE_SHOWS).get(id);
    }).then(function (val) {
      return val || null;
    });
  }

  function putShow(show) {
    return withTx(STORE_SHOWS, 'readwrite', function (tx) {
      return tx.objectStore(STORE_SHOWS).put(show);
    });
  }

  function deleteShow(id) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction([STORE_SHOWS, STORE_CUES], 'readwrite');
        tx.objectStore(STORE_SHOWS).delete(id);

        var idx = tx.objectStore(STORE_CUES).index('showId');
        var range = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(id) : id;
        var cursorReq = idx.openCursor(range);
        cursorReq.onsuccess = function (ev) {
          var cursor = ev.target.result;
          if (!cursor) return;
          cursor.delete();
          cursor.continue();
        };

        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('Failed to delete show')); };
        tx.onabort = function () { reject(tx.error || new Error('Delete show aborted')); };
      });
    });
  }

  function getCuesForShow(showId) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_CUES, 'readonly');
        var idx = tx.objectStore(STORE_CUES).index('showId');
        var req = idx.getAll(showId);
        var rows = [];
        req.onsuccess = function () {
          rows = req.result || [];
        };
        tx.oncomplete = function () {
          rows.sort(function (a, b) {
            return (a.order || 0) - (b.order || 0);
          });
          resolve(rows);
        };
        tx.onerror = function () {
          reject(tx.error || new Error('Failed to load cues for show'));
        };
      });
    });
  }

  function putCue(cue) {
    if (!cue || !cue.showId) {
      return Promise.reject(new Error('Cue must have a showId'));
    }
    return withTx(STORE_CUES, 'readwrite', function (tx) {
      return tx.objectStore(STORE_CUES).put(cue);
    });
  }

  function deleteCue(id) {
    return withTx(STORE_CUES, 'readwrite', function (tx) {
      return tx.objectStore(STORE_CUES).delete(id);
    });
  }

  function duplicateShow(id, newName) {
    return Promise.all([getShow(id), getCuesForShow(id)]).then(function (results) {
      var orig = results[0];
      var origCues = results[1] || [];
      if (!orig) {
        throw new Error('Show not found');
      }
      var now = Date.now();
      var newShowId = makeId();
      var clonedSettings = orig.settings ? JSON.parse(JSON.stringify(orig.settings)) : {};
      clonedSettings.showName = newName;

      var newShow = {
        id: newShowId,
        name: newName,
        settings: clonedSettings,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now
      };

      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction([STORE_SHOWS, STORE_CUES], 'readwrite');
          tx.objectStore(STORE_SHOWS).put(newShow);
          var cuesStore = tx.objectStore(STORE_CUES);
          origCues.forEach(function (c) {
            var copy = {
              id: makeId(),
              showId: newShowId,
              type: c.type,
              name: c.name,
              fileName: c.fileName,
              blob: c.blob,
              key: c.key || null,
              volume: typeof c.volume === 'number' ? c.volume : 1,
              fadeIn: c.fadeIn !== undefined ? c.fadeIn : null,
              fadeOut: c.fadeOut !== undefined ? c.fadeOut : null,
              loop: !!c.loop,
              mode: c.mode || 'oneshot',
              duck: !!c.duck,
              order: typeof c.order === 'number' ? c.order : 0
            };
            cuesStore.put(copy);
          });
          tx.oncomplete = function () { resolve(newShow); };
          tx.onerror = function () { reject(tx.error || new Error('Failed to duplicate show')); };
          tx.onabort = function () { reject(tx.error || new Error('Duplicate show aborted')); };
        });
      });
    });
  }

  function getMeta(key) {
    return withTx(STORE_META, 'readonly', function (tx) {
      return tx.objectStore(STORE_META).get(key);
    }).then(function (val) {
      return val !== undefined ? val : null;
    });
  }

  function setMeta(key, value) {
    return withTx(STORE_META, 'readwrite', function (tx) {
      return tx.objectStore(STORE_META).put(value, key);
    });
  }

  window.CueStorage = {
    open: open,
    listShows: listShows,
    getShow: getShow,
    putShow: putShow,
    deleteShow: deleteShow,
    getCuesForShow: getCuesForShow,
    putCue: putCue,
    deleteCue: deleteCue,
    duplicateShow: duplicateShow,
    getMeta: getMeta,
    setMeta: setMeta,
    makeId: makeId
  };
})();
