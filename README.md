# Bubbles

A soap bubble wand that follows the mouse. Move it and it blows iridescent bubbles that drift upward and pop at the top of the screen.

[![Soap bubble wand demo](bubbles.gif)](https://shaharlondon.github.io/bubbles/)

**[Live demo](https://shaharlondon.github.io/bubbles/)** · [Full video (Bubbles.mov)](Bubbles.mov)

## How it works

- Built with [three.js](https://threejs.org/) 0.169, loaded from a CDN. No build step.
- The scene is drawn at physical scale, so the wand is about 11 cm tall on a desktop screen.
- Bubbles use a physical material with thin-film iridescence and a Fresnel alpha, so they are clear in the middle and colored at the rim.
- The wand tilts with its position on screen and with the speed of the mouse.
- Faster movement blows larger bubbles.

## Use it as a cursor on another page

`bubbles.js` draws on a transparent, full-screen overlay that does not block clicks. Add it to any page and the wand replaces the cursor; the click point is the center of the large ring.

```html
<script type="module">
  import { initBubbles } from './bubbles.js';
  initBubbles();
</script>
```

`initBubbles()` resolves to `false` on touch devices, on screens narrower than 1024 px, and when WebGL is unavailable. In those cases the page keeps its normal cursor.

## Run locally

The module has to be served over HTTP; opening `index.html` directly from disk will not load it.

```bash
python3 -m http.server
```

Then open http://localhost:8000.
