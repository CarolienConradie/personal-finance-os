/**
 * The database the db tests run against. They empty it before every test, so it
 * must be a local throwaway: a local host and a name that says test.
 */
export function testDatabaseUrl(): string {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) {
    throw new Error("Set TEST_DATABASE_URL to a local Postgres database to run the db tests.");
  }

  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
  const name = url.pathname.replace(/^\//, "");
  if (!local || !/test/i.test(name)) {
    throw new Error(
      "TEST_DATABASE_URL must be a local database with 'test' in its name: the db tests empty it.",
    );
  }

  return value;
}
