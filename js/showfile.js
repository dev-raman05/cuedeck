(function () {
  'use strict';

  var MAGIC = 'CUEDECK1';
  var HEADER_SIZE = 12; // 8 bytes magic + 4 bytes uint32 LE manifest length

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
      cueEntries.push({
        type: c.type,
        name: c.name,
        fileName: c.fileName || '',
        key: c.key || null,
        volume: typeof c.volume === 'number' ? c.volume : 1,
        fadeIn: c.fadeIn !== undefined ? c.fadeIn : null,
        fadeOut: c.fadeOut !== undefined ? c.fadeOut : null,
        loop: !!c.loop,
        mode: c.mode || 'oneshot',
        duck: !!c.duck,
        order: typeof c.order === 'number' ? c.order : i,
        blobOffset: offset,
        blobSize: size,
        blobType: bType
      });
      if (b) {
        blobs.push(b);
      }
      offset += size;
    }

    var manifest = {
      format: 'cuedeck',
      version: 1,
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

        var cues = manifest.cues.map(function (entry) {
          var start = dataStart + (entry.blobOffset || 0);
          var end = start + (entry.blobSize || 0);
          var blob = fileOrBlob.slice(start, end, entry.blobType || 'application/octet-stream');
          return {
            type: entry.type,
            name: entry.name,
            fileName: entry.fileName || '',
            key: entry.key || null,
            volume: typeof entry.volume === 'number' ? entry.volume : 1,
            fadeIn: entry.fadeIn !== undefined ? entry.fadeIn : null,
            fadeOut: entry.fadeOut !== undefined ? entry.fadeOut : null,
            loop: !!entry.loop,
            mode: entry.mode || 'oneshot',
            duck: !!entry.duck,
            order: typeof entry.order === 'number' ? entry.order : 0,
            blob: blob
          };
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
