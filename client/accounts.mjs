// @ts-check
// Rules for creating an account through rAthena's own registration (the "_M" / "_F" suffix on the name).
// They are the limits the login server enforces; it answers every violation with the same refusal code, so the
// sign-in screen checks them first and can say exactly what is wrong.
import { ui } from "./strings.mjs"

export const accountRules = { nameMin: 6, nameMax: 21, passwordMin: 6, passwordMax: 23 }

const namePattern = /^[A-Za-z0-9]+$/

// Returns the message to show, or undefined when the details are acceptable.
export function checkRegistration({ name, password, repeat }) {
  if (name.length < accountRules.nameMin || name.length > accountRules.nameMax || !namePattern.test(name)) return ui.register.errors.name
  if (password.length < accountRules.passwordMin || password.length > accountRules.passwordMax) return ui.register.errors.password
  if (repeat !== undefined && repeat !== password) return ui.register.errors.mismatch
  return undefined
}

// rAthena creates the account when the name ends in _M or _F, and then signs the player straight in.
export const registrationName = (name, sex) => `${name}_${sex === "Female" ? "F" : "M"}`
