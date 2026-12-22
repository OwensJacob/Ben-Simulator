import { defineConfig } from 'vite';

// Relative asset paths so the build works under GitHub Pages' /Ben-Simulator/ path.
// es2022 for top-level await, which lets main.js pause between loading steps to draw the loading bar.
export default defineConfig({ base: './', build: { target: 'es2022' } });
