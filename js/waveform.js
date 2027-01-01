(function () {
  'use strict';

  function computePeaks(blob, buckets) {
    var count = buckets || 600;
    var OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) {
      return Promise.reject(new Error('OfflineAudioContext not supported'));
    }

    var arrPromise = (blob && typeof blob.arrayBuffer === 'function')
      ? blob.arrayBuffer()
      : new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = function () { reject(reader.error || new Error('Failed to read blob')); };
          reader.readAsArrayBuffer(blob);
        });

    return arrPromise.then(function (arrBuf) {
      var offCtx = new OfflineCtx(1, 44100, 44100);
      return offCtx.decodeAudioData(arrBuf);
    }).then(function (audioBuf) {
      var duration = audioBuf.duration || 0;
      var numCh = audioBuf.numberOfChannels || 1;
      var channels = [];
      for (var ch = 0; ch < numCh; ch++) {
        channels.push(audioBuf.getChannelData(ch));
      }
      var totalSamples = channels[0] ? channels[0].length : 0;
      var peaks = new Array(count);
      var blockSize = totalSamples > 0 ? totalSamples / count : 0;
      var globalMax = 0;

      for (var i = 0; i < count; i++) {
        if (totalSamples === 0) {
          peaks[i] = 0;
          continue;
        }
        var start = Math.floor(i * blockSize);
        var end = Math.min(totalSamples, Math.max(start + 1, Math.floor((i + 1) * blockSize)));
        var step = Math.max(1, Math.floor((end - start) / 256));
        var maxVal = 0;
        for (var chIdx = 0; chIdx < numCh; chIdx++) {
          var data = channels[chIdx];
          for (var j = start; j < end; j += step) {
            var v = Math.abs(data[j]);
            if (v > maxVal) maxVal = v;
          }
        }
        peaks[i] = maxVal;
        if (maxVal > globalMax) globalMax = maxVal;
      }

      if (globalMax > 0) {
        for (var p = 0; p < count; p++) {
          peaks[p] = Math.round((peaks[p] / globalMax) * 1000) / 1000;
        }
      }

      return { peaks: peaks, duration: duration };
    });
  }

  function draw(canvas, opts) {
    if (!canvas || typeof canvas.getContext !== 'function') return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    opts = opts || {};
    var peaks = opts.peaks;
    var duration = opts.duration || 0;
    var trimStart = typeof opts.trimStart === 'number' && opts.trimStart > 0 ? opts.trimStart : 0;
    var trimEnd = (typeof opts.trimEnd === 'number' && opts.trimEnd > trimStart) ? opts.trimEnd : duration;
    var fadeIn = typeof opts.fadeIn === 'number' && opts.fadeIn > 0 ? opts.fadeIn : 0;
    var fadeOut = typeof opts.fadeOut === 'number' && opts.fadeOut > 0 ? opts.fadeOut : 0;
    var color = opts.color || '#f59e0b';

    var dpr = window.devicePixelRatio || 1;
    var cssW = canvas.clientWidth || 300;
    var cssH = canvas.clientHeight || 40;
    var targetW = Math.max(1, Math.round(cssW * dpr));
    var targetH = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    ctx.clearRect(0, 0, targetW, targetH);

    // Subtle dark background
    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, targetW, targetH);

    if (peaks === null || peaks === undefined) {
      ctx.fillStyle = '#6c7280';
      ctx.font = Math.round(11 * dpr) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Analyzing…', targetW / 2, targetH / 2);
      return;
    }

    if (!Array.isArray(peaks) || peaks.length === 0) {
      ctx.fillStyle = '#6c7280';
      ctx.font = Math.round(11 * dpr) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No waveform', targetW / 2, targetH / 2);
      return;
    }

    // Center baseline
    var midY = targetH / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, midY - 0.5, targetW, 1);

    // Mirrored waveform bars
    var n = peaks.length;
    var barW = targetW / n;
    var drawW = Math.max(1, barW * 0.72);
    var maxAmp = (targetH * 0.44);
    ctx.fillStyle = color;
    for (var i = 0; i < n; i++) {
      var amp = Math.max(0.02, peaks[i]) * maxAmp;
      var x = i * barW;
      ctx.fillRect(x, midY - amp, drawW, amp * 2);
    }

    if (duration > 0) {
      var startX = Math.max(0, Math.min(targetW, (trimStart / duration) * targetW));
      var endX = Math.max(startX, Math.min(targetW, (trimEnd / duration) * targetW));

      // Fade-in triangle overlay inside trimmed region
      if (fadeIn > 0.01) {
        var fiW = Math.min(endX - startX, (fadeIn / duration) * targetW);
        ctx.fillStyle = 'rgba(12, 12, 16, 0.52)';
        ctx.beginPath();
        ctx.moveTo(startX, 0);
        ctx.lineTo(startX + fiW, 0);
        ctx.lineTo(startX, targetH);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.beginPath();
        ctx.moveTo(startX, targetH);
        ctx.lineTo(startX + fiW, 0);
        ctx.stroke();
      }

      // Fade-out triangle overlay inside trimmed region
      if (fadeOut > 0.01) {
        var foW = Math.min(endX - startX, (fadeOut / duration) * targetW);
        ctx.fillStyle = 'rgba(12, 12, 16, 0.52)';
        ctx.beginPath();
        ctx.moveTo(endX - foW, 0);
        ctx.lineTo(endX, 0);
        ctx.lineTo(endX, targetH);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.beginPath();
        ctx.moveTo(endX - foW, 0);
        ctx.lineTo(endX, targetH);
        ctx.stroke();
      }

      // Dim trimmed-out regions
      ctx.fillStyle = 'rgba(8, 8, 12, 0.72)';
      if (startX > 0) {
        ctx.fillRect(0, 0, startX, targetH);
      }
      if (endX < targetW) {
        ctx.fillRect(endX, 0, targetW - endX, targetH);
      }

      // Green start handle marker
      var markerW = Math.max(2, Math.round(2 * dpr));
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(Math.max(0, startX - markerW / 2), 0, markerW, targetH);
      ctx.fillRect(Math.max(0, startX), 0, Math.round(7 * dpr), Math.round(6 * dpr));

      // Red end handle marker
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(Math.min(targetW - markerW, endX - markerW / 2), 0, markerW, targetH);
      ctx.fillRect(Math.max(0, endX - Math.round(7 * dpr)), 0, Math.round(7 * dpr), Math.round(6 * dpr));
    }
  }

  window.Waveform = {
    computePeaks: computePeaks,
    draw: draw
  };
})();
