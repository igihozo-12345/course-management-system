require("dotenv").config();

const mysql = require("mysql2/promise");

let pool;

class DuplicateCourseError extends Error {
  constructor() {
    super("This course code already exists.");
    this.name = "DuplicateCourseError";
  }
}

class DuplicateStudentError extends Error {
  constructor() {
    super("Student is already enrolled.");
    this.name = "DuplicateStudentError";
  }
}

class DuplicateEmailError extends Error {
  constructor() {
    super("An account with this email already exists.");
    this.name = "DuplicateEmailError";
  }
}

class DuplicateEnrollmentError extends Error {
  constructor() {
    super("You are already registered for this course.");
    this.name = "DuplicateEnrollmentError";
  }
}

class CourseCapacityError extends Error {
  constructor() {
    super("Course capacity cannot be lower than its current enrollment.");
    this.name = "CourseCapacityError";
  }
}

class CourseFullError extends Error {
  constructor() {
    super("The course is at capacity.");
    this.name = "CourseFullError";
  }
}

function getPool() {
  if (!pool) {
    const required = ["MYSQL_HOST", "MYSQL_USER", "MYSQL_DATABASE"];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length) {
      throw new Error(`Missing MySQL environment variables: ${missing.join(", ")}`);
    }

    const port = Number(process.env.MYSQL_PORT || 3306);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("MYSQL_PORT must be a valid TCP port.");
    }

    pool = mysql.createPool({
      host: process.env.MYSQL_HOST,
      port,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD || "",
      database: process.env.MYSQL_DATABASE,
      waitForConnections: true,
      connectionLimit: 10,
      charset: "utf8mb4",
    });
  }
  return pool;
}

