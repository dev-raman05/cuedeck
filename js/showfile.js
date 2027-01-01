(function () {
  'use strict';

  var MAGIC = 'CUEDECK1';
  var HEADER_SIZE = 12; // 8 bytes magic + 4 bytes uint32 LE manifest length
  var EXCLUDED_CUE_KEYS = {
    blob: true,
    id: true,
    showId: true,
    peaks: true,
    duration: true
  };

  function getMagicBytes() {
    var bytes = new Uint8Array(8);
    for (var i = 0; i < 8; i++) {
      bytes[i] = MAGIC.charCodeAt(i);
    }
    return bytes;
  }

  function sanitizeFileName(name) {
    var cleaned = String(name || 'show').replace(/[\\/:*?"<>|]+/g, '_').trim();
    return cleaned || 'show';
  }

  function buildShowFile(show, cues) {
    var encoder = new TextEncoder();
    var offset = 0;
    var cueEntries = [];
    var blobs = [];

    for (var i = 0; i < cues.length; i++) {
      var c = cues[i];
      var b = c.blob;
      var size = b ? b.size : 0;
      var bType = (b && b.type) ? b.type : 'application/octet-stream';

      var entry = {};
      var keys = Object.keys(c);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (EXCLUDED_CUE_KEYS[key]) continue;
        entry[key] = c[key];
      }
      if (entry.order === undefined) entry.order = i;
      if (entry.fileName === undefined) entry.fileName = '';
      if (entry.key === undefined) entry.key = null;
      entry.blobOffset = offset;
      entry.blobSize = size;
      entry.blobType = bType;

      cueEntries.push(entry);
      if (b) {
        blobs.push(b);
      }
      offset += size;
    }

    var manifest = {
      format: 'cuedeck',
      version: 2,
      app: 'CueDeck',
      show: {
        name: (show && show.name) || 'Untitled Show',
        settings: (show && show.settings) ? JSON.parse(JSON.stringify(show.settings)) : {}
      },
      cues: cueEntries
    };

    var jsonBytes = encoder.encode(JSON.stringify(manifest));
    var lenBuf = new ArrayBuffer(4);
    new DataView(lenBuf).setUint32(0, jsonBytes.byteLength, true);

    var parts = [getMagicBytes(), new Uint8Array(lenBuf), jsonBytes].concat(blobs);
    return new Blob(parts, { type: 'application/octet-stream' });
  }

  function parseShowFile(fileOrBlob) {
    if (!fileOrBlob || fileOrBlob.size < HEADER_SIZE) {
      return Promise.reject(new Error('Not a CueDeck show file'));
    }

    return fileOrBlob.slice(0, HEADER_SIZE).arrayBuffer().then(function (headerBuf) {
      var headerBytes = new Uint8Array(headerBuf);
      for (var i = 0; i < 8; i++) {
        if (headerBytes[i] !== MAGIC.charCodeAt(i)) {
          throw new Error('Not a CueDeck show file');
        }
      }
      var manifestLen = new DataView(headerBuf).getUint32(8, true);
      var dataStart = HEADER_SIZE + manifestLen;
      if (manifestLen === 0 || dataStart > fileOrBlob.size) {
        throw new Error('Corrupted CueDeck show file');
      }

      return fileOrBlob.slice(HEADER_SIZE, dataStart).arrayBuffer().then(function (manifestBuf) {
        var decoder = new TextDecoder('utf-8');
        var manifest = JSON.parse(decoder.decode(manifestBuf));
        if (!manifest || manifest.format !== 'cuedeck' || !manifest.show || !Array.isArray(manifest.cues)) {
          throw new Error('Invalid CueDeck manifest');
        }
        if (manifest.version !== 1 && manifest.version !== 2) {
          throw new Error('Unsupported CueDeck show file version');
        }

        var cues = manifest.cues.map(function (entry) {
          var start = dataStart + (entry.blobOffset || 0);
          var end = start + (entry.blobSize || 0);
          var blob = fileOrBlob.slice(start, end, entry.blobType || 'application/octet-stream');

          var cue = {};
          var keys = Object.keys(entry);
          for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            if (key === 'blobOffset' || key === 'blobSize' || key === 'blobType') continue;
            cue[key] = entry[key];
          }
          // Legacy v1 defaults
          cue.fileName = cue.fileName || '';
          cue.key = cue.key || null;
          cue.volume = typeof cue.volume === 'number' ? cue.volume : 1;
          cue.fadeIn = cue.fadeIn !== undefined ? cue.fadeIn : null;
          cue.fadeOut = cue.fadeOut !== undefined ? cue.fadeOut : null;
          cue.loop = !!cue.loop;
          cue.mode = cue.mode || 'oneshot';
          cue.duck = !!cue.duck;
          cue.order = typeof cue.order === 'number' ? cue.order : 0;
          cue.blob = blob;
          return cue;
        });

        return {
          show: {
            name: manifest.show.name || 'Imported Show',
            settings: manifest.show.settings || {}
          },
          cues: cues
        };
      });
    });
  }

  function downloadBlob(blob, fileName) {
    var safe = sanitizeFileName(fileName);
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = safe;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 10000);
  }

  window.ShowFile = {
    buildShowFile: buildShowFile,
    parseShowFile: parseShowFile,
    downloadBlob: downloadBlob,
    sanitizeFileName: sanitizeFileName
  };
})();
