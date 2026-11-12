// Sign-in and character selection.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

export function createScreens(root, { onLogin, onSelect, onCreate, onDisconnect }) {
  const status = el("p", { class: "status-line", role: "status" })
  const username = el("input", { name: "username", required: true, maxLength: 23, autocomplete: "username", spellcheck: false })
  const password = el("input", { name: "password", type: "password", required: true, maxLength: 23, autocomplete: "current-password" })
  const submit = el("button", { class: "primary", type: "submit", textContent: ui.login.submit })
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
  const login = el("section", { class: "screen", id: "screen-login", "aria-labelledby": "login-title" },
    el("div", { class: "card" },
      el("h1", { id: "login-title", textContent: ui.appName }),
      el("p", { class: "tagline", textContent: ui.tagline }),
      el("h2", { textContent: ui.login.title }),
      loginForm,
      status.cloneNode()))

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
  el("button", { class: "secondary", type: "submit", textContent: ui.characters.create }))
  const characterStatus = el("p", { class: "status-line", role: "status" })
  const characters = el("section", { class: "screen", id: "screen-characters", hidden: true, "aria-labelledby": "characters-title" },
    el("div", { class: "card" },
      el("h2", { id: "characters-title", textContent: ui.characters.title }),
      list, create, characterStatus,
      el("p", {}, el("button", { class: "secondary", type: "button", textContent: ui.characters.disconnect, onClick: onDisconnect }))))

  root.append(login, characters)
  const loginStatus = login.querySelector(".status-line")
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
      submit.disabled = false
      setStatus(message, error)
      username.focus()
    },
    busy(message) {
      submit.disabled = true
      setStatus(message)
    },
    showCharacters(entries, canCreate, message = "") {
      login.hidden = true
      characters.hidden = false
      create.hidden = !canCreate
      list.replaceChildren(...entries.map(character => el("li", {},
        el("button", {
          class: "secondary", type: "button", onClick: () => {
            for (const button of list.querySelectorAll("button")) button.disabled = true
            setStatus(ui.characters.connecting)
            onSelect(character)
          },
        }, el("span", { textContent: character.name }), el("span", { textContent: ui.characters.level(character.level) })))))
      setStatus(message)
    },
    hide() {
      login.hidden = true
      characters.hidden = true
    },
  }
}
