# Accounts and saved chats

This Node.js API stores accounts and conversations in MongoDB. It sends each new question to the existing FastAPI `POST /ask` endpoint. Each question is answered independently, even inside a saved conversation.

## Schema

The app uses one Mongoose model for the `users` collection. Each user stores their username, email, display name, bcrypt hash in `password`, and a `chats` array. Each chat stores its ID, title, timestamps, and up to 100 turns with the question, answer, citations, and abstention flag. Storage is bounded by MongoDB’s document-size limit.

On startup, the server copies older conversations into users whose `chats` field is missing. It preserves chat IDs and leaves the original collection as a migration backup. Existing scrypt passwords upgrade on successful sign-in when they fit bcrypt’s input limit. Existing email-only accounts can still sign in.

Protected routes require a JWT. Tokens expire after one hour by default, configurable through `JWT_EXPIRES_IN`. To sign out, discard the token on the client.

## Run locally

Use Node.js 22 or later. Set `MONGODB_URI` to a local MongoDB or Atlas URI and `JWT_SECRET` to a random value generated with `openssl rand -hex 32`. Use `.env.example` as a template for a new `server/.env`. An existing file containing only a bare MongoDB URI works when you export `JWT_SECRET` separately.

From `server/`, run the commands below. The account API listens on `http://localhost:3001`. For FastAPI and React, see the [project startup guide](../README.md).

```bash
npm ci  # first setup or after the lockfile changes
npm start
```

For deployment, set `POLICY_API_URL` to the FastAPI base URL and `FRONTEND_ORIGINS` to the approved React site origins. Set `HOST=0.0.0.0` when the hosting platform needs to reach the server over its network. See [Deploy the three services](../README.md#deploy-the-three-services).

## Routes

| Method and path | Request and response |
| --- | --- |
| `POST /auth/register` | Send `username`, `email`, and a password of at least 8 characters and at most 72 UTF-8 bytes. Include a letter, a number, and a special character. Returns the new user. |
| `POST /auth/login` | Send `username` or `email` and `password`. Returns an `accessToken` and expiry in seconds. |
| `GET /auth/me` | Returns the signed-in user. |
| `POST /conversations` | Creates a chat with an optional `title`. |
| `GET /conversations?limit=25&offset=0` | Lists the signed-in user's chats, most recently updated first. |
| `GET /conversations/:id` | Returns one chat with its saved turns. |
| `POST /conversations/:id/turns` | Send `question` and an optional UUID `requestId`. Returns the saved turn. Reuse the request ID when retrying the same question. |
| `DELETE /conversations/:id` | Deletes the chat and all its turns. |

Send `Authorization: Bearer <accessToken>` for `/auth/me` and all conversation requests. The React app uses these routes in the signed-in workspace at `/chat`.
