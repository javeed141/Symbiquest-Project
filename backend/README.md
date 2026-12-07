# Accounts and saved chats

This Node.js API stores accounts and conversations in MongoDB. It sends each new question to the existing FastAPI `POST /ask` endpoint. Each question is answered independently, even inside a saved conversation.

## Schema

| Collection | Fields and relationships |
| --- | --- |
| `users` | MongoDB ID, unique normalized email, salted scrypt password hash, creation time. |
| `conversations` | MongoDB ID, owner's `userId`, optional title, timestamps, and up to 100 ordered turns. Each turn stores its ID, question, answer, citations, abstention flag, and creation time. |

MongoDB validates new collections and indexes email and conversation ownership. The API verifies a one-hour JWT for authenticated requests. There is no token collection. To sign out, discard the token on the client.

## Run locally

1. In `rag/`, start the existing policy API with `python -m uvicorn main:app --port 8000` after setting up its keys and index.
2. In `backend/`, run `npm ci` with Node 22 or later. Set `MONGODB_URI` to a local MongoDB or Atlas URI. Copy `.env.example` to `.env` if you do not already have an environment file. An existing file containing only a bare MongoDB URI works when you export `JWT_SECRET` separately.
3. Set `JWT_SECRET` to a random value generated with `openssl rand -hex 32`. Run `npm start`. The API listens on `127.0.0.1:3001` by default.

## Routes

| Method and path | Request and response |
| --- | --- |
| `POST /auth/register` | Send `email` and a password of 15–128 characters. Returns the new user. |
| `POST /auth/login` | Send `email` and `password`. Returns an `accessToken` and expiry in seconds. |
| `GET /auth/me` | Returns the signed-in user. |
| `POST /conversations` | Creates a chat with an optional `title`. |
| `GET /conversations?limit=25&offset=0` | Lists the signed-in user's chats, most recently updated first. |
| `GET /conversations/:id` | Returns one chat with its saved turns. |
| `POST /conversations/:id/turns` | Send `question` and an optional UUID `requestId`. Returns the saved turn. Reuse the request ID when retrying the same question. |
| `DELETE /conversations/:id` | Deletes the chat and all its turns. |

Send `Authorization: Bearer <accessToken>` for `/auth/me` and all conversation requests. The React app continues to use the anonymous policy API and does not yet expose account or history controls.
