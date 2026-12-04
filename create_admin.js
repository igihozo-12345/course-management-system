const {
  closeDatabase,
  createUser,
  initializeDatabase,
} = require("./database");
const { hashPassword } = require("./auth");

async function main() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD before creating the admin account.");
  }
  if (!ADMIN_NAME.trim() || ADMIN_NAME.trim().length > 120 || ADMIN_EMAIL.trim().length > 254 ||
      ADMIN_PASSWORD.length < 10 || ADMIN_PASSWORD.length > 128) {
    throw new Error("Admin name/email are too long, or the password is not 10-128 characters.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ADMIN_EMAIL.trim())) {
    throw new Error("ADMIN_EMAIL must be a valid email address.");
  }

  await initializeDatabase();
  const user = await createUser({
    name: ADMIN_NAME.trim(),
    email: ADMIN_EMAIL.trim().toLowerCase(),
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: "admin",
  });
  console.log(`Administrator account created for ${user.email}.`);
}

main()
  .catch((error) => {
    console.error(`Admin setup failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
