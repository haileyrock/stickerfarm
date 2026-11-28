/*
 * sticker.js — turns a photo of a pen doodle into a cartoon sticker.
 *
 * Pipeline:
 *   photo -> ink mask (adaptive threshold, removes paper lighting)
 *         -> despeckle -> crop to doodle
 *         -> thicken + wobble lines (marker look)
 *         -> optional pastel fill inside closed shapes (slightly misregistered)
 *         -> white die-cut sticker border + thin outline
 */
const Sticker = (() => {
  const INK = '#23202e';
  const TARGET = 460;   // longest side of the doodle inside the sticker
  const PAD = 38;       // room for border + wobble

  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  /* ---------- ink extraction ---------- */

  function boxBlur(src, w, h, r) {
    const W = w + 1;
    const I = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += src[y * w + x];
        I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const sum = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
        out[y * w + x] = sum / ((x1 - x0) * (y1 - y0));
      }
    }
    return out;
  }

  function removeSpecks(mask, w, h, minArea) {
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    const comp = new Int32Array(w * h);
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || seen[s]) continue;
      let sp = 0, n = 0;
      stack[sp++] = s; seen[s] = 1;
      while (sp) {
        const p = stack[--sp];
        comp[n++] = p;
        const x = p % w, y = (p / w) | 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (mask[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; }
          }
        }
      }
      if (n < minArea) for (let i = 0; i < n; i++) mask[comp[i]] = 0;
    }
  }

  // thr: how much darker than local paper a pixel must be to count as ink (0..1)
  function extractInk(src, thr) {
    const w = src.width, h = src.height;
    const data = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }
    // Two-pass paper estimate: ignore ink on the second pass so dense doodles don't skew it.
    const R = Math.round(Math.max(w, h) / 12);
    const bg1 = boxBlur(gray, w, h, R);
    const clipped = new Float32Array(w * h);
    for (let i = 0; i < clipped.length; i++) clipped[i] = Math.max(gray[i], bg1[i]);
    const bg = boxBlur(clipped, w, h, R);

    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) {
      mask[i] = bg[i] > 50 && gray[i] < bg[i] * (1 - thr) ? 1 : 0;
    }
    removeSpecks(mask, w, h, Math.max(14, Math.round(w * h * 0.00004)));
    return { mask, w, h };
  }

  function bounds(mask, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x]) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /* ---------- canvas helpers ---------- */

  // Grow a canvas' opaque shape by r px (round brush) — used for thickness, fill closing, borders.
  function dilate(src, r) {
    const out = makeCanvas(src.width, src.height);
    const c = out.getContext('2d');
    const rings = r > 6 ? [r, r * 0.66, r * 0.33] : [r];
    for (const rr of rings) {
      const n = Math.max(8, Math.ceil(rr * 4));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        c.drawImage(src, Math.cos(a) * rr, Math.sin(a) * rr);
      }
    }
    c.drawImage(src, 0, 0);
    return out;
  }

  function tint(canvas, color) {
    const c = canvas.getContext('2d');
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.globalCompositeOperation = 'source-over';
    return canvas;
  }

  // Strip-shift the image so straight lines wiggle like a hand drew them.
  function wobble(src, amp, seed) {
    if (amp <= 0) return src;
    const w = src.width, h = src.height, step = 5;
    const a = makeCanvas(w, h), ac = a.getContext('2d');
    for (let y = 0; y < h; y += step) {
      const dx = amp * (Math.sin(y * 0.045 + seed) + 0.5 * Math.sin(y * 0.13 + seed * 2.3));
      ac.drawImage(src, 0, y, w, step, dx, y, w, step);
    }
    const b = makeCanvas(w, h), bc = b.getContext('2d');
    for (let x = 0; x < w; x += step) {
      const dy = amp * (Math.sin(x * 0.05 + seed * 1.7) + 0.5 * Math.sin(x * 0.12 + seed * 0.6));
      bc.drawImage(a, x, 0, step, h, x, dy, step, h);
    }
    return b;
  }

  // Pixels reachable from the canvas border through (nearly) transparent pixels.
  function outsideMask(imgData, w, h, alphaThr = 10) {
    const d = imgData.data;
    const out = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let sp = 0;
    const push = (p) => { if (!out[p] && d[p * 4 + 3] < alphaThr) { out[p] = 1; stack[sp++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < w * (h - 1)) push(p + w);
    }
    return out;
  }

  function fillHolesWhite(canvas) {
    const w = canvas.width, h = canvas.height, c = canvas.getContext('2d');
    const img = c.getImageData(0, 0, w, h);
    const out = outsideMask(img, w, h);
    const d = img.data;
    for (let i = 0; i < out.length; i++) {
      if (!out[i]) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
    }
    c.putImageData(img, 0, 0);
  }

  // Number the enclosed (non-ink, non-outside) areas, then grow each label over the
  // line-closing band so painted color reaches right up to the pen lines.
  function labelRegions(img, out, w, h, grow) {
    const d = img.data;
    const lab = new Uint16Array(w * h);
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    const members = new Int32Array(w * h);
    const minArea = 60;
    let count = 0;
    for (let s = 0; s < lab.length; s++) {
      if (seen[s] || out[s] || d[s * 4 + 3] >= 10) continue;
      let sp = 0, n = 0;
      stack[sp++] = s; seen[s] = 1;
      while (sp) {
        const p = stack[--sp];
        members[n++] = p;
        const x = p % w;
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < w * (h - 1) ? p + w : -1];
        for (const q of nb) {
          if (q >= 0 && !seen[q] && !out[q] && d[q * 4 + 3] < 10) { seen[q] = 1; stack[sp++] = q; }
        }
      }
      if (n >= minArea && count < 65535) {
        count++;
        for (let i = 0; i < n; i++) lab[members[i]] = count;
      }
    }
    for (let pass = 0; pass < grow + 1; pass++) {
      const prev = lab.slice();
      for (let p = 0; p < lab.length; p++) {
        if (prev[p] || out[p]) continue;
        const x = p % w;
        const v = (x > 0 && prev[p - 1]) || (x < w - 1 && prev[p + 1]) || (p >= w && prev[p - w]) || (p < w * (h - 1) && prev[p + w]);
        if (v) lab[p] = v;
      }
    }
    return { labels: lab, count };
  }

  /* ---------- main entry ---------- */

  /**
   * @param {HTMLCanvasElement} photo   cropped camera frame
   * @param {{sens:number, wobble:number, thick:number, ink:string, fill:string|null, regionFills:Object, seed:number}} opts
   * @returns {HTMLCanvasElement|null}  sticker, or null if no ink found
   */
  function build(photo, opts) {
    const { mask, w, h } = extractInk(photo, opts.sens);
    const box = bounds(mask, w, h);
    if (!box) return null;

    // 1. ink-only canvas at photo resolution, cropped to the doodle
    const crop = makeCanvas(box.w, box.h);
    const cc = crop.getContext('2d');
    const img = cc.createImageData(box.w, box.h);
    const ink = opts.ink || INK;
    const r = parseInt(ink.slice(1, 3), 16), g = parseInt(ink.slice(3, 5), 16), b = parseInt(ink.slice(5, 7), 16);
    for (let y = 0; y < box.h; y++) {
      for (let x = 0; x < box.w; x++) {
        if (mask[(y + box.y) * w + x + box.x]) {
          const o = (y * box.w + x) * 4;
          img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
        }
      }
    }
    cc.putImageData(img, 0, 0);

    // 2. scale to sticker size (with padding around)
    const scale = Math.min(2, TARGET / Math.max(box.w, box.h));
    const sw = Math.round(box.w * scale), sh = Math.round(box.h * scale);
    const base = makeCanvas(sw + PAD * 2, sh + PAD * 2);
    const bc = base.getContext('2d');
    bc.imageSmoothingQuality = 'high';
    bc.drawImage(crop, PAD, PAD, sw, sh);
    // strengthen alpha lost to downscaling
    const bi = bc.getImageData(0, 0, base.width, base.height);
    for (let i = 3; i < bi.data.length; i += 4) bi.data[i] = Math.min(255, bi.data[i] * 1.8);
    bc.putImageData(bi, 0, 0);

    // 3. marker-thick, wobbly lines
    const thick = dilate(base, opts.thick ?? 1.5);
    const lines = wobble(thick, opts.wobble, opts.seed);

    // 4. body = fill (under) + lines (over)
    const body = makeCanvas(base.width, base.height);
    const bodyC = body.getContext('2d');

    // Enclosed shapes ("regions") can each get their own color.
    const close = 5;
    const closed = dilate(thick, close);
    const W = closed.width, H = closed.height;
    const cData = closed.getContext('2d').getImageData(0, 0, W, H);
    const out = outsideMask(cData, W, H);
    const { labels, count } = labelRegions(cData, out, W, H, close);
    const overrides = opts.regionFills || {};

    if (opts.fill || Object.values(overrides).some(Boolean)) {
      const fill = makeCanvas(W, H);
      const fc = fill.getContext('2d');
      const fi = fc.createImageData(W, H);
      const rgbCache = {};
      const rgb = (hex) => rgbCache[hex] || (rgbCache[hex] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)));
      for (let i = 0; i < labels.length; i++) {
        const id = labels[i];
        if (!id) continue;
        const col = overrides[id] !== undefined ? overrides[id] : opts.fill;
        if (!col) continue;
        const [cr, cg, cb] = rgb(col);
        fi.data[i * 4] = cr; fi.data[i * 4 + 1] = cg; fi.data[i * 4 + 2] = cb; fi.data[i * 4 + 3] = 255;
      }
      fc.putImageData(fi, 0, 0);

      // paint the "outside" region, grow it back by `close` so the fill stops at the outer line
      const outC = makeCanvas(W, H);
      const oc = outC.getContext('2d');
      const oi = oc.createImageData(W, H);
      for (let i = 0; i < out.length; i++) if (out[i]) oi.data[i * 4 + 3] = 255;
      oc.putImageData(oi, 0, 0);
      const outGrown = dilate(outC, close);

      fc.globalCompositeOperation = 'destination-out';
      fc.drawImage(outGrown, 0, 0);
      fc.drawImage(thick, 0, 0); // fill only goes *between* lines, not under them
      fc.globalCompositeOperation = 'source-over';

      // hand-printed look: fill wiggles independently and sits a little off-register
      bodyC.drawImage(wobble(fill, opts.wobble, opts.seed + 11), 2, 2);
    }
    bodyC.drawImage(lines, 0, 0);

    // 5. die-cut sticker border
    const halo = tint(dilate(body, 13), '#ffffff');
    fillHolesWhite(halo);
    const edge = tint(dilate(halo, 1.8), '#cdc5b8');

    const final = makeCanvas(base.width, base.height);
    const fcx = final.getContext('2d');
    fcx.drawImage(edge, 0, 0);
    fcx.drawImage(halo, 0, 0);
    fcx.drawImage(body, 0, 0);
    final.regions = labels;   // per-pixel region id (0 = none), for tap-to-color
    final.regionCount = count;
    return final;
  }

  return { build };
})();
