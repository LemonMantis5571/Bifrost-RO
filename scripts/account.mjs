import { randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"

export function provisionAccount(username, password = randomBytes(10).toString("hex")) {
  if (!/^[a-zA-Z0-9]{4,23}$/.test(username) || !/^[a-zA-Z0-9]{4,23}$/.test(password)) {
    throw new Error("Account names and generated passwords must use 4–23 ASCII letters or digits.")
  }
  const result = spawnSync("docker", [
    "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db",
    "mariadb", "--user=ragnarok", "ragnarok",
  ], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    input: `INSERT INTO login (userid,user_pass,sex) VALUES ('${username}','${password}','M');\n`,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const reason = /duplicate entry/i.test(result.stderr) ? "That username already exists." : "Check that the Bifrost database is running."
    throw new Error(`Could not create the account. ${reason}`)
  }
  return { username, password }
}

if (process.argv[1] && import.meta.filename.toLowerCase() === process.argv[1].toLowerCase()) {
  try {
    const { username, password } = provisionAccount(process.argv[2] ?? "")
    console.log(`Username: ${username}\nPassword: ${password}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
