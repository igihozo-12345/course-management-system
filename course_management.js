// Run with: npm run cli

const readline = require("readline");
const {
  CourseFullError,
  DuplicateCourseError,
  DuplicateStudentError,
  closeDatabase,
  createCourse,
  deleteCourse: removeCourse,
  enrollStudent: addStudent,
  getCourse,
  getCourses,
  initializeDatabase,
  updateCourse: saveCourseChanges,
} = require("./database");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
let inputClosed = false;

async function ask(question) {
  process.stdout.write(question);
  const { value, done } = await lines.next();
  if (done) {
    inputClosed = true;
    return "";
  }
  return value.trim();
}

async function askForCourse() {
  const course = await getCourse(await ask("Course code: "));
  if (!course) console.log("Course not found.");
  return course;
}

function showCourse(course) {
  console.log(`${course.code} | ${course.name} | Teacher: ${course.teacher} | Credits: ${course.credits} | Students: ${course.students.length}`);
}

async function addCourse() {
  const code = await ask("Course code: ");
  if (!code) return console.log("Course code is required.");
  if (await getCourse(code)) return console.log("This course code already exists.");

  const name = await ask("Course name: ");
  const teacher = await ask("Teacher name: ");
  const credits = Number(await ask("Credits: "));

  if (!name || !teacher) return console.log("Name and teacher are required.");
  if (code.length > 40 || name.length > 120 || teacher.length > 120) {
    return console.log("Course code must be at most 40 characters; name and teacher must be at most 120 characters.");
  }
  if (!Number.isInteger(credits) || credits <= 0 || credits > 4294967295) {
    return console.log("Credits must be a whole number from 1 to 4294967295.");
  }

  try {
    await createCourse({ code, name, teacher, credits });
    console.log("Course added.");
  } catch (error) {
    if (!(error instanceof DuplicateCourseError)) throw error;
    console.log(error.message);
  }
}

async function listCourses() {
  const courses = await getCourses();
  if (courses.length === 0) return console.log("No courses yet.");
  courses.forEach(showCourse);
}

async function searchCourse() {
  const word = (await ask("Search by code or name: ")).toLowerCase();
  const courses = await getCourses();
  const results = courses.filter(
    (course) => course.code.toLowerCase().includes(word) || course.name.toLowerCase().includes(word)
  );
  if (results.length === 0) return console.log("No match found.");
  results.forEach(showCourse);
}

async function updateCourse() {
  const course = await askForCourse();
  if (!course) return;

  console.log("Press Enter to keep the old value.");
  const name = await ask(`Name (${course.name}): `);
  const teacher = await ask(`Teacher (${course.teacher}): `);
  const creditsText = await ask(`Credits (${course.credits}): `);
  const credits = creditsText ? Number(creditsText) : course.credits;

  if (inputClosed) return;
  if (name.length > 120 || teacher.length > 120) {
    return console.log("Name and teacher must be at most 120 characters.");
  }
  if (!Number.isInteger(credits) || credits <= 0 || credits > 4294967295) {
    return console.log("Credits must be a whole number from 1 to 4294967295.");
  }

  await saveCourseChanges(course.code, {
    name: name || course.name,
    teacher: teacher || course.teacher,
    credits,
  });
  console.log("Course updated.");
}

async function deleteCourse() {
  const course = await askForCourse();
  if (!course) return;

  const answer = await ask(`Delete ${course.name}? (y/n): `);
  if (answer.toLowerCase() !== "y") return console.log("Cancelled.");

  await removeCourse(course.code);
  console.log("Course deleted.");
}

async function enrollStudent() {
  const course = await askForCourse();
  if (!course) return;

  const student = await ask("Student name: ");
  if (!student) return console.log("Student name is required.");
  if (student.length > 120) return console.log("Student name must be at most 120 characters.");

  try {
    await addStudent(course.code, student);
    console.log("Student enrolled.");
  } catch (error) {
    if (error instanceof CourseFullError) {
      console.log("Course is at capacity. Increase its capacity before enrolling this student.");
      return;
    }
    if (!(error instanceof DuplicateStudentError)) throw error;
    console.log(error.message);
  }
}

async function listStudents() {
  const course = await askForCourse();
  if (!course) return;

  if (course.students.length === 0) return console.log("No students enrolled.");
  course.students.forEach((student, index) => console.log(`${index + 1}. ${student}`));
}

const menu = {
  1: ["Add course", addCourse],
  2: ["View all courses", listCourses],
  3: ["Search course", searchCourse],
  4: ["Update course", updateCourse],
  5: ["Delete course", deleteCourse],
  6: ["Enroll student", enrollStudent],
  7: ["View students in a course", listStudents],
};

async function main() {
  try {
    await initializeDatabase();
    while (true) {
      console.log("\n=== COURSE MANAGEMENT SYSTEM ===");
      for (const [key, [label]] of Object.entries(menu)) console.log(`${key}. ${label}`);
      console.log("0. Exit");

      const choice = await ask("Choose: ");
      if (inputClosed || choice === "0") break;

      if (menu[choice]) await menu[choice][1]();
      else console.log("Invalid choice.");
      if (inputClosed) break;
    }
    console.log("Goodbye!");
  } finally {
    rl.close();
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error(`Course management failed: ${error.message}`);
  process.exitCode = 1;
});