async function initializeDatabase() {
  const connectionPool = getPool();
  await connectionPool.query(`
    CREATE TABLE IF NOT EXISTS courses (
      code VARCHAR(40) NOT NULL,
      name VARCHAR(120) NOT NULL,
      teacher VARCHAR(120) NOT NULL,
      credits INT UNSIGNED NOT NULL,
      capacity INT UNSIGNED NOT NULL DEFAULT 30,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  const [capacityColumns] = await connectionPool.execute(
    `SELECT COUNT(*) AS total FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'courses' AND column_name = 'capacity'`,
  );
  if (Number(capacityColumns[0].total) === 0) {
    await connectionPool.query(
      "ALTER TABLE courses ADD COLUMN capacity INT UNSIGNED NOT NULL DEFAULT 30",
    );
  }

  await connectionPool.query(`
    CREATE TABLE IF NOT EXISTS students (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      course_code VARCHAR(40) NOT NULL,
      name VARCHAR(120) NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_course_student (course_code, name),
      CONSTRAINT fk_students_course FOREIGN KEY (course_code)
        REFERENCES courses (code) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await connectionPool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('admin', 'student') NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_users_email (email)
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await connectionPool.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash CHAR(64) NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      expires_at DATETIME NOT NULL,
      PRIMARY KEY (token_hash),
      KEY idx_sessions_expiration (expires_at),
      CONSTRAINT fk_sessions_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await connectionPool.query(`
    CREATE TABLE IF NOT EXISTS enrollments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      course_code VARCHAR(40) NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      status ENUM('enrolled', 'waitlisted') NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_course_user (course_code, user_id),
      KEY idx_course_status_created (course_code, status, created_at),
      KEY idx_enrollment_user (user_id),
      CONSTRAINT fk_enrollments_course FOREIGN KEY (course_code)
        REFERENCES courses (code) ON DELETE CASCADE,
      CONSTRAINT fk_enrollments_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await connectionPool.execute("DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP");
}

async function getCourses() {
  const connectionPool = getPool();
  const [rows] = await connectionPool.query(
    "SELECT code, name, teacher, credits, capacity FROM courses ORDER BY code",
  );
  const [legacyStudents] = await connectionPool.query(
    "SELECT course_code, name FROM students ORDER BY id",
  );
  const [accountEnrollments] = await connectionPool.query(
    `SELECT e.course_code, e.status, u.name
     FROM enrollments e JOIN users u ON u.id = e.user_id
     ORDER BY e.id`,
  );

  const result = new Map(rows.map((course) => [course.code, {
    ...course,
    credits: Number(course.credits),
    capacity: Number(course.capacity),
    students: [],
    enrolledCount: 0,
    waitlistCount: 0,
  }]));
  for (const student of legacyStudents) {
    const course = result.get(student.course_code);
    if (course) course.students.push(student.name);
  }
  for (const enrollment of accountEnrollments) {
    const course = result.get(enrollment.course_code);
    if (!course) continue;
    if (enrollment.status === "enrolled") course.students.push(enrollment.name);
    else course.waitlistCount += 1;
  }
  for (const course of result.values()) course.enrolledCount = course.students.length;
  return Array.from(result.values());
}

async function getCourse(code) {
  const courses = await getCourses();
  return courses.find((course) => course.code.toLowerCase() === code.toLowerCase()) || null;
}

async function createCourse(course) {
  try {
    await getPool().execute(
      "INSERT INTO courses (code, name, teacher, credits, capacity) VALUES (?, ?, ?, ?, ?)",
      [course.code, course.name, course.teacher, course.credits, course.capacity || 30],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new DuplicateCourseError();
    throw error;
  }
  return getCourse(course.code);
}

async function updateCourse(code, changes) {
  const connection = await getPool().getConnection();
  let updatedCode;
  try {
    await connection.beginTransaction();
    const [courseRows] = await connection.execute(
      "SELECT code, capacity FROM courses WHERE code = ? FOR UPDATE",
      [code],
    );
    if (courseRows.length === 0) {
      await connection.commit();
      return null;
    }

    const fields = ["name", "teacher", "credits", "capacity"].filter((field) =>
      Object.prototype.hasOwnProperty.call(changes, field)
    );
    if (fields.includes("capacity")) {
      const [counts] = await connection.execute(
        `SELECT
           (SELECT COUNT(*) FROM students WHERE course_code = ?) +
           (SELECT COUNT(*) FROM enrollments WHERE course_code = ? AND status = 'enrolled')
           AS enrolled`,
        [courseRows[0].code, courseRows[0].code],
      );
      if (changes.capacity < Number(counts[0].enrolled)) throw new CourseCapacityError();
    }
    if (fields.length) {
      const assignments = fields.map((field) => `${field} = ?`).join(", ");
      await connection.execute(
        `UPDATE courses SET ${assignments} WHERE code = ?`,
        [...fields.map((field) => changes[field]), courseRows[0].code],
      );
    }
    if (fields.includes("capacity") && changes.capacity > Number(courseRows[0].capacity)) {
      let promoted;
      do {
        promoted = await promoteNextWaitlisted(connection, courseRows[0].code, changes.capacity);
      } while (promoted);
    }
    updatedCode = courseRows[0].code;
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getCourse(updatedCode);
}

async function deleteCourse(code) {
  const [result] = await getPool().execute("DELETE FROM courses WHERE code = ?", [code]);
  return result.affectedRows > 0;
}

async function enrollStudent(code, name) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [courses] = await connection.execute(
      "SELECT code, capacity FROM courses WHERE code = ? FOR UPDATE",
      [code],
    );
    if (courses.length === 0) {
      await connection.commit();
      return null;
    }
    const course = courses[0];
    if (await countEnrolled(connection, course.code) >= Number(course.capacity)) {
      throw new CourseFullError();
    }
    await connection.execute("INSERT INTO students (course_code, name) VALUES (?, ?)", [course.code, name]);
    await connection.commit();
    return getCourse(course.code);
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") throw new DuplicateStudentError();
    throw error;
  } finally {
    connection.release();
  }
}

async function createUser({ name, email, passwordHash, role }) {
  try {
    const [result] = await getPool().execute(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      [name, email, passwordHash, role],
    );
    return { id: result.insertId, name, email, role };
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new DuplicateEmailError();
    throw error;
  }
}

async function getUserByEmail(email) {
  const [rows] = await getPool().execute(
    "SELECT id, name, email, password_hash, role FROM users WHERE email = ? LIMIT 1",
    [email],
  );
  return rows[0] || null;
}

async function updateUserProfile(userId, { name, email }) {
  try {
    await getPool().execute(
      "UPDATE users SET name = ?, email = ? WHERE id = ? AND role = 'student'",
      [name, email, userId],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new DuplicateEmailError();
    throw error;
  }
  const [rows] = await getPool().execute(
    "SELECT id, name, email, role FROM users WHERE id = ? AND role = 'student' LIMIT 1",
    [userId],
  );
  return rows[0] || null;
}

async function createSession(tokenHash, userId, expiresAt) {
  await getPool().execute(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    [tokenHash, userId, expiresAt],
  );
}

async function getSession(tokenHash) {
  const [rows] = await getPool().execute(
    `SELECT u.id, u.name, u.email, u.role
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > CURRENT_TIMESTAMP
     LIMIT 1`,
    [tokenHash],
  );
  return rows[0] || null;
}

async function deleteSession(tokenHash) {
  await getPool().execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
}

async function getMyEnrollments(userId) {
  const [rows] = await getPool().execute(
    `SELECT e.id, e.course_code, c.name AS course_name, c.teacher, c.credits,
            e.status, e.created_at
     FROM enrollments e JOIN courses c ON c.code = e.course_code
     WHERE e.user_id = ? ORDER BY e.created_at DESC, e.id DESC`,
    [userId],
  );
  return rows.map((row) => ({ ...row, credits: Number(row.credits) }));
}

async function getAdminEnrollments() {
  const [rows] = await getPool().query(
    `SELECT e.id, e.course_code, c.name AS course_name, u.name AS student_name,
            u.email, e.status, e.created_at
     FROM enrollments e
     JOIN courses c ON c.code = e.course_code
     JOIN users u ON u.id = e.user_id
     ORDER BY e.created_at DESC, e.id DESC`,
  );
  return rows;
}

async function getStudents() {
  const [rows] = await getPool().query(
    "SELECT id, name, email, created_at FROM users WHERE role = 'student' ORDER BY name, id",
  );
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

async function countEnrolled(connection, code) {
  const [rows] = await connection.execute(
    `SELECT
       (SELECT COUNT(*) FROM students WHERE course_code = ?) +
       (SELECT COUNT(*) FROM enrollments WHERE course_code = ? AND status = 'enrolled')
       AS enrolled`,
    [code, code],
  );
  return Number(rows[0].enrolled);
}

async function promoteNextWaitlisted(connection, code, capacity) {
  if (await countEnrolled(connection, code) >= capacity) return false;
  const [rows] = await connection.execute(
    `SELECT id FROM enrollments
     WHERE course_code = ? AND status = 'waitlisted'
     ORDER BY created_at, id LIMIT 1 FOR UPDATE`,
    [code],
  );
  if (rows.length === 0) return false;
  await connection.execute(
    "UPDATE enrollments SET status = 'enrolled' WHERE id = ?",
    [rows[0].id],
  );
  return true;
}

async function enrollUser(code, userId) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [courses] = await connection.execute(
      "SELECT code, capacity FROM courses WHERE code = ? FOR UPDATE",
      [code],
    );
    if (courses.length === 0) {
      await connection.commit();
      return null;
    }
    const course = courses[0];
    const [existing] = await connection.execute(
      "SELECT id FROM enrollments WHERE course_code = ? AND user_id = ?",
      [course.code, userId],
    );
    if (existing.length) throw new DuplicateEnrollmentError();

    const occupied = await countEnrolled(connection, course.code);
    const status = occupied < Number(course.capacity) ? "enrolled" : "waitlisted";
    await connection.execute(
      "INSERT INTO enrollments (course_code, user_id, status) VALUES (?, ?, ?)",
      [course.code, userId, status],
    );
    await connection.commit();
    return { courseCode: course.code, status };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function approveWaitlistedEnrollment(enrollmentId) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [items] = await connection.execute(
      "SELECT course_code, status FROM enrollments WHERE id = ?",
      [enrollmentId],
    );
    if (items.length === 0) {
      await connection.commit();
      return "not_found";
    }
    const [courses] = await connection.execute(
      "SELECT code, capacity FROM courses WHERE code = ? FOR UPDATE",
      [items[0].course_code],
    );
    if (courses.length === 0) {
      await connection.commit();
      return "not_found";
    }
    const [currentItems] = await connection.execute(
      "SELECT status FROM enrollments WHERE id = ? FOR UPDATE",
      [enrollmentId],
    );
    if (currentItems.length === 0) {
      await connection.commit();
      return "not_found";
    }
    if (currentItems[0].status === "enrolled") {
      await connection.commit();
      return "already_enrolled";
    }
    if (await countEnrolled(connection, courses[0].code) >= Number(courses[0].capacity)) {
      await connection.commit();
      return "full";
    }
    await connection.execute(
      "UPDATE enrollments SET status = 'enrolled' WHERE id = ?",
      [enrollmentId],
    );
    await connection.commit();
    return "approved";
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function removeEnrollment(enrollmentId, userId) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const params = userId === undefined ? [enrollmentId] : [enrollmentId, userId];
    const userClause = userId === undefined ? "" : " AND user_id = ?";
    const [items] = await connection.execute(
      `SELECT course_code FROM enrollments WHERE id = ?${userClause}`,
      params,
    );
    if (items.length === 0) {
      await connection.commit();
      return false;
    }
    const [courses] = await connection.execute(
      "SELECT code, capacity FROM courses WHERE code = ? FOR UPDATE",
      [items[0].course_code],
    );
    await connection.execute(
      `DELETE FROM enrollments WHERE id = ?${userClause}`,
      params,
    );
    if (courses.length) await promoteNextWaitlisted(connection, courses[0].code, Number(courses[0].capacity));
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function migrateCourses(courses) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    for (const [index, course] of courses.entries()) {
      if (!course || typeof course.code !== "string" || !course.code.trim() ||
          typeof course.name !== "string" || !course.name.trim() ||
          typeof course.teacher !== "string" || !course.teacher.trim() ||
          !Number.isInteger(course.credits) || course.credits <= 0 || course.credits > 4294967295 ||
          !Array.isArray(course.students) ||
          course.code.trim().length > 40 || course.name.trim().length > 120 ||
          course.teacher.trim().length > 120) {
        throw new Error(`Invalid course record at index ${index}.`);
      }

      const code = course.code.trim();
      await connection.execute(
        "INSERT INTO courses (code, name, teacher, credits, capacity) VALUES (?, ?, ?, ?, ?)",
        [code, course.name.trim(), course.teacher.trim(), course.credits, Math.max(30, course.students.length)],
      );
      for (const student of course.students) {
        if (typeof student !== "string" || !student.trim() || student.trim().length > 120) {
          throw new Error(`Invalid student entry in course ${code}.`);
        }
        await connection.execute(
          "INSERT INTO students (course_code, name) VALUES (?, ?)",
          [code, student.trim()],
        );
      }
    }
    await connection.commit();
    return courses.length;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function closeDatabase() {
  if (pool) {
    const connectionPool = pool;
    pool = undefined;
    await connectionPool.end();
  }
}

module.exports = {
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
  getPool,
  getSession,
  getStudents,
  getUserByEmail,
  initializeDatabase,
  migrateCourses,
  removeEnrollment,
  updateUserProfile,
  updateCourse,
};
