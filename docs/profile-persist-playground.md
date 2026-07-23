# Profile ID + Persist Profile (Playground)

Playground now sends **`profileId` + `persistProfile`** (on by default when a Profile ID is set).

## What changed

- Dashboard request body includes `persistProfile: true` when Profile ID is non-empty
- Checkbox: **Persist profile to disk** (default on)
- Example script `examples/js-agent/run-profile-session.js` also uses `persistProfile: true`

Bridge + simulator already supported this; the playground just wasn’t sending it.

## How to use it for GitHub

1. Keep **Profile ID** = `default_user` and leave **Persist profile** checked.
2. Run the simulator **headed** so you can log in once:

   ```powershell
   $env:HEADLESS="false"
   npm run dev:simulator
   ```

3. Hit a login or settings URL (e.g. `https://github.com/login` or `/settings/profile`). Complete login in the Chromium window that opens.
4. Run again with the **same** Profile ID — cookies stay in memory and are saved under the runner’s `.wap-profiles/default_user.json`.

## Important

`persistProfile` only keeps sessions that exist **inside** the Playwright runner. It does **not** import your Firefox login. The first authenticated session still has to be created in that Chromium profile (login once, then reuse).

## Related behavior

| Setting | Effect |
|---|---|
| `profileId` | Reuse the same Playwright browser context (cookies/localStorage) across requests while the runner is up |
| `persistProfile: true` | Save storage state to disk after the request so the session can survive runner restarts |
| Neither | Fresh ephemeral context; no session continuity |

Profile storage lives on the runner filesystem under `WAP_PROFILES_DIR` (default `./.wap-profiles`). Each profile is a JSON storage-state file (for example `default_user.json`).
