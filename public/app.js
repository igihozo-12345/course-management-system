const loginScreen = document.querySelector("#login-screen");
const dashboardScreen = document.querySelector("#dashboard-screen");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const dashboardMessage = document.querySelector("#dashboard-message");
const accountBar = document.querySelector("#account-bar");
const courseForm = document.querySelector("#course-form");
const profileForm = document.querySelector("#profile-form");

let currentUser = null;
let courses = [];
let myEnrollments = [];
let adminEnrollments = [];
let students = [];
let editingCode = null;

async function request(path, options) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options && options.headers) },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

function showMessage(element, text, isError) {
  element.textContent = text;
  element.classList.toggle("message-error", Boolean(isError));
}

function makeCell(text, className) {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  cell.textContent = text;
  return cell;
}

function makeButton(label, className, handler, disabled) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.disabled = Boolean(disabled);
  button.addEventListener("click", handler);
  return button;
}

function makeCourseIdentity(course) {
  const cell = document.createElement("td");
  cell.className = "course-identity";
  const name = document.createElement("strong");
  name.textContent = course.name || course.course_name;
  const code = document.createElement("span");
  code.textContent = course.code || course.course_code;
  cell.append(name, code);
  return cell;
}

function makeStatus(status) {
  const cell = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `status-pill status-${status}`;
  badge.textContent = status;
  cell.append(badge);
  return cell;
}

function updateHeader(user) {
  currentUser = user;
  loginScreen.hidden = Boolean(user);
  dashboardScreen.hidden = !user;
  accountBar.hidden = !user;
  if (!user) return;
  document.querySelector("#account-name").textContent = user.name;
  document.querySelector("#role-badge").textContent = user.role;
}

function setDashboardText() {
  const isAdmin = currentUser.role === "admin";
  document.querySelector("#dashboard-heading").textContent =
    `Welcome, ${currentUser.name.split(" ")[0]}`;
  document.querySelector("#dashboard-copy").textContent = isAdmin
    ? "Manage the course catalogue, student profiles, and enrollment."
    : "Explore courses and keep track of your registrations.";
  document.querySelector("#dashboard-eyebrow").textContent =
    isAdmin ? "ADMINISTRATOR WORKSPACE" : "STUDENT WORKSPACE";
  document.querySelector("#dashboard-date").textContent =
    new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(new Date());
  document.querySelector("#admin-view").hidden = !isAdmin;
  document.querySelector("#student-view").hidden = isAdmin;
}

function updateSummary() {
  const firstLabel = document.querySelector("#stat-one-label");
  const secondLabel = document.querySelector("#stat-two-label");
  const thirdLabel = document.querySelector("#stat-three-label");
  if (currentUser.role === "admin") {
    firstLabel.textContent = "Courses";
    secondLabel.textContent = "Student profiles";
    thirdLabel.textContent = "Waiting";
    document.querySelector("#stat-one").textContent = courses.length;
    document.querySelector("#stat-two").textContent = students.length;
    document.querySelector("#stat-three").textContent =
      adminEnrollments.filter((entry) => entry.status === "waitlisted").length;
  } else {
    firstLabel.textContent = "Available courses";
    secondLabel.textContent = "Enrolled";
    thirdLabel.textContent = "Waitlisted";
    document.querySelector("#stat-one").textContent = courses.length;
    document.querySelector("#stat-two").textContent =
      myEnrollments.filter((entry) => entry.status === "enrolled").length;
    document.querySelector("#stat-three").textContent =
      myEnrollments.filter((entry) => entry.status === "waitlisted").length;
  }
}

function renderAdminCourses() {
  const query = document.querySelector("#course-search").value.trim().toLowerCase();
  const visible = courses.filter((course) =>
    course.code.toLowerCase().includes(query) || course.name.toLowerCase().includes(query)
  );
  const list = document.querySelector("#admin-course-list");
  list.replaceChildren();

  for (const course of visible) {
    const row = document.createElement("tr");
    const seats = document.createElement("td");
    seats.className = "seat-count";
    seats.textContent = `${course.enrolledCount}/${course.capacity}`;
    const roster = document.createElement("td");
    roster.textContent = `${course.waitlistCount} waiting`;
    const actions = document.createElement("td");
    actions.className = "row-actions";
    actions.append(
      makeButton("Edit", "text-button", () => startEditCourse(course)),
      makeButton("Delete", "text-button text-danger", async () => {
        if (!window.confirm(`Delete ${course.name} and its registrations?`)) return;
        try {
          await request(`/api/courses/${encodeURIComponent(course.code)}`, { method: "DELETE" });
          await refreshDashboard();
          showMessage(dashboardMessage, "Course and its registrations deleted.", false);
        } catch (error) {
          showMessage(dashboardMessage, error.message, true);
        }
      }),
    );
    row.append(makeCourseIdentity(course), makeCell(course.teacher), seats, roster, actions);
    list.append(row);
  }
  document.querySelector("#admin-course-empty").hidden = visible.length > 0;
}

