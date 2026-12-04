# CourseDesk Course Management System

## MySQL and application setup

1. Install and start MySQL, then create an empty database:

   ```sql
   CREATE DATABASE course_management
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;
   ```

2. Run the one-time setup script from the project folder:

   ```powershell
   .\setup.cmd
   ```

   On its first run, it creates `.env` from `.env.example`. Edit `.env` with your
   MySQL username and password, then run `.\setup.cmd` again. The script installs
   dependencies, offers to import the old JSON data, and prompts for the first
   administrator account.

3. After setup, start the browser interface whenever you need it:

   ```powershell
   npm.cmd start
   ```

   Open `http://localhost:3000`. Students create accounts at
   `http://localhost:3000/register.html`; after signup, they are sent to the
   sign-in screen. To use the terminal menu instead, run `npm.cmd run cli`.
   Both applications use the same MySQL database.

The database tables are created or upgraded automatically when either application
starts. Student passwords are stored as scrypt hashes; session tokens are stored
as SHA-256 hashes. Courses default to 30 seats, with additional students placed
on a waitlist. Keep database and admin credentials in environment variables; do
not commit them. The local `.env` file is ignored by Git.
