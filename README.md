# Zendesk Messaging JWT Login Sample

This sample contains a small sign-in page and an API that authenticates an application user with Zendesk Messaging. The frontend and backend run as separate Node.js processes:

- The frontend serves the static page at `http://127.0.0.1:3001`.
- The backend exposes the application login, logout, and Zendesk JWT endpoints at `http://localhost:3000`.
- The Zendesk signing secret stays on the backend. The browser receives sample profile metadata, an HttpOnly application-session cookie, and a short-lived JWT when Zendesk requests one.

## Requirements

- Node.js and npm.
- A Zendesk Messaging Web Widget configured for JWT authentication.
- A Zendesk JWT signing secret and key ID, configured as `SHARED_SECRET` and `KEY_ID` in the backend environment.

## Configure the backend

`backend/.env` contains dummy placeholders and non-secret environment settings. The real Zendesk signing values are stored in the private, ignored file `backend/.env.local`. The backend loads `.env.local` first and `.env` as a fallback; hosting-provider environment variables take priority over both. The current local secret values have been moved into `.env.local` for this workspace.

Before running the sample, replace `YOUR_ZENDESK_MESSAGING_WIDGET_KEY` in the Zendesk snippet URL in `frontend/index.html` with the widget key from your Zendesk Messaging Web Widget snippet. Also configure the real JWT signing key ID and shared secret in `backend/.env.local`; do not put real credentials in `backend/.env`.

If you need to configure another machine, create or update `backend/.env` with the placeholders and optional settings below, then put your real signing credentials in `backend/.env.local`:

```dotenv
SHARED_SECRET=replace-with-local-shared-secret
KEY_ID=replace-with-local-key-id
# Optional: comma-separated exact browser origins. Local origins are built in.
# ORIGIN=https://support.example.com
# Optional; defaults shown:
# PORT=3000
# COOKIE_SAME_SITE=Lax
# COOKIE_SECURE=false
```

Create `backend/.env.local` with your actual values (never paste them into source files or commit them):

```dotenv
SHARED_SECRET=your_actual_zendesk_jwt_signing_secret
KEY_ID=your_actual_zendesk_jwt_key_id
```

The root `.gitignore` excludes `.env` and `.env.local` files so they are not picked up by future Git commits. Do not remove those ignore rules. `SHARED_SECRET` and `KEY_ID` are required for real Zendesk authentication, and the widget key in `frontend/index.html` must match your Zendesk Messaging Web Widget. `ORIGIN` adds allowed browser origins; it does not replace the built-in localhost origins. Set `COOKIE_SECURE=true` when serving the backend over HTTPS. For a frontend and backend on different sites, use `COOKIE_SAME_SITE=None` with `COOKIE_SECURE=true`, and set `ORIGIN` to the exact frontend origin.

The current `/login` route is intentionally a demo: it accepts any non-empty username, email, and password. Replace the `isAuthenticated` stub in `backend/app.js` with real account verification before using this sample with real accounts. The session store is also an in-memory `Map`; it is cleared when the backend restarts and is not shared across multiple backend instances.

## Start locally

Open two terminal windows from the project root.

### Terminal 1: backend API

```sh
cd backend
npm install
npm start
```

The backend loads `backend/.env.local` first, then `backend/.env` for fallback settings, and listens on `http://localhost:3000` by default. Keep this terminal running.

### Terminal 2: frontend site

```sh
cd frontend
npm start
```

The static server listens on `http://127.0.0.1:3001` by default. It has no npm dependencies to install. Keep this terminal running and open <http://127.0.0.1:3001> in a browser.

The frontend defaults its API URL to the same hostname as the page on port `3000`; the default page URL therefore calls `http://127.0.0.1:3000`. To point the page at a different API, set the `api-base-url` meta tag in `frontend/index.html` to the API base URL, without a trailing slash, for example:

```html
<meta name="api-base-url" content="https://api.example.com" />
```

The frontend and backend origins must be allowed by the backend CORS configuration. Browser requests use `credentials: 'include'` so the session cookie is sent to the API.

## Sample login, start chat, and sign in again

This walkthrough uses fictional details. Because the current backend is a demo stub, any non-empty username, valid-looking email, and password will be accepted; these example values are not a real account.

1. Start the backend and frontend using the two terminal commands above, then open <http://127.0.0.1:3001>.
2. Enter the following sample details:

   | Field | Example |
   | --- | --- |
   | Username | `alex.morgan` |
   | Email | `alex.morgan@example.com` |
   | Password | `SamplePass123!` |

3. Select **Sign in**. The page calls `/logout` to clear any previous app session, then `/login` to create a fresh session for Alex. The password is used only in the login request; the backend stores the sample username, email, and derived external ID in its in-memory session.
4. The browser supplies the session cookie when Zendesk asks the page for a JWT through `/messaging-jwt`. After Zendesk authenticates Alex, the page applies the sample profile metadata and conversation tags, then shows and opens the conversation created during authentication. No separate “new conversation” action is called.
5. To try signing in again, submit the form with another example identity, such as `jamie.lee`, `jamie.lee@example.com`, and `AnotherPass456!`. The form is hidden after successful Zendesk authentication, so reload the page first. The next submission calls `/logout` before `/login`, replacing the current app session with a new session for Jamie. The browser widget is also told to log out its previous Zendesk identity before it authenticates the new one.