function renderAdminEnrollments() {
  const list = document.querySelector("#admin-enrollment-list");
  list.replaceChildren();
  for (const enrollment of adminEnrollments) {
    const row = document.createElement("tr");
    const student = document.createElement("td");
    student.className = "course-identity";
    const name = document.createElement("strong");
    name.textContent = enrollment.student_name;
    const email = document.createElement("span");
    email.textContent = enrollment.email;
    student.append(name, email);

    const actions = document.createElement("td");
    actions.className = "row-actions";
    if (enrollment.status === "waitlisted") {
      actions.append(makeButton("Promote", "text-button", async () => {
        try {
          const result = await request(`/api/admin/enrollments/${enrollment.id}/approve`, { method: "POST" });
          showMessage(dashboardMessage, result.status === "already_enrolled"
            ? "Student is already enrolled."
            : "Student promoted from the waitlist.", false);
          await refreshDashboard();
        } catch (error) {
          showMessage(dashboardMessage, error.message, true);
        }
      }));
    }
    actions.append(makeButton("Remove", "text-button text-danger", async () => {
      if (!window.confirm(`Remove ${enrollment.student_name} from ${enrollment.course_name}?`)) return;
      try {
        await request(`/api/admin/enrollments/${enrollment.id}`, { method: "DELETE" });
        await refreshDashboard();
        showMessage(dashboardMessage, "Registration removed.", false);
      } catch (error) {
        showMessage(dashboardMessage, error.message, true);
      }
    }));
    row.append(student, makeCell(enrollment.course_name), makeStatus(enrollment.status), actions);
    list.append(row);
  }
  document.querySelector("#admin-enrollment-empty").hidden = adminEnrollments.length > 0;
}

function renderStudents() {
  const list = document.querySelector("#student-directory");
  list.replaceChildren();
  for (const student of students) {
    const row = document.createElement("tr");
    row.append(makeCell(student.name), makeCell(student.email));
    list.append(row);
  }
  document.querySelector("#student-directory-empty").hidden = students.length > 0;
}

function renderStudentCourses() {
  const query = document.querySelector("#student-course-search").value.trim().toLowerCase();
  const visible = courses.filter((course) =>
    course.code.toLowerCase().includes(query) || course.name.toLowerCase().includes(query)
  );
  const enrollments = new Map(myEnrollments.map((entry) => [entry.course_code, entry]));
  const list = document.querySelector("#student-course-list");
  list.replaceChildren();

  for (const course of visible) {
    const row = document.createElement("tr");
    const seats = document.createElement("td");
    seats.className = "seat-count";
    seats.textContent = `${course.enrolledCount}/${course.capacity}`;
    const waitlist = makeCell(String(course.waitlistCount));
    const action = document.createElement("td");
    const enrollment = enrollments.get(course.code);
    const label = enrollment
      ? enrollment.status === "enrolled" ? "Enrolled" : "Waitlisted"
      : course.enrolledCount >= course.capacity ? "Join waitlist" : "Register";
    action.append(makeButton(label, enrollment ? "button button-quiet" : "button button-primary", async () => {
      try {
        const result = await request(`/api/courses/${encodeURIComponent(course.code)}/enroll`, { method: "POST" });
        await refreshDashboard();
        showMessage(dashboardMessage, result.status === "waitlisted"
          ? "Course is full. You have been added to the waitlist."
          : "You are registered for this course.", false);
      } catch (error) {
        showMessage(dashboardMessage, error.message, true);
      }
    }, Boolean(enrollment)));
    row.append(makeCourseIdentity(course), makeCell(course.teacher), seats, waitlist, action);
    list.append(row);
  }
  document.querySelector("#student-course-empty").hidden = visible.length > 0;
}

function renderMyEnrollments() {
  const list = document.querySelector("#my-enrollment-list");
  list.replaceChildren();
  for (const enrollment of myEnrollments) {
    const row = document.createElement("tr");
    const action = document.createElement("td");
    action.append(makeButton("Withdraw", "text-button text-danger", async () => {
      if (!window.confirm(`Withdraw from ${enrollment.course_name}?`)) return;
      try {
        await request(`/api/me/enrollments/${enrollment.id}`, { method: "DELETE" });
        await refreshDashboard();
        showMessage(dashboardMessage, "You have withdrawn from the course.", false);
      } catch (error) {
        showMessage(dashboardMessage, error.message, true);
      }
    }));
    row.append(
      makeCourseIdentity(enrollment),
      makeCell(enrollment.teacher),
      makeStatus(enrollment.status),
      action,
    );
    list.append(row);
  }
  document.querySelector("#my-enrollment-empty").hidden = myEnrollments.length > 0;
}

