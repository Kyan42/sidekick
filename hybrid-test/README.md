# Hybrid test

A throwaway Chrome extension that answers three questions before building the real thing:

1. Can Chrome's local model run in the background of an extension (side panel, service worker, hidden page)?
2. How fast is it on this machine?
3. Does Firebase AI Logic, with App Check enforced, accept calls from an extension page?

Every measured call goes through the Firebase AI Logic SDK, because that is the only on-device path the hackathon counts.

## Run it

```bash
npm install
```

```bash
npm run build
```

Then in Chrome: open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick the `extension` folder. Click the extension's toolbar icon to open the side panel.

Sections 1 to 3 need nothing else. They use a placeholder Firebase config, which works because on-device-only calls never touch the network.

Section 4 needs a Firebase project:

1. In the Firebase console, create a project, open AI Logic, click Get started and choose the Gemini Developer API.
2. Register a web app and paste its config snippet into section 4, then Save config.
3. Click Create to make a debug token, copy it, and register it under Security > App Check > Apps > Manage debug tokens.
4. Run steps 1, 2 and 3 in order. Step 1 failing means the token or API key is the problem; step 2 failing after step 1 passes means the AI Logic call is.

Finish with "Copy results".

## What stays private

The Firebase config and debug token are stored in the browser only (extension storage). They are never written to a file here and are stripped from copied results. Do not paste either into source files: the hackathon repo has to be public.

## As a web page

```bash
npm run serve
```

This serves the same panel at http://localhost:5178. It only exercises the local-model code path; the service worker, hidden page and background loops exist only in the extension.

## Files

- `src/lib.js`: prompts, schema and the measured call, shared by all three contexts
- `src/panel.js`: side panel UI
- `src/sw.js`: service worker, manages the hidden page and stores its results
- `src/offscreen.js`: hidden page that runs the background loop
- `extension/`: the folder Chrome loads (the three `.js` files in it are build output)
