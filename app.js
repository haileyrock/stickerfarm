/* app.js — camera capture, sticker review, and the draggable board */
(() => {
  const $ = (s) => document.querySelector(s);
  const STORE_KEY = 'doodle-stickers-board-v1';
  const INKS = ['#23202e', '#2f5fd0', '#d63c3c', '#1f8a5b', '#7a3fc4', '#8a5a2b'];
  const FILLS = [null, '#ffd166', '#ff8fa3', '#7ee0b0', '#7cc6fe', '#b9a2ff', '#ffa86b'];

  /* ---------- tiny helpers ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- drawing ideas ---------- */
  const IDEAS = [
    'a snail wearing a tiny top hat', 'a cat riding a skateboard', 'a sleepy cloud with a nightcap',
    'a frog sipping tea', 'a penguin in sunglasses', 'a ghost afraid of a mouse', 'a pizza slice with legs, running late',
    'a fish carrying an umbrella', 'a mushroom house with a chimney', 'a robot watering a houseplant',
    'a banana in a bow tie', 'a duck wearing a life jacket in a bathtub', 'a cactus giving a hug',
    'a dog driving a tiny car', 'a snowman melting on vacation', 'a rocket made of a coffee cup',
    'a whale balancing a beach ball', 'an owl with big glasses reading a book', 'a donut with sprinkles and a mustache',
    'a turtle with a cozy house on its shell', 'a bee carrying a giant flower', 'a cupcake wearing a crown',
    'a tree with a swing and a birdhouse', 'a sun in sunglasses eating ice cream', 'a snail racing a ladybug',
    'a carrot superhero with a cape', 'a teapot pouring a rainbow', 'a pig flying with balloons',
    'a moon in pajamas holding a teddy bear', 'a strawberry riding a bicycle', 'a ladybug in a tiny sports car',
    'a monster hiding under a bed', 'an apple with a worm in a hard hat', 'a lighthouse with a sleepy face',
    'a dinosaur eating a cupcake', 'a heart with arms doing yoga', 'a bird wearing earmuffs',
    'an egg cracking open with a surprise inside', 'a mouse holding a giant slice of cheese', 'a pumpkin with a goofy grin and a scarf',
    'a spaghetti monster with meatball eyes', 'a toaster launching toast like a rocket', 'a llama in a sweater',
    'a worm skateboarding on a pencil', 'a jellyfish with a party hat', 'a sock puppet with a mohawk',
    'a hot dog on a surfboard', 'a bunny wearing roller skates', 'a cloud raining confetti',
    'a squirrel hoarding one huge acorn', 'a lemon making a sour face', 'a goldfish in a fancy bowl palace',
    'a hippo in a tutu', 'a paper plane carrying a tiny passenger', 'a potato with a tiny crown',
    'a crab playing a guitar', 'a giraffe wearing a long scarf', 'a robot cat with a laser pointer',
    'an octopus juggling teacups', 'a pear dancing with a banana', 'a flower yawning in the morning',
  ];
  let ideaBag = [];
  function nextIdea() {
    if (!ideaBag.length) ideaBag = [...IDEAS].sort(() => Math.random() - 0.5); // no repeats until all used
    return ideaBag.pop();
  }
  let currentIdea = '';
  function setIdeaText(text) {
    currentIdea = text;
    $('#idea-word').textContent = text;
    $('#idea-text').hidden = false;
    $('#idea-bar').classList.add('open');
  }

  /* 60-second challenge: draw the prompt on screen before the clock runs out */
  const CHALLENGE_SECS = 60;
  let challengeTimer = null;

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.22, 0.44].forEach((t, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i === 2 ? 880 : 660;
        g.gain.setValueAtTime(0.15, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.18);
        o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
      });
    } catch { /* audio is optional */ }
  }

  const TIMER_LABEL = '⏱ Race the clock: 60s';

  function stopChallenge() {
    clearInterval(challengeTimer);
    challengeTimer = null;
    $('#idea-clock').hidden = true;
    $('#idea-timer-btn').textContent = TIMER_LABEL;
  }

  function runClock(endAt) {
    const clock = $('#idea-clock');
    clock.hidden = false;
    clock.className = '';
    $('#idea-timer-btn').textContent = '✕ Stop';
    const tick = () => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      clock.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
      clock.classList.toggle('urgent', left <= 10 && left > 0);
      if (left === 0) {
        clearInterval(challengeTimer);
        challengeTimer = null;
        clock.textContent = 'Time!';
        clock.classList.add('done');
        $('#idea-timer-btn').textContent = TIMER_LABEL;
        beep();
        toast('⏱ Time’s up! Hold your drawing up and snap it.');
      }
    };
    clearInterval(challengeTimer);
    tick();
    challengeTimer = setInterval(tick, 250);
  }

  function rollIdea() {
    stopChallenge();
    setIdeaText(nextIdea());
  }
  function startChallenge() {
    if (!currentIdea) setIdeaText(nextIdea());
    runClock(Date.now() + CHALLENGE_SECS * 1000);
  }
  $('#idea-btn').addEventListener('click', rollIdea);
  $('#idea-next').addEventListener('click', rollIdea);
  $('#idea-timer-btn').addEventListener('click', () => (challengeTimer ? stopChallenge() : startChallenge()));

  /* ---------- tabs ---------- */
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'capture') { if (!captured) startCamera(); } else stopCamera();
    if (name === 'board') renderBoard();
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  /* ---------- camera ---------- */
  const video = $('#video');
  let stream = null;

  async function startCamera() {
    $('#cam-msg').hidden = true;
    if (stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      return camError('Camera not available here (needs https or localhost). You can still upload a photo.');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
    } catch (e) {
      stream = null;
      camError(e.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow it in your browser settings, or upload a photo instead.'
        : 'Couldn’t start the camera. You can upload a photo instead.');
    }
  }
  function stopCamera() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }
  function camError(msg) {
    const m = $('#cam-msg');
    m.textContent = msg;
    m.hidden = false;
  }
  video.addEventListener('loadedmetadata', () => {
    $('#camera-wrap').style.setProperty('--ar', video.videoWidth / video.videoHeight);
  });

  /* ---------- capture ---------- */
  let captured = null;         // canvas holding the photo of the paper
  let seed = 0;
  const opts = { sens: 0.2, wobble: 1.6, thick: 1.5, ink: INKS[0], fill: FILLS[1], brush: FILLS[1], regionFills: {} };

  function snap() {
    if (!stream || !video.videoWidth) return toast('Camera isn’t ready yet.');
    const vw = video.videoWidth, vh = video.videoHeight;
    const inset = 0.06; // must match #guide inset in CSS
    const sx = vw * inset, sy = vh * inset, sw = vw * (1 - inset * 2), sh = vh * (1 - inset * 2);
    const k = Math.min(1, 900 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const f = $('#flash');
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
    beginReview(c);
  }

  function fromFile(file) {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      beginReview(c);
    };
    img.onerror = () => toast('Couldn’t read that image.');
    img.src = URL.createObjectURL(file);
  }

  $('#snap').addEventListener('click', snap);
  $('#file').addEventListener('change', (e) => { fromFile(e.target.files[0]); e.target.value = ''; });
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && $('#view-capture').classList.contains('active') && !captured && e.target === document.body) {
      e.preventDefault(); snap();
    }
  });

  /* ---------- review ---------- */
  let result = null;
  let rafPending = false;

  /* crop: normalized 0..1 rectangle over the captured photo */
  let crop = { x: 0, y: 0, w: 1, h: 1 };
  const cropper = $('#cropper'), cropBox = $('#crop-box'), cropImg = $('#crop-img');

  function croppedPhoto() {
    if (crop.x === 0 && crop.y === 0 && crop.w === 1 && crop.h === 1) return captured;
    const sx = Math.round(crop.x * captured.width), sy = Math.round(crop.y * captured.height);
    const sw = Math.max(8, Math.round(crop.w * captured.width)), sh = Math.max(8, Math.round(crop.h * captured.height));
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    c.getContext('2d').drawImage(captured, sx, sy, sw, sh, 0, 0, sw, sh);
    return c;
  }

  function placeCropBox() {
    cropBox.style.left = crop.x * 100 + '%';
    cropBox.style.top = crop.y * 100 + '%';
    cropBox.style.width = crop.w * 100 + '%';
    cropBox.style.height = crop.h * 100 + '%';
  }

  let cropBefore = '';
  function styleCropButton(on) {
    const b = $('#crop-toggle');
    b.textContent = on ? '✓ Done cropping' : '✂ Crop';
    b.classList.toggle('primary', on);
    b.classList.toggle('ghost', !on);
    $('#crop-hint').hidden = !on;
  }
  function setCropMode(on) {
    cropper.hidden = !on;
    $('#preview').hidden = on;
    $('#no-ink').hidden = on || !!result;
    styleCropButton(on);
    if (on) {
      cropBefore = JSON.stringify(crop);
      cropImg.width = captured.width; cropImg.height = captured.height;
      cropImg.getContext('2d').drawImage(captured, 0, 0);
      placeCropBox();
    } else {
      if (JSON.stringify(crop) !== cropBefore) opts.regionFills = {}; // shapes changed, painted parts no longer line up
      renderPreview();
    }
  }
  $('#crop-toggle').addEventListener('click', () => setCropMode(cropper.hidden));

  cropBox.addEventListener('pointerdown', (e) => {
    const handle = e.target.dataset.h || 'move';
    e.preventDefault();
    cropBox.setPointerCapture(e.pointerId);
    const r = cropper.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, c0 = { ...crop };
    const MIN = 0.08;
    const move = (ev) => {
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      let { x, y, w, h } = c0;
      if (handle === 'move') {
        x = Math.min(1 - w, Math.max(0, x + dx));
        y = Math.min(1 - h, Math.max(0, y + dy));
      } else {
        if (handle.includes('w')) { const nx = Math.min(x + w - MIN, Math.max(0, x + dx)); w += x - nx; x = nx; }
        if (handle.includes('e')) w = Math.min(1 - x, Math.max(MIN, w + dx));
        if (handle.includes('n')) { const ny = Math.min(y + h - MIN, Math.max(0, y + dy)); h += y - ny; y = ny; }
        if (handle.includes('s')) h = Math.min(1 - y, Math.max(MIN, h + dy));
      }
      crop = { x, y, w, h };
      placeCropBox();
    };
    const up = () => {
      cropBox.removeEventListener('pointermove', move);
      cropBox.removeEventListener('pointerup', up);
      cropBox.removeEventListener('pointercancel', up);
    };
    cropBox.addEventListener('pointermove', move);
    cropBox.addEventListener('pointerup', up);
    cropBox.addEventListener('pointercancel', up);
  });

  function beginReview(canvas) {
    captured = canvas;
    crop = { x: 0, y: 0, w: 1, h: 1 };
    opts.regionFills = {};
    cropper.hidden = true; $('#preview').hidden = false; styleCropButton(false);
    seed = Math.random() * 100;
    stopCamera();
    $('#camera-panel').hidden = true;
    $('#review').hidden = false;
    renderPreview();
  }

  function renderPreview() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (!captured) return;
      result = Sticker.build(croppedPhoto(), { ...opts, seed });
      $('#no-ink').hidden = !!result;
      $('#add').disabled = !result;
      const p = $('#preview');
      if (!result) { p.width = 1; p.height = 1; return; }
      p.width = result.width; p.height = result.height;
      p.getContext('2d').drawImage(result, 0, 0);
    });
  }

  function leaveReview() {
    captured = null; result = null;
    $('#review').hidden = true;
    $('#camera-panel').hidden = false;
  }


  $('#thick').addEventListener('input', (e) => { opts.thick = +e.target.value; renderPreview(); });

  function makeSwatches(container, colors, key, label) {
    colors.forEach((color) => {
      const b = document.createElement('button');
      b.className = 'swatch' + (color === opts[key] ? ' on' : '') + (color ? '' : ' none');
      if (color) b.style.background = color;
      b.title = color ? label + ' ' + color : 'No ' + label.toLowerCase();
      b.addEventListener('click', () => {
        opts[key] = color;
        container.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === b));
        renderPreview();
      });
      container.appendChild(b);
    });
  }
  makeSwatches($('#swatches'), FILLS, 'brush', 'Fill');

  // Fill colors: pick a brush color, then tap a shape on the sticker to paint just that part.
  $('#fill-all').addEventListener('click', () => {
    opts.fill = opts.brush;
    opts.regionFills = {};
    renderPreview();
  });

  function regionAt(canvas, x, y) {
    const lab = canvas.regions;
    if (!lab) return 0;
    const w = canvas.width, h = canvas.height;
    for (let rad = 0; rad <= 12; rad++) {      // forgiving: taps on a line pick the nearest shape
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          const px = x + dx, py = y + dy;
          if (px < 0 || py < 0 || px >= w || py >= h) continue;
          const id = lab[py * w + px];
          if (id) return id;
        }
      }
    }
    return 0;
  }

  $('#preview').addEventListener('click', (e) => {
    if (!result) return;
    const p = e.currentTarget, r = p.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) * p.width / r.width);
    const y = Math.floor((e.clientY - r.top) * p.height / r.height);
    const id = regionAt(result, x, y);
    if (!id) return toast('Tap inside a closed shape to color it.');
    opts.regionFills = { ...opts.regionFills, [id]: opts.brush };
    renderPreview();
  });
  makeSwatches($('#ink-swatches'), INKS, 'ink', 'Pen');

  $('#retake').addEventListener('click', () => { leaveReview(); startCamera(); });
  $('#add').addEventListener('click', () => {
    if (!result) return;
    const item = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
      src: result.toDataURL('image/png'),
      w: result.width / 2,                       // display width in CSS px at scale 1
      h: result.height / 2,
      x: 0.3 + Math.random() * 0.4,
      y: 0.3 + Math.random() * 0.4,
      scale: 1,
      rot: (Math.random() - 0.5) * 12,
      z: nextZ(),
    };
    checkpoint();
    board.push(item);
    if (!save()) { board.pop(); past.pop(); updateHistoryButtons(); return; }
    selectedId = item.id;
    leaveReview();
    showTab('board');
    toast('Sticker added!');
  });

  /* ---------- board state ---------- */
  const IMG_PREFIX = 'data:image/png;base64,';
  const clamp = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

  // Everything from storage or the network goes through here (never trust incoming data).
  function cleanItem(it) {
    if (!it || typeof it.id !== 'string' || typeof it.src !== 'string' || !it.src.startsWith(IMG_PREFIX)) return null;
    return {
      id: it.id.slice(0, 64), src: it.src,
      w: clamp(it.w, 20, 1200, 200), h: clamp(it.h, 20, 1200, 200),
      x: clamp(it.x, 0, 1, 0.5), y: clamp(it.y, 0, 1, 0.5),
      scale: clamp(it.scale, 0.3, 4, 1), rot: clamp(it.rot, -100000, 100000, 0), z: clamp(it.z, 0, 1e9, 1),
    };
  }
  const loadPersonal = () => {
    try { return (JSON.parse(localStorage.getItem(STORE_KEY)) || []).map(cleanItem).filter(Boolean); } catch { return []; }
  };

  let board = loadPersonal();
  let selectedId = null;

  /* ---------- undo ---------- */
  const past = [];
  const MAX_HISTORY = 60;
  const snapshot = () => board.map((s) => ({ ...s }));   // image data strings are shared, so this is cheap

  function checkpoint(before = snapshot()) {   // call before changing the board
    past.push(before);
    if (past.length > MAX_HISTORY) past.shift();
    updateHistoryButtons();
  }
  function undo() {
    if (!past.length) return;
    board = past.pop();
    if (!board.some((s) => s.id === selectedId)) selectedId = null;
    save(); renderBoard(); updateHistoryButtons();
  }
  function updateHistoryButtons() { $('#undo').disabled = !past.length; }
  $('#undo').addEventListener('click', undo);
  updateHistoryButtons();

  const nextZ = () => board.reduce((m, s) => Math.max(m, s.z), 0) + 1;

  function save() {
    updateCount();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(board));
      return true;
    } catch {
      toast('Board is full — delete a few stickers to save more.');
      return false;
    }
  }
  function updateCount() {
    const c = $('#count');
    c.textContent = board.length;
    c.hidden = !board.length;
  }

  /* ---------- board rendering ---------- */
  const boardEl = $('#board');

  function applyStyle(el, s) {
    el.style.left = s.x * 100 + '%';
    el.style.top = s.y * 100 + '%';
    el.style.width = s.w * s.scale + 'px';
    el.style.transform = `translate(-50%, -50%) rotate(${s.rot}deg)`;
    el.style.zIndex = s.z;
  }

  function mountSticker(s) {
    const el = document.createElement('div');
    el.className = 'sticker' + (s.id === selectedId ? ' selected' : '');
    el.dataset.id = s.id;
    const img = new Image();
    img.src = s.src; img.alt = 'sticker'; img.draggable = false;
    const del = document.createElement('button');
    del.className = 'del'; del.title = 'Delete'; del.textContent = '×';
    const handle = document.createElement('span');
    handle.className = 'handle'; handle.title = 'Drag to resize / rotate';
    el.append(img, del, handle);
    applyStyle(el, s);
    boardEl.appendChild(el);
    return el;
  }

  function renderBoard() {
    boardEl.querySelectorAll('.sticker').forEach((n) => n.remove());
    $('#empty').hidden = board.length > 0;
    updateCount();
    board.forEach(mountSticker);
  }

  function select(id) {
    selectedId = id;
    boardEl.querySelectorAll('.sticker').forEach((n) => n.classList.toggle('selected', n.dataset.id === id));
  }

  boardEl.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.sticker');
    if (!el) { select(null); return; }
    const s = board.find((b) => b.id === el.dataset.id);
    if (!s) return;

    if (e.target.classList.contains('del')) {
      checkpoint();
      board = board.filter((b) => b !== s);
      el.remove(); save();
      $('#empty').hidden = board.length > 0;
      return;
    }

    select(s.id);
    s.z = nextZ(); el.style.zIndex = s.z;
    el.setPointerCapture(e.pointerId);
    e.preventDefault();

    const rect = boardEl.getBoundingClientRect();
    const r0 = el.getBoundingClientRect();
    const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
    const before = snapshot();
    const start = { px: e.clientX, py: e.clientY, x: s.x, y: s.y, scale: s.scale, rot: s.rot };
    const startDist = Math.hypot(e.clientX - cx, e.clientY - cy) || 1;
    const startAng = Math.atan2(e.clientY - cy, e.clientX - cx);
    const mode = e.target.classList.contains('handle') ? 'xform' : 'drag';

    const move = (ev) => {
      if (mode === 'drag') {
        s.x = Math.min(1, Math.max(0, start.x + (ev.clientX - start.px) / rect.width));
        s.y = Math.min(1, Math.max(0, start.y + (ev.clientY - start.py) / rect.height));
      } else {
        const d = Math.hypot(ev.clientX - cx, ev.clientY - cy);
        s.scale = Math.min(4, Math.max(0.3, start.scale * d / startDist));
        s.rot = start.rot + (Math.atan2(ev.clientY - cy, ev.clientX - cx) - startAng) * 180 / Math.PI;
      }
      applyStyle(el, s);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      const o = before.find((b) => b.id === s.id);
      if (o && (o.x !== s.x || o.y !== s.y || o.scale !== s.scale || o.rot !== s.rot)) checkpoint(before);
      save();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });

  document.addEventListener('keydown', (e) => {
    if (!$('#view-board').classList.contains('active') || e.target.closest('input, textarea, dialog')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
      checkpoint();
      board = board.filter((b) => b.id !== selectedId);
      selectedId = null; save(); renderBoard();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  });

  $('#new').addEventListener('click', () => showTab('capture'));
  $('#clear').addEventListener('click', () => {
    if (board.length && confirm('Remove all stickers from the board?')) {
      checkpoint();
      board = []; selectedId = null; save(); renderBoard();
    }
  });

  /* ---------- export board as PNG ---------- */
  $('#export').addEventListener('click', async () => {
    if (!board.length) return toast('Nothing to save yet.');
    const W = boardEl.clientWidth, H = boardEl.clientHeight, DPR = 2;
    const c = document.createElement('canvas');
    c.width = W * DPR; c.height = H * DPR;
    const g = c.getContext('2d');
    g.scale(DPR, DPR);
    g.fillStyle = '#fbf6ec'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(120,100,70,.18)';
    for (let x = 12; x < W; x += 24) for (let y = 12; y < H; y += 24) g.fillRect(x, y, 2, 2);

    const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
    for (const s of [...board].sort((a, b) => a.z - b.z)) {
      const img = await load(s.src);
      const w = s.w * s.scale, h = s.h * s.scale;
      g.save();
      g.translate(s.x * W, s.y * H);
      g.rotate(s.rot * Math.PI / 180);
      g.shadowColor = 'rgba(40,30,20,.28)'; g.shadowBlur = 10; g.shadowOffsetY = 4;
      g.drawImage(img, -w / 2, -h / 2, w, h);
      g.restore();
    }
    const a = document.createElement('a');
    a.download = 'sticker-farm-board.png';
    a.href = c.toDataURL('image/png');
    a.click();
  });

  /* ---------- init ---------- */
  updateCount();
  startCamera();
})();
