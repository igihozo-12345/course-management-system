// Run with: npm start, then open http://localhost:3000

const fs = require("fs");
const http = require("http");
const path = require("path");
const {
  CourseCapacityError,
  CourseFullError,
  DuplicateCourseError,
  DuplicateEmailError,
  DuplicateEnrollmentError,
  DuplicateStudentError,
  approveWaitlistedEnrollment,
  closeDatabase,
  createCourse,
  createSession,
  createUser,
  deleteCourse,
  deleteSession,
  enrollStudent,
  enrollUser,
  getAdminEnrollments,
  getCourse,
  getCourses,
  getMyEnrollments,
  getSession,
  getStudents,
  getUserByEmail,
  initializeDatabase,
  removeEnrollment,
  updateCourse,
  updateUserProfile,
} = require("./database");
const {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  isSameOrigin,
  publicUser,
  readSessionToken,
  sessionExpiry,
  setSessionCookie,
  verifyPassword,
} = require("./auth");

const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      let value;
      try {
        value = JSON.parse(body);
      } catch {
        reject(new Error("Request body must be valid JSON."));
        return;
      }
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        reject(new Error("Request body must be a JSON object."));
      } else {
        resolve(value);
      }
    });
    request.on("error", reject);
  });
}

function validCredits(value) {
  return Number.isInteger(value) && value > 0 && value <= 4294967295;
}

function validCapacity(value) {
  return Number.isInteger(value) && value > 0 && value <= 4294967295;
}

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function currentUser(request) {
  const token = readSessionToken(request);
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const user = await getSession(hashSessionToken(token));
  return user ? publicUser(user) : null;
}

async function requireUser(request, response, role) {
  const user = await currentUser(request);
  if (!user) {
    sendJson(response, 401, { error: "Please sign in to continue." });
    return null;
  }
  if (role && user.role !== role) {
    sendJson(response, 403, { error: "You do not have permission to do that." });
    return null;
  }
  return user;
}

async function startSession(response, user) {
  const token = createSessionToken();
  await createSession(hashSessionToken(token), user.id, sessionExpiry());
  setSessionCookie(response, token);
}

function validProfile(name, email) {
  return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 120 &&
    validEmail(email);
}

