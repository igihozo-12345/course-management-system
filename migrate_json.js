const fs = require("fs");
const path = require("path");
const { closeDatabase, getCourses, initializeDatabase, migrateCourses } = require("./database");

async function main() {
  const dataFile = path.join(__dirname, "courses.json");
  const courses = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  if (!Array.isArray(courses)) throw new Error("courses.json must contain an array of courses.");

  await initializeDatabase();
  if ((await getCourses()).length > 0) {
    throw new Error("The MySQL courses table is not empty. Migrate only into an empty database.");
  }

  const count = await migrateCourses(courses);
  console.log(`Migrated ${count} course(s) and their student registrations to MySQL.`);
}

main()
  .catch((error) => {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
