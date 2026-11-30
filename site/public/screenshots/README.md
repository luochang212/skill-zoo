# Landing page screenshots

Captured on 2026-11-30 from the desktop frontend at commit `1daf64d`.

| File | View |
| --- | --- |
| `screenshot-1.webp` | Local skill library with agent filters, favorites, archives, and repositories |
| `screenshot-2.webp` | Discover with the Anatomy banner and curated repositories |
| `screenshot-3.webp` | The illustrative `design-review` skill with an expanded file tree and a split Markdown preview |

Both website languages share the same Chinese-language images. The images use
the real React UI in Chromium with mocked Tauri IPC. Local skill records,
and editor content are illustrative.
Banners and curated repository metadata come from `src-tauri/resources/`. Captures used
no personal skill files, credentials, or home paths.

Capture at 1100 × 700 CSS pixels, 2× pixel density, and light theme. Export
2200 × 1400 lossless WebP images. The browser captures exclude native
window decorations.

Regenerate each image’s 660px and 1440px WebP variants from the full-size
export. When replacing the images, keep their dimensions aligned with the carousel
aspect ratio in `site/src/scripts/carousel.js` and `site/src/styles/global.css`.
Check both website languages at desktop and mobile widths.
