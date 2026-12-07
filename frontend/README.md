# Suchitra Academy Policy Guide

Start FastAPI and the Node account server using the [project startup guide](../README.md). In another terminal, run these commands from `frontend/`.

```bash
npm ci  # first setup or after the lockfile changes
npm run dev
```

Open `http://localhost:5173` for the public policy guide. Sign in at `/sign-in` with your username or email, or create an account at `/sign-up`. The signed-in workspace at `/chat` shows your profile and saved conversations. Vite forwards `/api/auth/*` and `/api/conversations` to Node on port `3001`, and forwards public policy requests to FastAPI on port `8000`. Set `AUTH_API_TARGET` or `POLICY_API_TARGET` in `.env.local` or the shell to change the local proxy addresses. JWTs are stored for the current browser tab and cleared on sign-out.

For separate production hosts, set `VITE_POLICY_API_URL` and `VITE_AUTH_API_URL` before building React. See [Deploy the three services](../README.md#deploy-the-three-services) for environment variables and static host routing.

On a browser with speech recognition, select **Use microphone**, grant permission, and speak your question in English. The app displays and submits the transcript when you finish speaking. On unsupported browsers you can type the question. The browser handles speech recognition and may use its own online service. FastAPI receives the transcript as text.

Run `npm run build` to build the site and `npm run preview` to check the build with FastAPI running.

The crest, favicon, and red, gold, and navy palette come from Suchitra Academy’s official site. The campus and library photos come from its infrastructure page. The app serves local copies from `src/assets/`. [School website](https://suchitra.in/) · [Infrastructure and facilities](https://suchitra.in/know-us/infrastructure-facilities/)
