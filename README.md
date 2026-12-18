# EcoTrack — MySQL Web Application

EcoTrack is a Smart Waste Management and Monitoring System based on the uploaded website concept. The original browser-only `localStorage` demo has been upgraded to use an Express backend and a MySQL relational database.

## Included requirements

- **Registration and Login:** Resident account registration, hashed passwords, and authenticated login using an HTTP-only cookie.
- **Data entry:** Admin adds bin records through the UI; residents submit reports and collection requests.
- **Display:** Bin list, reports, collection requests, and admin dashboard load records from MySQL.
- **Update:** Collectors/admins update bin status; collectors/admins update report status.
- **Delete:** Admin can delete a bin from the UI.
- **Transaction (two actors):** Resident submits a collection request; Collector confirms collection. The app uses a MySQL transaction to update the request, set the bin to Empty, and add a bin log together. If a step fails, the transaction rolls back.

## Requirements

- Node.js 18+
- MySQL 8+
- npm

## Setup

1. Create the database and tables:
   - Open MySQL Workbench or your MySQL terminal.
   - Run the complete `database.sql` script.
2. Install packages:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env`, then set your MySQL username/password and a strong `JWT_SECRET`.
4. Start the app:
   ```bash
   npm start
   ```
5. Open `http://localhost:3000`.

## Create Admin and Collector accounts

1. Register the accounts normally from the Registration page.
2. In MySQL Workbench, run the following commands using the email addresses you registered:
   ```sql
   USE ecotrack_db;
   UPDATE users SET role = 'admin' WHERE email = 'admin@example.com';
   UPDATE users SET role = 'collector' WHERE email = 'collector@example.com';
   ```
3. Log out and log in again so the updated role is loaded into the session.

New users are always registered as Residents. Do not add public role selection to registration.

## User roles

| Feature | Resident | Collector | Admin |
|---|---:|---:|---:|
| View bins | Yes | Yes | Yes |
| Submit report | Yes | No | No |
| Submit collection request | Yes | No | No |
| Update bin status | No | Yes | Yes |
| Complete collection request | No | Yes | Yes |
| Update report status | No | Yes | Yes |
| Add/delete bins | No | No | Yes |
| Dashboard | No | No | Yes |

## Database tables

- `users` — registration, login, and user roles
- `bins` — community bin records
- `bin_logs` — status and collection audit trail
- `alerts` — alerts when bins become Full or Overflowing
- `reports` — resident reports and staff resolution
- `collection_requests` — resident-to-collector collection workflow

## GitHub and deployment notes

Upload the project folder contents to your GitHub repository. Do **not** upload `.env` or real database credentials. Keep `.env.example` in the repository.

The supplied `vercel.json` was for the original static-only version. This project is an Express + MySQL server and is intended to run on a Node.js host with a reachable MySQL database. For deployment, configure the host's environment variables and use a managed MySQL service. GitHub stores the source code; it does not host the live MySQL database.

## Security / school-project notes

- Passwords are hashed with bcrypt.
- SQL queries use placeholders to reduce SQL injection risk.
- Backend role checks protect admin/collector actions.
- Change `JWT_SECRET` before deployment.
- Use HTTPS in production. Configure secure cookies and your hosting provider's trusted proxy settings as needed.
