# Campus Voting App

A full-stack campus election and voting web application built with **React (Vite)**, **Node.js / Express**, and **MySQL**. It supports student and admin authentication, candidate management with uploaded photo cleanup, atomic one-vote-per-user ballots, live turnout/vote-share analytics, and admin election lifecycle controls.

## Overview

The application is split into two independent packages inside a single monorepo:

- **`frontend/`**: Vite + React single-page client handling registration, login, session persistence, election status display, ballot casting, candidate browsing, and the admin dashboard.
- **`backend/`**: Express REST API handling JWT authentication, `multipart/form-data` candidate image uploads via Multer, transactional vote recording, file cleanup with `fs.unlink`, CORS origin allowlisting, and MySQL connection pooling.

## Features

### Authentication & Session Security
- Student/voter registration and login backed by MySQL `users` records.
- **JWT (JSON Web Token)** bearer authentication passed via `Authorization: Bearer <token>`.
- Configurable token lifetime (default `30m`).
- Role-based access separating standard `voter` accounts from `admin` accounts.
- Environment-driven configuration with `dotenv` and `.env` exclusions in `.gitignore`.

### Voting & Integrity
- **Atomic vote transactions**: Prevents double voting and race conditions at the database level (`votes.user_id` uniqueness + transactional updates to `candidates.vote_count` and `users.has_voted`).
- Election open/closed enforcement controlled by `election_settings`.
- Voter receipt/status awareness so users can see whether they have already voted.

### Candidate Management & Media Handling
- Create, read, update, and delete candidates.
- Image uploads handled by **Multer** and served statically from `/uploads`.
- **Automatic cleanup**: Uses `fs.unlink` when replacing or deleting candidate images so orphaned files do not accumulate on disk.
- Clean JSON error handling middleware for upload and request errors (avoiding raw HTML error responses).

### Admin Dashboard & Election Controls
- Toggle the election open or closed.
- Inspect turnout metrics and candidate vote shares.
- Close elections and perform an atomic reset of election votes/counts before starting a new election cycle.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React, Vite, JavaScript (ES Modules), Fetch API, CSS |
| **Backend** | Node.js, Express, `cors`, `dotenv`, `jsonwebtoken`, Multer, `fs` |
| **Database** | MySQL (relational schema with foreign keys & transactions) |
| **Planned Hosting** | GitHub (`MOUNIKA842/campus-voting-app`), MySQL (Aiven / Railway), Backend (Render / Railway), Frontend (Vercel / Netlify) |

## Repository Structure

```text
voting-app/
├── .gitignore
├── README.md
├── backend/
│   ├── package.json
│   ├── package-lock.json
│   ├── uploads/
│   └── src/
│       ├── server.js
│       ├── config/
│       │   └── db.js
│       ├── middleware/
│       │   ├── auth.js
│       │   └── upload.js
│       └── routes/
│           ├── auth.routes.js
│           └── vote.routes.js
└── frontend/
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── vite.config.js
    ├── eslint.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── App.css
        ├── index.css
        ├── api.js
        └── assets/
```

## Database Schema

Run the following SQL against your local or hosted MySQL instance to initialize the required tables:

```sql
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('voter', 'admin') NOT NULL DEFAULT 'voter',
  has_voted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS candidates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  party_or_role VARCHAR(100) NOT NULL,
  description TEXT,
  image_url VARCHAR(500),
  vote_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS votes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  candidate_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS election_settings (
  id INT PRIMARY KEY,
  is_open BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO election_settings (id, is_open)
VALUES (1, TRUE)
ON DUPLICATE KEY UPDATE id = id;
```

To promote a registered account to administrator:

```sql
UPDATE users
SET role = 'admin'
WHERE email = 'admin@campus.edu';
```

## Environment Variables

### Backend (`backend/.env`)

```env
PORT=5000
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=campus_voting
JWT_SECRET=replace_with_a_long_random_secret
JWT_EXPIRES_IN=30m
FRONTEND_URL=http://localhost:5173
```

Notes:
- `FRONTEND_URL` supports a single origin or a comma-separated list of origins (useful for production + preview URLs).
- If your hosted MySQL provider requires TLS/SSL (such as Aiven), enable SSL options in `backend/src/config/db.js`.

### Frontend (`frontend/.env`)

```env
VITE_API_URL=http://localhost:5000/api
```

## Local Development Setup

### 1. Clone the Repository

```bash
git clone [https://github.com/MOUNIKA842/campus-voting-app.git](https://github.com/MOUNIKA842/campus-voting-app.git)
cd campus-voting-app
```

### 2. Configure & Start the Backend

```bash
cd backend
npm install
# Create backend/.env with your local MySQL & JWT values
npm start
```

Health check endpoint: `GET http://localhost:5000/api/health` -> `{"status":"ok"}`.

### 3. Configure & Start the Frontend

```bash
cd ../frontend
npm install
# Create frontend/.env if pointing to a non-default API URL
npm run dev
```

Open the Vite dev URL shown in the terminal (typically `http://localhost:5173`).

## API Surface

| Area | Concerns |
| --- | --- |
| **Health** | `GET /api/health` — Service liveness check |
| **Auth** | `/api/auth/*` — User registration, login, and profile/token verification |
| **Voting & Elections** | `/api/*` — Election settings, candidate listings, ballot submission, turnout/results, and admin CRUD/reset routes |
| **Static Media** | `GET /uploads/<filename>` — Serves uploaded candidate photos |

## Production Deployment Guide

1. **Database**: Provision a managed MySQL instance (e.g., Aiven or Railway), run the SQL schema above, and note host, port, user, password, and database name.
2. **Backend**: Deploy `backend/` as a Node.js web service (e.g., Render or Railway). Configure all `DB_*`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `PORT`, and `FRONTEND_URL` environment variables.
3. **Frontend**: Deploy `frontend/` as a static Vite build (e.g., Vercel or Netlify) with `VITE_API_URL` set to `<your-backend-url>/api`.
4. **Post-Deploy Verification**:
   - Confirm `/api/health` returns `200 OK`.
   - Confirm CORS allows your deployed frontend origin without browser preflight errors.
   - Register a test user, verify login, cast a vote, and check admin controls.

## Operational Caveats & Security Notes

- **Ephemeral disks**: Free/containerized hosts often wipe `backend/uploads/` on restarts or redeploys. For durable production images, migrate candidate photos to object storage (such as Cloudinary or S3).
- **Secrets hygiene**: Never commit `.env`, database credentials, or signing keys to Git. Rotate any secret that is ever exposed.
- **HTTPS**: Always use HTTPS in production so `Authorization: Bearer <token>` headers and credentials are encrypted in transit.