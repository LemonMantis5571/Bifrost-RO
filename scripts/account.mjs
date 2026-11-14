import { randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"

const accountName = /^[a-zA-Z0-9]{4,23}$/
const validGroup = group => Number.isInteger(group) && group >= 0 && group <= 99

function database(statement) {
  return spawnSync("docker", [
    "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db",
    "mariadb", "--user=ragnarok", "ragnarok",
  ], { cwd: new URL("..", import.meta.url), encoding: "utf8", input: statement })
}

// Changes an existing account's group, for example to take administrator rights away again.
export function setAccountGroup(username, group) {
  if (!accountName.test(username) || !validGroup(group)) throw new Error("Give an account name and a group from 0 to 99.")
  const result = database(`UPDATE login SET group_id=${group} WHERE userid='${username}';`)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error("Could not change the account. Check that the Bifrost database is running.")
}

// `group` is rAthena's account group: 0 is a player, 99 an administrator who can use every @command.
export function provisionAccount(username, password = randomBytes(10).toString("hex"), { group = 0 } = {}) {
  if (!validGroup(group)) throw new Error("The account group must be a number from 0 to 99.")
  if (!accountName.test(username) || !accountName.test(password)) {
    throw new Error("Account names and generated passwords must use 4–23 ASCII letters or digits.")
  }
  const result = database(`INSERT INTO login (userid,user_pass,sex,group_id) VALUES ('${username}','${password}','M',${group});\n`)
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
