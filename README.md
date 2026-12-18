# BMKODE STORY

AI storytelling and video production studio for creating vertical TikTok clips (16–60s) and long-form YouTube stories/animations by combining Gemini script planning with Google Flow (~8s per scene) through a unified Chrome extension.

## Features

- **Gemini Story Planning:** Generates structured multi-scene storyboards and prompts.
- **Google Flow Integration:** Orchestrates scene-by-scene video generation and media assembly via a single Chrome extension.
- **Local Web & App Mode:** Runs a local server (`http://127.0.0.1:26262`, auto-stepping up to `26282` if occupied) with optional standalone window mode.

## Getting Started

```bash
npm install
npm start
```

Then open `http://127.0.0.1:26262` and load the unpacked Chrome extension from `extension/`.