async function refreshDashboard() {
  const data = await request("/api/courses");
  courses = data;
  if (currentUser.role === "admin") {
    [adminEnrollments, students] = await Promise.all([
      request("/api/admin/enrollments"),
      request("/api/admin/students"),
    ]);
    renderAdminCourses();
    renderAdminEnrollments();
    renderStudents();
  } else {
    myEnrollments = await request("/api/me/enrollments");
    profileForm.elements.name.value = currentUser.name;
    profileForm.elements.email.value = currentUser.email;
    renderStudentCourses();
    renderMyEnrollments();
  }
  updateSummary();
}

function showDashboard(user) {
  updateHeader(user);
  setDashboardText();
  return refreshDashboard();
}

function resetCourseForm() {
  editingCode = null;
  courseForm.reset();
  courseForm.elements.code.readOnly = false;
  courseForm.elements.capacity.value = 30;
  document.querySelector("#course-form-heading").textContent = "Add a course";
  document.querySelector("#save-course-button").textContent = "Add course";
  document.querySelector("#cancel-course-edit").hidden = true;
}

function startEditCourse(course) {
  editingCode = course.code;
  courseForm.elements.code.value = course.code;
  courseForm.elements.code.readOnly = true;
  courseForm.elements.name.value = course.name;
  courseForm.elements.teacher.value = course.teacher;
  courseForm.elements.credits.value = course.credits;
  courseForm.elements.capacity.value = course.capacity;
  document.querySelector("#course-form-heading").textContent = "Edit a course";
  document.querySelector("#save-course-button").textContent = "Save changes";
  document.querySelector("#cancel-course-edit").hidden = false;
  courseForm.elements.name.focus();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector("button[type=submit]");
  button.disabled = true;
  const data = new FormData(loginForm);
  try {
    const result = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
    });
    loginForm.reset();
    await showDashboard(result.user);
    showMessage(dashboardMessage, `Welcome back, ${result.user.name}.`, false);
  } catch (error) {
    showMessage(loginMessage, error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/auth/logout", { method: "POST" });
    updateHeader(null);
    loginForm.reset();
    showMessage(loginMessage, "You have signed out.", false);
  } catch (error) {
    showMessage(dashboardMessage, error.message, true);
  }
});

courseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(courseForm);
  const course = {
    code: data.get("code"),
    name: data.get("name"),
    teacher: data.get("teacher"),
    credits: Number(data.get("credits")),
    capacity: Number(data.get("capacity")),
  };
  try {
    if (editingCode) {
      const { code, ...changes } = course;
      await request(`/api/courses/${encodeURIComponent(editingCode)}`, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      showMessage(dashboardMessage, "Course details updated.", false);
    } else {
      await request("/api/courses", { method: "POST", body: JSON.stringify(course) });
      showMessage(dashboardMessage, "Course added to the catalogue.", false);
    }
    resetCourseForm();
    await refreshDashboard();
  } catch (error) {
    showMessage(dashboardMessage, error.message, true);
  }
});

document.querySelector("#cancel-course-edit").addEventListener("click", resetCourseForm);
document.querySelector("#course-search").addEventListener("input", renderAdminCourses);
document.querySelector("#student-course-search").addEventListener("input", renderStudentCourses);

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(profileForm);
  try {
    const result = await request("/api/me/profile", {
      method: "PATCH",
      body: JSON.stringify({ name: data.get("name"), email: data.get("email") }),
    });
    currentUser = result.user;
    document.querySelector("#account-name").textContent = currentUser.name;
    setDashboardText();
    showMessage(dashboardMessage, "Profile saved.", false);
  } catch (error) {
    showMessage(dashboardMessage, error.message, true);
  }
});

async function initialize() {
  try {
    const result = await request("/api/session");
    if (result.user) await showDashboard(result.user);
    else {
      updateHeader(null);
      if (new URLSearchParams(window.location.search).get("registered") === "1") {
        showMessage(loginMessage, "Your account was created. Sign in to continue.", false);
        loginForm.elements.email.focus();
      }
    }
  } catch (error) {
    updateHeader(null);
    showMessage(loginMessage, error.message, true);
  }
}

initialize();