Reloading the page does not automatically restore the login form from the backend session. This sample has no persistent frontend sign-in state or dedicated logout button; reload resets the page UI, while the next form submission clears the existing app session before creating another one.

### VS Code launch configurations

The workspace has two configurations in `.vscode/launch.json`: **Run backend API** and **Run frontend host**. Start each configuration separately from Run and Debug. The frontend configuration opens the local page after the server reports that it is listening.

## Sign-in and JWT lifecycle

1. On page load, `frontend/index.js` hides and closes the Zendesk widget until authentication succeeds.
2. Form submission first calls `POST /logout` to discard any old app session, then sends username, email, and password to `POST /login`.
3. `/login` validates required fields, creates an opaque random session ID, stores the user identity in the backend session map, and returns the session ID as an HttpOnly cookie. It returns sample profile metadata in JSON; it does not return a Zendesk JWT.
4. The frontend calls Zendesk `loginUser`. Zendesk invokes the supplied token callback, which requests `POST /messaging-jwt` with the session cookie.
5. `/messaging-jwt` looks up the user from the session and signs a five-minute JWT with `SHARED_SECRET` and `KEY_ID`. The JWT includes the user's name, email, email verification flag, external ID, expiration, and `scope: "user"`. The signing secret never goes to the browser.
6. Zendesk can invoke the token callback again when it needs a replacement token, such as when its request receives a 401. The callback fetches a fresh token; the frontend does not poll for tokens based only on their five-minute expiry.
7. After Zendesk accepts the login, the frontend updates the Zendesk user's profile metadata, sets conversation tags, then reveals and opens the conversation created by authentication.
8. `/logout` removes the current app session and expires its cookie. The frontend calls it before beginning another login.

Responses from `/login` and `/messaging-jwt` use `Cache-Control: no-store` so session and token data are not cached.

## HTTP API reference

All routes are `POST` requests.

| Route | Request | Success response | Typical errors |
| --- | --- | --- | --- |
| `/login` | JSON `{ "username": "...", "email": "...", "password": "..." }` | `200` JSON `{ "userMetadata": { "customertype": "VIP", "subscriptiontype": "premium" } }` plus the session cookie | `400` for missing fields; `500` if signing configuration is missing. The demo currently does not reject invalid credentials. |
| `/messaging-jwt` | No body required; send the `messaging_session` cookie | `200` JSON `{ "token": "..." }` | `401` if there is no valid app session; `500` if signing configuration is missing |
| `/logout` | No body required; send the session cookie if present | `204` empty response and an expired session cookie | Normally succeeds even if there is no active session |

The app session lasts eight hours. Zendesk JWTs last five minutes. These lifetimes serve different purposes: the longer session lets the server issue new short-lived Zendesk JWTs without asking the user to sign in again.

## Project files

### Backend

- `backend/app.js` creates the Express API, CORS policy, JSON parser, in-memory session store, cookie helpers, JWT signer, and the three routes described above. The session ID is generated using Node's cryptographic random bytes. Each session stores the user's identity and its expiry time; the Zendesk JWT is generated when requested.
- `backend/package.json` declares the backend's CommonJS package settings, dependencies (`express`, `cors`, `jsonwebtoken`, and `dotenv`), and start script. `npm start` runs a placeholder build message and then starts `app.js`.
- `backend/.env` contains local placeholders and optional non-secret settings; `backend/.env.local` contains the real signing credentials for this machine. Both are excluded by the root `.gitignore`.

### Frontend

- `frontend/index.html` defines the sign-in form, accessible status text, styling links, Zendesk widget snippet, and frontend JavaScript. The `api-base-url` meta tag can override the default API address. Replace the Zendesk snippet key with the key for your own widget.
- `frontend/index.js` validates form fields, performs the login and logout requests, supplies JWTs to Zendesk, updates the Zendesk profile and tags, and displays status/error messages. It sends requests with credentials so the browser can store and send the HttpOnly session cookie.
- `frontend/style.css` contains the page layout, colors, responsive sizing, form, button, and focus styles. It does not affect authentication behavior.
- `frontend/server.js` is a small Node HTTP static-file server. It maps `/` to `index.html`, serves HTML/JavaScript/CSS with browser content types, and blocks resolved paths outside the frontend directory.
- `frontend/package.json` defines the `npm start` command for the static server. The frontend currently has no npm dependencies.

### Workspace settings

- `.vscode/launch.json` defines the separate backend and frontend debug launch configurations.
- `.vscode/settings.json` is currently empty.

## Deploy

Deploy `backend` and `frontend` as separate services. In the backend service, install dependencies and run `npm start`; set `SHARED_SECRET`, `KEY_ID`, and any needed `PORT`, `ORIGIN`, and cookie settings in the hosting provider's environment configuration. In the frontend service, run `npm start`; set `HOST=0.0.0.0` and `PORT` if required by the host. Set the `api-base-url` meta tag in `frontend/index.html` to the deployed backend URL, and replace the Zendesk widget key with your own.

Use HTTPS in production. If the frontend and API are cross-site, configure `COOKIE_SAME_SITE=None`, `COOKIE_SECURE=true`, and the exact frontend origin in `ORIGIN`. Use a production session store shared by backend instances, and implement real account verification and trusted user metadata. Never commit `.env` or expose the Zendesk signing secret in frontend assets.
