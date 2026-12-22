<div align="center">

<img src="public/nebula-pdf.png" alt="Nebula PDF logo" height="120" />

# Nebula PDF


**Read, annotate, reorganize, sign and redact PDFs — privately, in your browser.**

An installable, offline-capable Progressive Web App, also available as a desktop app for Windows, macOS and Linux. No uploads, no accounts, no server: your documents never leave your device.

[Live app](https://colinnebula.github.io/nebula-pdf-reader/) · [Report a bug](https://github.com/ColinNebula/nebula-pdf-reader/issues) · [Support the project](#-support-the-project)

</div>

<img width="1344" height="863" alt="npdf-screenshot_01" src="https://github.com/user-attachments/assets/e4914527-01f5-460f-b387-10d4bd59f3f2" />

---

## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [Using the app](#using-the-app)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Install as an app (PWA)](#install-as-an-app-pwa)
- [Desktop app (Electron)](#desktop-app-electron)
- [Privacy](#privacy)
- [Limitations](#limitations)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Deployment](#deployment)
- [Roadmap](#roadmap)
- [Support the project](#-support-the-project)
- [Author](#author)
- [License](#license)

## Features

### Reading
- Continuous-scroll viewer with lazy page rendering, so large documents stay responsive
- Zoom from 25% to 400% with buttons, `Ctrl` + `+`/`-`, or `Ctrl` + mouse wheel, plus **fit to width**
- Crisp rendering on high-DPI screens
- Selectable and copyable text via a real text layer
- **Search** across the whole document, with the matching pages listed, next/previous navigation and highlighted hits
- Page thumbnail sidebar with live "current page" tracking
- Open files with the file picker, by drag and drop, or through the OS ("Open with") once installed

### Page management
Everything works on a single page or a multi-page selection (click, `Ctrl`-click, `Shift`-click in the thumbnail sidebar).

| Action | Details |
| --- | --- |
| **Reorder** | Drag thumbnails, or use the move up/down buttons |
| **Rotate** | 90° left or right |
| **Delete** | Remove selected pages (a PDF must keep at least one) |
| **Duplicate** | Copy pages in place |
| **Insert blank page** | Matches the size of the neighbouring page |
| **Merge** | Append the pages of another PDF |
| **Extract / split** | Save the selected pages as a new PDF |

### Annotation
- **Highlight**: drag a rectangle, or select text and press **Highlight text**
- **Freehand drawing**
- **Shapes**: rectangle, ellipse, line, arrow
- **Text boxes** with adjustable size and colour, with wrapping
- **Sticky notes**: text on a yellow background
- **Images**: insert PNG, JPEG, or other formats (converted automatically)
- **Signatures**: draw one on a pad, and it is cropped and placed as a movable image
- Select, move and resize any annotation; change its colour, stroke width or font size; delete with `Del`
- Annotations stay editable until you save; they are drawn into the exported PDF at that point

### Editing existing text
- Choose **Edit text**, click any line of text in the PDF, type the replacement and press `Enter` (`Esc` cancels). Clear the text to delete it
- The original text is **removed from the page content**, not just covered, so it no longer shows up in search, copy/paste or text extraction. Surrounding text does not move
- The replacement keeps the original position, size and colour, and uses the closest standard font (Helvetica, Times or Courier, with bold/italic matched)
- Edited text can be re-edited, moved, recoloured or resized, and every step is undoable. Typing the original text back restores it
- If an original run can't be removed safely (for example, text drawn inside a nested form object), it is covered with a background-coloured box instead and you get a warning

### Editing existing images
- Choose **Edit image**, then click any image on the page. It is outlined and selected
- **Move or resize** it by dragging (the aspect ratio is kept), **Replace…** it with another PNG, JPEG or other image file (it is fitted inside the original frame without stretching), or **Remove** it (`Del`)
- Edits happen in the page content itself: the original picture is taken out of the file, including its data, not just painted over. Transparency, rotation and flips of the original placement are preserved
- **Reset** puts the original back, and every step is undoable
- Images drawn inside a nested form object, or merged into groups by the PDF producer, are covered and redrawn instead (with a warning), so the original picture data stays in the file underneath

### OCR for scanned documents
- **OCR** in the toolbar recognizes the text on scanned pages (images of text) and adds it as an **invisible layer** under the page, so the page looks exactly the same but can be **searched, selected and copied**
- Run it on this page, the selected pages, or the whole document. Pages that already contain text are skipped by default, and a progress bar with **Cancel** shows how far it is
- Recognition uses [Tesseract](https://github.com/tesseract-ocr/tesseract) (via tesseract.js) and runs **entirely on your device**: nothing is uploaded. English is built in; the engine and model (about 10 MB) load the first time you use OCR and are cached afterwards
- **More languages:** add a Tesseract language file (for example `deu.traineddata` from the [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) project) with **Add language file…**. It is stored in this browser and can be combined with English or removed again
- Each recognized word is placed and stretched to match its position on the scan, and words with very low confidence are dropped so misreads don't clutter search. The result is one undoable step

### Password-protected PDFs
- Opening an encrypted PDF asks for its password. A wrong password shows an inline error and lets you retry; cancelling leaves the current document untouched
- Supported encryption: AES-256, AES-128 and RC4 (128 and 40-bit), opened with either the user or the owner password. Merging a protected PDF prompts for its password too
- The password is used only on your device to decrypt the file in memory; it is never stored or sent anywhere
- **Protection is kept by default**: a file opened with a password is saved (and extracted) encrypted again with AES-256 under the same password. Use the **Password** button to set a new password on any PDF, change it, or **Remove protection** so saved copies are unencrypted. A lock badge in the status bar shows when saved copies will be encrypted
- Files that only carry an owner password with restrictions (they open without a password) just open; their print/copy/edit restrictions are advisory flags that this editor does not enforce, like most viewers

### Forms
- Detects fillable AcroForm fields (text, checkbox, dropdown, radio group, list)
- Edit them in the **Forms** sidebar tab and apply the changes to the document

### Redaction
- Mark areas for redaction, review them, then **Apply**
- Redaction is **permanent**: affected pages are rasterized with the marked areas blacked out, then the file is rebuilt from scratch so the original text and graphics do not linger as hidden objects
- Unapplied marks are never exported silently — saving asks whether to apply them first

### International text
- Text boxes, sticky notes, edited text, watermarks and page numbers can contain **Latin Extended (Czech, Polish, Turkish, …), Greek, Cyrillic and Vietnamese** as well as Western European text, mixed freely in one string
- Plain Latin-1 text keeps using the PDF's built-in Helvetica, Times and Courier, so ordinary files stay small. Only when a character needs it does the text switch to embedded **Noto Sans / Serif / Sans Mono** (regular, bold, italic and bold-italic where Noto provides them), loaded on demand and embedded with correct copy/paste and search text
- Characters that no bundled font covers (for example Chinese, Japanese, Korean, Arabic, Hebrew, Thai or emoji) are drawn as `?`, and you get a warning listing them when the file is saved

### Stamping
- **Watermark**: custom text, size, angle, colour and opacity, applied to every page
- **Page numbers**: custom format (`Page {n} of {total}`), start number, size, colour, and position (top/bottom, left/centre/right)

### Productivity
- Unlimited **undo / redo** across both annotation and page-level changes (continuous edits like dragging or typing count as one step)
- Busy indicator and clear error messages
- Warning before closing the tab with unsaved edits

### Progressive Web App
- Installable on desktop and mobile
- Works fully **offline** after the first visit (the app shell and PDF engine are precached)
- Registers as a PDF handler on supporting browsers
- Update prompt that never reloads the page underneath unsaved work

## Getting started

### Requirements
- [Node.js](https://nodejs.org/) 20.19 or newer (Vite 8 requirement)
- npm

### Run locally

```bash
git clone https://github.com/ColinNebula/nebula-pdf-reader.git
cd nebula-pdf-reader
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Type-check, then produce a production build in `dist/` |
| `npm run preview` | Serve the production build locally (needed to test the service worker) |
| `npm run deploy` | Build and publish `dist/` to the `gh-pages` branch |
| `npm run electron:dev` | Run the desktop app against the Vite dev server (hot reload) |
| `npm run electron:start` | Build the desktop bundle and run it in Electron |
| `npm run electron:pack` | Package an unpacked desktop app into `release/` (quick check) |
| `npm run electron:dist` | Build installers for the current OS into `release/` |
| `npm run electron:build:win` / `:mac` / `:linux` | Build installers for a specific OS into `release/` (build each on its own OS) |

## Using the app

The tools live in a collapsible **accordion panel** on the left, in four groups: **Organize pages**, **Annotate**, **Edit content** and **Review & protect** (redaction, OCR, watermarks, passwords). Click a group's heading, or focus it and press `Enter`/`Space`, to expand or collapse it; several groups can be open at once and your choice is remembered. The panel button at the top left hides the whole panel to give the page more room, and the zoom follows the available width while it is set to *fit to width*. The top bar holds Open, Save, undo/redo, search and zoom, and a second row appears there with colour, size and delete options for whatever you're drawing or have selected.

1. **Open** a PDF (button, `Ctrl+O`, or drop a file onto the window).
2. **Navigate** with the thumbnails or by scrolling; search with `Ctrl+F`.
3. **Annotate** by choosing a tool in the **Annotate** group of the tools panel, then dragging on the page. Press `Esc` to go back to the select tool.
4. **Reorganize** pages from the thumbnail sidebar and the **Organize pages** group.
5. **Redact** with the *Redact* tool, then press *Apply* to make it permanent.
6. **Save** (`Ctrl+S`) to download `yourfile-edited.pdf`. Your original file is never modified.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl` + `O` | Open a PDF |
| `Ctrl` + `S` | Save / download |
| `Ctrl` + `F` | Search |
| `Ctrl` + `Z` | Undo |
| `Ctrl` + `Y` or `Ctrl` + `Shift` + `Z` | Redo |
| `Ctrl` + `+` / `Ctrl` + `-` | Zoom in / out |
| `Ctrl` + mouse wheel | Zoom |
| `Del` / `Backspace` | Delete the selected annotation |
| `Esc` | Return to the select tool |
| `Enter` / `Shift` + `Enter` (in search) | Next / previous match |

On macOS, use `Cmd` in place of `Ctrl`.

## Install as an app (PWA)

- **Chrome / Edge (desktop):** click the install icon in the address bar, or the **Install** button in the app.
- **Android:** browser menu → *Install app* / *Add to Home screen*.
- **iOS / iPadOS (Safari):** Share → *Add to Home Screen*.

Once installed, Nebula PDF runs in its own window and works offline.

## Desktop app (Electron)

The same app ships as a native desktop application. It adds:

- A real application window and menu, with your PDFs opened from the OS: **double-click a `.pdf`**, use *Open with…*, pass a path on the command line, or use *File → Open…*
- Single-instance behaviour: opening another PDF while the app is running sends it to the existing window
- A native "unsaved changes" prompt when closing the window
- No service worker or network access needed: the app is served from a local `app://` origin with a strict Content-Security-Policy, sandboxed renderer, context isolation and no Node.js in the page

```bash
npm run electron:dev      # development, with hot reload
npm run electron:start    # build and run the production bundle
npm run electron:dist     # build an installer for your OS into release/
```

`electron:dist` produces an NSIS installer and a portable `.exe` on Windows, a `.dmg` on macOS and an AppImage / `.deb` on Linux. Build each installer on its own operating system. Installers are not code-signed unless you configure a certificate (see the [electron-builder docs](https://www.electron.build/code-signing)), so Windows SmartScreen and macOS Gatekeeper will warn on first launch.

> **Troubleshooting:** if Electron starts as a plain Node process (error such as `does not provide an export named 'BrowserWindow'`), the environment variable `ELECTRON_RUN_AS_NODE` is set in your shell. Unset it (`unset ELECTRON_RUN_AS_NODE` or `$env:ELECTRON_RUN_AS_NODE=$null`). If installing Electron fails inside an npm script, run `npm install --ignore-scripts` then `node node_modules/electron/install.js`.

## Privacy

Nebula PDF processes everything locally in your browser. Files are read into memory in your browser tab and exported by a normal download. There are no analytics, no accounts and no network requests carrying your documents. The service worker only caches the app's own static files.

## Limitations

This is an early version; being upfront about what it does not do:

- **Text editing replaces whole lines, one run at a time.** There is no reflow or paragraph editing, only horizontal upright text can be edited, and scanned pages (images of text) must be run through OCR first. OCR text is an invisible search layer, so it can't be edited with the Edit text tool.
- **Edited text uses standard or Noto fonts**, not the document's original (often subsetted) font, so the look can differ slightly.
- **Image editing works on page-level images.** Images inside nested form objects, patterns or tiling can't be edited in place, and resizing is by the image's bounding box.
- **Certificate-based (public-key) encryption isn't supported**, only password-based encryption. A forgotten password can't be recovered, and a re-saved file is always AES-256 even if the original used an older cipher.
- **Some scripts aren't covered:** added text supports Latin, Greek, Cyrillic and Vietnamese. Chinese, Japanese, Korean, Arabic, Hebrew, Thai, Devanagari and emoji need fonts that are too large to bundle, so those characters become `?`. Complex-script shaping (ligatures, right-to-left) is not performed.
- **Rotating a page flattens** any annotations on it, because they are stored in the page's current orientation.
- **Duplicated pages don't copy** annotations placed on the original.
- **Redaction rasterizes the affected pages**: they stop having selectable text. Rebuilding the file also drops features such as bookmarks and form fields. Document metadata (title, author) is not scrubbed.
- **Search** reports which pages match; in-page highlighting is approximate (it marks the text fragments containing the query).
- Merge always appends to the end of the document.

## Tech stack

- [React](https://react.dev/) 19 + [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vite.dev/) with [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) (Workbox)
- [pdf.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`) for rendering, text layer and search
- [pdf-lib](https://pdf-lib.js.org/) for editing and exporting, via the maintained [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) fork, which adds encrypted-PDF support (installed under the `pdf-lib` name)
- [lucide-react](https://lucide.dev/) for icons
- [tesseract.js](https://github.com/naptha/tesseract.js) (Tesseract compiled to WebAssembly) for OCR
- [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) and the [Fontsource](https://fontsource.org/) Noto packages for embedded Unicode fonts
- [Electron](https://www.electronjs.org/) + [electron-builder](https://www.electron.build/) for the desktop app

## Project structure

```
electron/
├── main.mjs                 # Main process: window, menu, app:// protocol, file associations
└── preload.cjs              # Sandboxed bridge that delivers opened files to the page

src/
├── App.tsx                  # App state, page operations, redaction, saving, shortcuts
├── pwa.ts                   # Service-worker registration, install prompt, file launch handlers
├── types.ts                 # Annotation and tool types
├── useVisible.ts            # Lazy-render hook (IntersectionObserver)
├── state/
│   └── useHistory.ts        # Undo/redo with "live" edits collapsed into one step
├── pdf/
│   ├── pdfjs.ts             # pdf.js setup, page sizes, page rasterizing
│   ├── edit.ts              # pdf-lib operations: pages, annotations, stamps, forms, redaction
│   ├── textEdit.ts          # Finding text under the cursor and removing it from page content
│   ├── textEditCore.ts      # Pure content-stream tokenizer/rewriter and text-to-operator alignment
│   ├── imageEdit.ts         # Finding images on a page; moving/replacing/removing them in page content
│   ├── imageEditCore.ts     # Pure matrix maths and image-operator extraction
│   ├── ocr.ts               # OCR engine wrapper (tesseract.js), language files, result conversion
│   ├── security.ts          # Decrypting on open (password prompts) and AES-256 encryption on save
│   ├── fontPool.ts          # Picks standard or embedded Noto fonts per character; measuring and wrapping
│   ├── fontSources.ts       # Lazy loading of the bundled font files
│   └── geometry.ts          # Annotation bounds and transforms
└── components/
    ├── Toolbar.tsx          # Top bar: file actions, undo/redo, search, zoom, options for the selection
    ├── ToolsPanel.tsx       # Accordion panel of tool groups
    ├── PageView.tsx         # Canvas + text layer + annotation overlay per page
    ├── AnnotationLayer.tsx  # SVG overlay: drawing, selecting, moving, resizing
    ├── Thumbnail.tsx
    ├── FormsPanel.tsx
    ├── Dialogs.tsx          # Watermark / page numbers and signature dialogs
    ├── PasswordDialogs.tsx  # Open-password prompt and password-protection settings
    └── OcrDialog.tsx        # OCR options and progress
```

Annotations are kept in "view space" (PDF points, origin top-left of the page as displayed) and converted to PDF coordinates, including page rotation, only when exporting.

## Deployment

The app is a static site and can be hosted anywhere.

### GitHub Pages (automatic)

`.github/workflows/deploy.yml` type-checks, builds and publishes the site to GitHub Pages on every push to `main` (and on demand from the **Actions** tab).

One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. After that, each push to `main` redeploys at `https://<user>.github.io/nebula-pdf-reader/`.

### Manual alternative

```bash
npm run deploy
```

This builds and pushes `dist/` to a `gh-pages` branch. Use it only if you point Pages at *Deploy from a branch → `gh-pages`* instead of GitHub Actions; the two approaches shouldn't be mixed.

To host under a different path, change `PROD_BASE` in `vite.config.ts` (the build, manifest and service worker all follow it).

## Roadmap

Ideas for future versions:

- Paragraph-level text editing with reflow, and matching the original embedded font
- Cropping, rotating and flipping existing images
- Fonts for CJK, Arabic, Hebrew and Thai (for example by letting you load your own font file)
- Annotation copy on page duplicate, and rotation without flattening
- Choosing where merged pages are inserted
- Bookmarks / outline navigation
- Per-page watermark and page-number ranges
- Code-signed installers and auto-update for the desktop app
- Automated tests

Suggestions and pull requests are welcome.

## 💜 Support the project

Nebula PDF is free, open and built in my spare time. If it saves you a trip to a paid PDF tool, consider supporting its development:

| Platform | Link |
| --- | --- |
| **GitHub** | [github.com/ColinNebula](https://github.com/ColinNebula) — star the repo, follow, or sponsor |
| **PayPal** | [https://paypal.me/ColinNebula](https://paypal.me/ColinNebula) 
| **Ko-fi**  | [ko-fi.com/ColinNebula](https://ko-fi.com/colinnebula) 

Starring the repository and sharing the app helps just as much. Thank you!

## Author

**Colin Nebula** — Developer

- GitHub: [@ColinNebula](https://github.com/ColinNebula)

## Third-party software

OCR uses [Tesseract](https://github.com/tesseract-ocr/tesseract), [tesseract.js](https://github.com/naptha/tesseract.js) and the English model from [tessdata](https://github.com/tesseract-ocr/tessdata), all under the Apache License 2.0.

## Third-party fonts

The bundled Noto Sans, Noto Serif and Noto Sans Mono fonts are © Google and the Noto Project Authors, distributed through [Fontsource](https://fontsource.org/) under the [SIL Open Font License 1.1](https://openfontlicense.org/).

## License

Released under the [GNU General Public License v2.0](LICENSE).
