// Sign-in, account creation and character selection.
import { checkRegistration } from "../accounts.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

const brand = () => el("div", { class: "brand" },
  el("div", { class: "brand-mark", "aria-hidden": "true" }),
  el("div", {},
    el("h1", {}, ui.appName, el("span", { class: "beta-badge", textContent: ui.beta, title: ui.betaHint })),
    el("p", { textContent: ui.tagline })))

// `portrait(canvas, character)` draws the character's sprite into a card's canvas.
// `onRetry()` asks the host again from the screen that says it has closed.
export function createScreens(root, { onLogin, onRegister, onSelect, onCreate, onDisconnect, onRetry = () => {}, jobName = () => "", mapName = map => map, portrait = () => {} }) {
  let registering = false

  // ---- sign in ----
  const username = el("input", { name: "username", required: true, maxLength: 23, autocomplete: "username", spellcheck: false })
  const password = el("input", { name: "password", type: "password", required: true, maxLength: 23, autocomplete: "current-password" })
  const submit = el("button", { class: "btn primary", type: "submit", textContent: ui.login.submit })
  const loginForm = el("form", {
    onSubmit: event => {
      event.preventDefault()
      onLogin(username.value.trim(), password.value)
      password.value = ""
    },
  },
  el("label", { class: "field" }, el("span", { textContent: ui.login.username }), username),
  el("label", { class: "field" }, el("span", { textContent: ui.login.password }), password),
  submit)

  // ---- create an account ----
  const newUsername = el("input", { name: "new-username", required: true, maxLength: 21, autocomplete: "username", spellcheck: false })
  const newPassword = el("input", { name: "new-password", type: "password", required: true, maxLength: 23, autocomplete: "new-password" })
  const repeatPassword = el("input", { name: "repeat-password", type: "password", required: true, maxLength: 23, autocomplete: "new-password" })
  const sex = el("select", { name: "sex" },
    el("option", { value: "Male", textContent: ui.register.male }), el("option", { value: "Female", textContent: ui.register.female }))
  const registerSubmit = el("button", { class: "btn primary", type: "submit", textContent: ui.register.submit })
  const registerForm = el("form", {
    hidden: true,
    onSubmit: event => {
      event.preventDefault()
      const details = { name: newUsername.value.trim(), password: newPassword.value, repeat: repeatPassword.value }
      const problem = checkRegistration(details)
      if (problem) return setStatus(problem, true)
      onRegister(details.name, details.password, sex.value)
      newPassword.value = ""
      repeatPassword.value = ""
    },
  },
  el("label", { class: "field" }, el("span", { textContent: ui.register.username }), newUsername, el("small", { textContent: ui.register.usernameHint })),
  el("label", { class: "field" }, el("span", { textContent: ui.register.password }), newPassword, el("small", { textContent: ui.register.passwordHint })),
  el("label", { class: "field" }, el("span", { textContent: ui.register.repeat }), repeatPassword),
  el("label", { class: "field" }, el("span", { textContent: ui.register.sex }), sex),
  registerSubmit)

  const heading = el("h2", { textContent: ui.login.title })
  const switchMode = el("button", { class: "link-button", type: "button", textContent: ui.login.createAccount, onClick: () => setMode(!registering) })
  const loginStatus = el("p", { class: "status-line", role: "status" })
  const login = el("section", { class: "screen", id: "screen-login", "aria-label": ui.appName },
    el("div", { class: "card panel" }, brand(), heading, loginForm, registerForm, loginStatus,
      el("p", { class: "switch" }, switchMode)))

  function setMode(value) {
    registering = value
    loginForm.hidden = value
    registerForm.hidden = !value
    heading.textContent = value ? ui.register.title : ui.login.title
    switchMode.textContent = value ? ui.register.back : ui.login.createAccount
    setStatus("")
    ;(value ? newUsername : username).focus()
  }

  // ---- characters ----
  const list = el("ul", { class: "character-list" })
  const newName = el("input", { name: "name", required: true, minLength: 4, maxLength: 23, autocomplete: "off", spellcheck: false })
  const create = el("form", {
    onSubmit: event => {
      event.preventDefault()
      onCreate(newName.value.trim())
      newName.value = ""
    },
  },
  el("label", { class: "field" }, el("span", { textContent: ui.characters.newName }), newName),
  el("button", { class: "btn wide", type: "submit", textContent: ui.characters.create }))
  const characterStatus = el("p", { class: "status-line", role: "status" })
  const createDivider = el("div", { class: "divider", textContent: ui.characters.create })
  const characters = el("section", { class: "screen", id: "screen-characters", hidden: true, "aria-labelledby": "characters-title" },
    el("div", { class: "card panel" }, brand(),
      el("h2", { id: "characters-title", textContent: ui.characters.title }),
      list, createDivider, create, characterStatus,
      el("p", { class: "switch" }, el("button", { class: "link-button", type: "button", textContent: ui.characters.disconnect, onClick: onDisconnect }))))

  // ---- the host has closed ----
  const closedTitle = el("h2", { id: "closed-title" })
  const closedText = el("p", { class: "closed-text" })
  const closedStatus = el("p", { class: "status-line", role: "status" })
  const retry = el("button", { class: "btn wide", type: "button", textContent: ui.host.retry, onClick: () => onRetry() })
  const closed = el("section", { class: "screen", id: "screen-closed", hidden: true, "aria-labelledby": "closed-title" },
    el("div", { class: "card panel" }, brand(), closedTitle, closedText, retry, closedStatus))

  root.append(login, characters, closed)
  const setStatus = (message = "", error = false) => {
    for (const line of [loginStatus, characterStatus]) {
      line.textContent = message
      line.classList.toggle("error", error)
    }
  }

  return {
    setStatus,
    showLogin(message = "", error = false) {
      login.hidden = false
      characters.hidden = true
      closed.hidden = true
      submit.disabled = false
      registerSubmit.disabled = false
      setStatus(message, error)
      ;(registering ? newUsername : username).focus()
    },
    busy(message) {
      submit.disabled = true
      registerSubmit.disabled = true
      setStatus(message)
    },
    // The host no longer answers ("gone") or no longer takes this invite ("refused"): there is nothing to
    // sign in to, so this stands in place of the sign-in screen. `note` is a line under the button.
    showClosed(answer, note = "") {
      login.hidden = true
      characters.hidden = true
      closed.hidden = false
      closedTitle.textContent = answer === "refused" ? ui.host.refusedTitle : ui.host.goneTitle
      closedText.textContent = answer === "refused" ? ui.host.refused : ui.host.gone
      closedStatus.textContent = note
      retry.disabled = false
    },
    closedBusy(message) {
      retry.disabled = true
      closedStatus.textContent = message
    },
    showCharacters(entries, canCreate, message = "") {
      login.hidden = true
      closed.hidden = true
      characters.hidden = false
      create.hidden = !canCreate
      createDivider.hidden = !canCreate
      // Whoever got this far has an account, so the next visit to this screen is a sign-in.
      if (registering) {
        registering = false
        loginForm.hidden = false
        registerForm.hidden = true
        heading.textContent = ui.login.title
        switchMode.textContent = ui.login.createAccount
      }
      list.replaceChildren(...entries.map(character => {
        const picture = el("canvas", { class: "portrait", width: 128, height: 160, "aria-hidden": "true" })
        portrait(picture, character)
        return el("li", {},
        el("button", {
          class: "character-card", type: "button", onClick: () => {
            for (const button of list.querySelectorAll("button")) button.disabled = true
            setStatus(ui.characters.connecting)
            onSelect(character)
          },
        },
        picture,
        el("span", { class: "who" }, el("strong", { textContent: character.name }),
          el("span", { textContent: `${ui.characters.level(character.level)} ${jobName(character.job)}` }),
          el("span", { class: "where", textContent: mapName(character.map.replace(/[.]gat$/i, "")) })),
        el("span", { class: "go", textContent: ui.characters.play })))
      }))
      setStatus(message)
    },
    hide() {
      login.hidden = true
      characters.hidden = true
      closed.hidden = true
    },
  }
}