function createServer() {
  return http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const segments = url.pathname.split("/").filter(Boolean);

    try {
      if (url.pathname.startsWith("/api/") &&
          !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
          !isSameOrigin(request)) {
        return sendJson(response, 403, { error: "Request origin is not allowed." });
      }

      if (request.method === "GET" && url.pathname === "/api/session") {
        return sendJson(response, 200, { user: await currentUser(request) });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/register") {
        const input = await readJson(request);
        const name = typeof input.name === "string" ? input.name.trim() : "";
        const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
        if (!validProfile(name, email)) {
          return sendJson(response, 400, { error: "Enter a valid name and email address." });
        }
        if (typeof input.password !== "string" ||
            input.password.length < 10 || input.password.length > 128) {
          return sendJson(response, 400, { error: "Password must be 10 to 128 characters." });
        }

        const user = await createUser({
          name,
          email,
          passwordHash: await hashPassword(input.password),
          role: "student",
        });
        return sendJson(response, 201, { message: "Account created. Please sign in." });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/login") {
        const input = await readJson(request);
        const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
        const user = validEmail(email) ? await getUserByEmail(email) : null;
        const passwordValid = user && typeof input.password === "string" &&
          await verifyPassword(input.password, user.password_hash);
        if (!passwordValid) {
          return sendJson(response, 401, { error: "Email or password is incorrect." });
        }

        const safeUser = publicUser(user);
        await startSession(response, safeUser);
        return sendJson(response, 200, { user: safeUser });
      }

      if (request.method === "POST" && url.pathname === "/api/auth/logout") {
        const token = readSessionToken(request);
        if (token && /^[a-f0-9]{64}$/i.test(token)) {
          await deleteSession(hashSessionToken(token));
        }
        clearSessionCookie(response);
        return sendJson(response, 200, { message: "Signed out." });
      }

      if (!url.pathname.startsWith("/api/")) {
        if (request.method === "GET") {
          const files = {
            "/": ["index.html", "text/html; charset=utf-8"],
            "/register.html": ["register.html", "text/html; charset=utf-8"],
            "/app.js": ["app.js", "text/javascript; charset=utf-8"],
            "/register.js": ["register.js", "text/javascript; charset=utf-8"],
            "/styles.css": ["styles.css", "text/css; charset=utf-8"],
          };
          const file = files[url.pathname];
          if (!file) return sendJson(response, 404, { error: "Not found." });
          response.writeHead(200, {
            "Content-Type": file[1],
            "Cache-Control": "no-cache",
          });
          return fs.createReadStream(path.join(PUBLIC_DIR, file[0])).pipe(response);
        }
        return sendJson(response, 404, { error: "Not found." });
      }

      if (request.method === "GET" && url.pathname === "/api/courses") {
        if (!await requireUser(request, response)) return;
        return sendJson(response, 200, await getCourses());
      }

      if (request.method === "GET" && url.pathname === "/api/me/enrollments") {
        const user = await requireUser(request, response, "student");
        if (!user) return;
        return sendJson(response, 200, await getMyEnrollments(user.id));
      }

      if (request.method === "PATCH" && url.pathname === "/api/me/profile") {
        const user = await requireUser(request, response, "student");
        if (!user) return;
        const input = await readJson(request);
        const name = typeof input.name === "string" ? input.name.trim() : "";
        const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
        if (!validProfile(name, email)) {
          return sendJson(response, 400, { error: "Enter a valid name and email address." });
        }
        const updated = await updateUserProfile(user.id, { name, email });
        if (!updated) return sendJson(response, 404, { error: "Student profile not found." });
        return sendJson(response, 200, { user: publicUser(updated) });
      }

      if (request.method === "GET" && url.pathname === "/api/admin/students") {
        if (!await requireUser(request, response, "admin")) return;
        return sendJson(response, 200, await getStudents());
      }

      if (request.method === "GET" && url.pathname === "/api/admin/enrollments") {
        if (!await requireUser(request, response, "admin")) return;
        return sendJson(response, 200, await getAdminEnrollments());
      }

      if (request.method === "POST" && segments[0] === "api" &&
          segments[1] === "admin" && segments[2] === "enrollments" &&
          segments[3] && segments[4] === "approve") {
        if (!await requireUser(request, response, "admin")) return;
        const result = await approveWaitlistedEnrollment(segments[3]);
        if (result === "not_found") return sendJson(response, 404, { error: "Registration not found." });
        if (result === "full") return sendJson(response, 409, { error: "Course is full; the student remains waitlisted." });
        return sendJson(response, 200, { status: result });
      }

      if (request.method === "DELETE" && segments[0] === "api" &&
          segments[1] === "admin" && segments[2] === "enrollments" && segments[3]) {
        if (!await requireUser(request, response, "admin")) return;
        const removed = await removeEnrollment(segments[3]);
        if (!removed) return sendJson(response, 404, { error: "Registration not found." });
        return sendJson(response, 200, { message: "Registration removed." });
      }

      if (request.method === "DELETE" && segments[0] === "api" &&
          segments[1] === "me" && segments[2] === "enrollments" && segments[3]) {
        const user = await requireUser(request, response, "student");
        if (!user) return;
        const removed = await removeEnrollment(segments[3], user.id);
        if (!removed) return sendJson(response, 404, { error: "Registration not found." });
        return sendJson(response, 200, { message: "Registration withdrawn." });
      }

      if (request.method === "POST" && url.pathname === "/api/courses") {
        if (!await requireUser(request, response, "admin")) return;
        const input = await readJson(request);
        const { code, name, teacher, credits, capacity } = input;
        if (typeof code !== "string" || !code.trim() ||
            typeof name !== "string" || !name.trim() ||
            typeof teacher !== "string" || !teacher.trim() ||
            !validCredits(credits) || !validCapacity(capacity)) {
          return sendJson(response, 400, { error: "Provide a course code, name, teacher, valid credits, and capacity." });
        }
        if (code.trim().length > 40 || name.trim().length > 120 || teacher.trim().length > 120) {
          return sendJson(response, 400, { error: "Course code must be at most 40 characters; name and teacher must be at most 120 characters." });
        }
        const course = await createCourse({
          code: code.trim(),
          name: name.trim(),
          teacher: teacher.trim(),
          credits,
          capacity,
        });
        return sendJson(response, 201, course);
      }

      if (segments[0] === "api" && segments[1] === "courses" && segments[2]) {
        const code = decodeURIComponent(segments[2]);
        if (request.method === "POST" && segments.length === 4 && segments[3] === "enroll") {
          const user = await requireUser(request, response, "student");
          if (!user) return;
          const enrollment = await enrollUser(code, user.id);
          if (!enrollment) return sendJson(response, 404, { error: "Course not found." });
          return sendJson(response, 201, enrollment);
        }

        const user = await requireUser(request, response);
        if (!user) return;
        if (user.role !== "admin") {
          return sendJson(response, 403, { error: "You do not have permission to manage courses." });
        }
        const course = await getCourse(code);
        if (!course) return sendJson(response, 404, { error: "Course not found." });

        if (request.method === "PATCH" && segments.length === 3) {
          const input = await readJson(request);
          if (input.name !== undefined && (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 120)) {
            return sendJson(response, 400, { error: "Course name must be 1 to 120 characters." });
          }
          if (input.teacher !== undefined && (typeof input.teacher !== "string" || !input.teacher.trim() || input.teacher.trim().length > 120)) {
            return sendJson(response, 400, { error: "Teacher name must be 1 to 120 characters." });
          }
          if (input.credits !== undefined && !validCredits(input.credits)) {
            return sendJson(response, 400, { error: "Credits must be a whole number from 1 to 4294967295." });
          }
          if (input.capacity !== undefined && !validCapacity(input.capacity)) {
            return sendJson(response, 400, { error: "Capacity must be a whole number from 1 to 4294967295." });
          }
          const updatedCourse = await updateCourse(code, {
            ...(input.name !== undefined ? { name: input.name.trim() } : {}),
            ...(input.teacher !== undefined ? { teacher: input.teacher.trim() } : {}),
            ...(input.credits !== undefined ? { credits: input.credits } : {}),
            ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
          });
          if (!updatedCourse) return sendJson(response, 404, { error: "Course not found." });
          return sendJson(response, 200, updatedCourse);
        }

        if (request.method === "DELETE" && segments.length === 3) {
          await deleteCourse(code);
          return sendJson(response, 200, { message: "Course deleted." });
        }

        if (request.method === "POST" && segments.length === 4 && segments[3] === "students") {
          const input = await readJson(request);
          if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 120) {
            return sendJson(response, 400, { error: "Student name must be 1 to 120 characters." });
          }
          const updatedCourse = await enrollStudent(code, input.name.trim());
          if (!updatedCourse) return sendJson(response, 404, { error: "Course not found." });
          return sendJson(response, 201, updatedCourse);
        }
      }

      return sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      if (error instanceof DuplicateCourseError || error instanceof DuplicateEmailError ||
          error instanceof DuplicateEnrollmentError || error instanceof DuplicateStudentError ||
          error instanceof CourseCapacityError || error instanceof CourseFullError) {
        return sendJson(response, 409, { error: error.message });
      }
      const status = error.message === "Request body must be valid JSON." ||
        error.message === "Request body must be a JSON object." ||
        error.message === "Request body is too large." ? 400 : 500;
      if (status === 500) {
        console.error(error);
        return sendJson(response, status, { error: "Internal server error." });
      }
      return sendJson(response, status, { error: error.message });
    }
  });
}

if (require.main === module) {
  const server = createServer();
  initializeDatabase().then(() => {
    server.listen(PORT, "127.0.0.1", () => {
      console.log(`Course Management System available at http://localhost:${PORT}`);
    });
  }).catch(async (error) => {
    console.error(`MySQL startup failed: ${error.message}`);
    await closeDatabase();
    process.exitCode = 1;
  });
}

module.exports = { createServer };
