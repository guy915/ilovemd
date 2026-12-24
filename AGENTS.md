# AGENTS.md

Instructions for AI coding agents that work in this repository. People can start with [README.md](README.md).

iLoveMD converts PDFs to Markdown and merges Markdown files. The website is a Next.js app in TypeScript. The free converter in `modal-deployment/` is a separate Python app that runs on Modal.

## Commands

Use the Node.js version in `.nvmrc`.

```bash
npm ci                 # Install
npm run dev            # Start the website
npm run lint           # ESLint, warnings count as errors
npm run typecheck      # TypeScript
npm run test:run       # All tests, once
npm run test:run -- src/lib/format.test.ts   # One test file
npm run build          # Production build
```

Converter tests, in a virtual environment with Python 3.14:

```bash
cd modal-deployment
pip install -r requirements-dev.txt
python -m pytest tests -q
```

## Before you change something

- Read [docs/architecture.md](docs/architecture.md). It explains the structure and has a table that shows which file to change for what.
- Read [src/test/README.md](src/test/README.md) before you write tests, and [modal-deployment/README.md](modal-deployment/README.md) before you change the converter.
- Your knowledge of Next.js, React, Tailwind CSS and Marker can be out of date. Check the documentation of the version that is installed.

## Rules

- Keep the dependency rules in `docs/architecture.md`: `app` uses `features` and `server`, everything may use `lib`, and one tool never imports another. ESLint checks this. Move shared code to `lib` instead of disabling a rule.
- Use the colour roles from `src/app/globals.css`, such as `bg-surface` and `text-muted`, not Tailwind's own palette. Check your change in light and dark mode, and on a small screen.
- Tests sit next to the code they test. Add or update a test when behaviour changes. Never skip or weaken a test to make it pass.
- Tests must not call real services. Datalab, Modal and Gemini are faked.
- Never commit keys, tokens or personal files, and never log API keys, file names or file contents.
- When you change how long data is kept or where it goes, update the Help page too.
- Add a dependency only when the code really needs it.
- Update the documentation in the same change when it is no longer correct.

## Before you finish

Run `npm run lint`, `npm run typecheck`, `npm run test:run` and `npm run build`. If you changed `modal-deployment/`, run its tests too.

A change on `main` goes live: the website deploys by itself, and so does the converter when `modal-deployment/` changes. Work on a branch and open a pull request.
