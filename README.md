# 🌱 Sticker Farm

Hold a doodle up to your camera, snap it, and turn it into a cartoon die-cut sticker. Arrange your stickers on a digital board.

Everything runs in the browser. Photos are never uploaded, and your board is saved in your browser's local storage.

## Features

- **Snap to capture:** use the camera with a capture button (no auto-detect), or upload a photo instead.
- **Doodle → sticker:** picks out your pen lines (even in uneven light), makes them marker-thick and slightly wobbly, and adds a white die-cut border with a drop shadow.
- **Customize:** pen thickness, pen color, and fill color. Pick a color and tap any closed shape on the sticker to paint just that part, or fill everything at once.
- **Crop:** trim paper edges, shadows or stray marks before the sticker is made.
- **Board:** drag, resize and rotate stickers. Undo your last move (button or Ctrl/⌘+Z), delete, clear, and save the whole board as a PNG.
- **Out of ideas?** Get a silly drawing prompt, reroll it, or race a 60-second clock.

## Run it

It's plain HTML, CSS and JavaScript, with no build step and nothing to install.

```bash
cd magic
python3 -m http.server 8000
```

Then open http://localhost:8000.

The camera only works on `localhost` or over https. Opening `index.html` directly from disk may block it, and a local network address (like `http://192.168.x.x`) will too. Uploading a photo works everywhere.

### Host it (free)

Because it's static, you can publish it with GitHub Pages: **Settings → Pages**, choose the `main` branch and the root folder. You get an https link that works on phones, camera included.

## Tips for good captures

- Use a dark pen on plain white paper.
- Fill the dashed frame with the paper so table edges and shadows stay out.
- Use good, even light and hold the paper flat.
- For fills to work, a shape's outline needs to be closed (small gaps are forgiven).

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page structure |
| `style.css` | Styling |
| `app.js` | Camera, review screen (crop, colors), board, undo, prompts and timer |
| `sticker.js` | The doodle-to-sticker image pipeline |
| `server.js`, `package.json` | Leftover from an experimental shared-board feature. The app doesn't use them. |
