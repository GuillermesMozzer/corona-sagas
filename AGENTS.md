# Corona — Sagas do Norte · Agent Workflow Rules

## Automatic Build, Versioned Commit & Push to `main`

Whenever you complete any code, gameplay, UI, audio, or config change in this repository:

1. **Increment the build version** in `corona-github-source/index.html` (the `build vX.YY` footer line), bumping by `+0.01` (e.g., `v2.90` → `v2.91`) unless the user explicitly specifies another version.
2. **Validate the production build** before committing:
   - Run `npm ci` inside `corona-github-source/` if `node_modules/` is missing.
   - Run `npm run build` (`tsc --noEmit && vite build`) inside `corona-github-source/` and verify it exits with code `0` and zero TypeScript/Vite errors.
   - Never commit or push broken builds.
3. **Commit automatically on `main`**:
   - Check `git status` so only intended tracked/new source files are staged (never commit temporary files or build artifacts in `dist/`).
   - Commit with a concise versioned message following the repository convention:
     `vX.YY: <short summary of changes>`
4. **Push automatically to `origin main`**:
   - Run `git push origin main` immediately after committing so GitHub Pages (`.github/workflows/deploy-pages.yml`) and Netlify deploy the updated build automatically.
   - Do not wait for extra user confirmation to commit and push unless the user explicitly asks to hold off or use a different branch.
