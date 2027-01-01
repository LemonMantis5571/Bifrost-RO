// Sign-in, account creation and character selection.
//
// In the Original look, when the install has the pictures (ui/skin.mjs sets data-skin-login-screen and its
// kin), these screens take the later client's windows: the login window over the install's title art, the
// select window with three characters to a page and a table of the chosen one, and the make window with
// gender, hair style and hair colour. A click then chooses a character and Start (or a double-click) plays
// it, as in the game. Bifrost's own look shows the same screens as cards, where a click plays, and makes a
// character in the same card, with the same choices.
import { checkRegistration } from "../accounts.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { askText } from "./menu.mjs"

// Where the remembered account name is kept when "Save ID" is ticked.
const savedIdKey = "bifrost.savedId"
// Characters on one page of the select window, as in the game.
const perPage = 3
// The hair styles and colours of the make window (make_character_ver2/img_hairstyleNN and colorNN): the
// style is the hair's number, the colour one more than its palette's number.
const hairStyles = 23
const hairColors = 9

const original = screen => document.documentElement.dataset.skin === "on" && document.documentElement.dataset[`skin${screen}Screen`] === "on"
const readSavedId = () => { try { return localStorage.getItem(savedIdKey) ?? "" } catch { return "" } }
const writeSavedId = value => { try { value ? localStorage.setItem(savedIdKey, value) : localStorage.removeItem(savedIdKey) } catch { /* private mode */ } }
const pad = number => String(number).padStart(2, "0")

// Keep the toggle outside the label so pressing it never also activates the input.
function passwordField(title, input, hint) {
  const toggle = el("button", {
    class: "password-toggle", type: "button", textContent: ui.login.show,
    onClick: () => reveal(input.type === "password"),
  })
  function reveal(visible) {
    input.type = visible ? "text" : "password"
    toggle.textContent = visible ? ui.login.hide : ui.login.show
    const field = title === ui.register.repeat ? ui.register.confirmation : title
    toggle.setAttribute("aria-label", `${toggle.textContent} ${field.toLowerCase()}`)
  }
  reveal(false)
  const root = el("div", { class: "password-field" },
    el("label", { class: "field" }, el("span", { textContent: title }), input, hint && el("small", { textContent: hint })),
    toggle)
  return { root, conceal: () => reveal(false) }
}

const brand = () => el("div", { class: "brand" },
  el("div", { class: "brand-mark", "aria-hidden": "true" }),
  el("div", {},
    el("h1", {}, ui.appName, el("span", { class: "beta-badge", textContent: ui.beta, title: ui.betaHint })),
    el("p", { textContent: ui.tagline })))

// `portrait(canvas, character, direction)` draws the character's sprite into a canvas, facing `direction`.
// `art(file, className)` gives a canvas with one of the interface's pictures (the make window's buttons).
// `onCreate(name, look)` makes a character; `look` is { sex, hair, hairColor }.
// `onRetry()` asks the host again from the screen that says it has closed.
export function createScreens(root, { onLogin, onRegister, onSelect, onCreate, onDeleteReserve = (..._) => {}, onDeleteAccept = (..._) => {}, onDeleteCancel = (..._) => {}, onDisconnect, onRetry = (..._) => {}, jobName = (..._) => "", mapName = map => map, portrait = (..._) => {}, art = (..._) => el("canvas") }) {
  let registering = false

  // ---- sign in ----
  const username = el("input", { name: "username", required: true, maxLength: 23, autocomplete: "username", spellcheck: false, value: readSavedId() })
  const password = el("input", { name: "password", type: "password", required: true, maxLength: 23, autocomplete: "current-password" })
  const loginPassword = passwordField(ui.login.password, password)
  const submit = el("button", { class: "btn primary", type: "submit", textContent: ui.login.submit })
  // The login window's first box, which the game uses to pick a server: here the one host there is.
  const server = el("span", { class: "login-server", textContent: ui.appName, "aria-hidden": "true" })
  const saveId = el("input", { type: "checkbox", name: "save-id", checked: Boolean(readSavedId()) })
  const loginForm = el("form", {
    onSubmit: event => {
      event.preventDefault()
      writeSavedId(saveId.checked ? username.value.trim() : "")
      loginPassword.conceal()
      onLogin(username.value.trim(), password.value)
      password.value = ""
    },
  },
  server,
  el("label", { class: "field" }, el("span", { textContent: ui.login.username }), username),
  loginPassword.root,
  el("label", { class: "login-save" }, saveId, el("span", { class: "save-short", textContent: ui.login.saveId }),
    el("span", { class: "save-long", textContent: ui.login.remember })),
  submit)

  // ---- create an account ----
  const newUsername = el("input", { name: "new-username", required: true, maxLength: 21, autocomplete: "username", spellcheck: false })
  const newPassword = el("input", { name: "new-password", type: "password", required: true, maxLength: 23, autocomplete: "new-password" })
  const repeatPassword = el("input", { name: "repeat-password", type: "password", required: true, maxLength: 23, autocomplete: "new-password" })
  const registrationPassword = passwordField(ui.register.password, newPassword, ui.register.passwordHint)
  const confirmation = passwordField(ui.register.repeat, repeatPassword)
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
      registrationPassword.conceal()
      confirmation.conceal()
      onRegister(details.name, details.password, sex.value)
      newPassword.value = ""
      repeatPassword.value = ""
    },
  },
  el("label", { class: "field" }, el("span", { textContent: ui.register.username }), newUsername, el("small", { textContent: ui.register.usernameHint })),
  registrationPassword.root, confirmation.root,
  el("label", { class: "field" }, el("span", { textContent: ui.register.sex }), sex),
  registerSubmit)

  const heading = el("h2", { textContent: ui.login.title })
  // The login window's Sign up button is short; the long words stay for Bifrost's own look.
  const switchMode = el("button", {
    class: "link-button", type: "button", textContent: ui.login.createAccount, dataset: { short: ui.login.signUp }, onClick: () => setMode(!registering),
  })
  const loginStatus = el("p", { class: "status-line", role: "status" })
  const loginCard = el("div", { class: "card panel" }, brand(), heading, loginForm, registerForm, loginStatus,
    el("p", { class: "switch" }, switchMode))
  const login = el("section", { class: "screen", id: "screen-login", "aria-label": ui.appName }, loginCard)

  function setMode(value) {
    for (const field of [loginPassword, registrationPassword, confirmation]) field.conceal()
    registering = value
    loginForm.hidden = value
    registerForm.hidden = !value
    loginCard.classList.toggle("registering", value)
    heading.textContent = value ? ui.register.title : ui.login.title
    switchMode.textContent = value ? ui.register.back : ui.login.createAccount
    setStatus("")
    ;(value ? newUsername : username).focus()
  }

  // ---- characters ----
  const list = el("ul", { class: "character-list" })
  // The look of the next character, which the form here and the Original look's make window share. Undefined until
  // the characters are shown: it starts with the account's own gender.
  let makeLook = /** @type {{ sex: string, hair: number, hairColor: number } | undefined} */ (undefined)
  let makeDirection = 0
  // Whether the server was asked for a character and has not answered yet.
  let making = false
  const restyle = change => () => { makeLook = { ...makeLook, ...change }; drawMake() }
  const turn = step => () => { makeDirection = (makeDirection + step + 8) % 8; drawMake() }
  const hairColorButtons = () => Array.from({ length: hairColors }, (_, color) => el("button", {
    class: "make-color", type: "button", role: "radio", "aria-label": ui.characters.color(color + 1), dataset: { color },
    onClick: restyle({ hairColor: color }),
  }, art(`make_character_ver2/color${pad(color + 1)}_off.bmp`, "off"), art(`make_character_ver2/color${pad(color + 1)}_on.bmp`, "on")))
  const makeWith = name => event => {
    event.preventDefault()
    making = true
    setStatus(ui.characters.creating)
    onCreate(name.value.trim(), { ...makeLook })
  }

  // Bifrost's own form. The hair style is stepped through with arrows beside the model, as in the Pre-Renewal make
  // window; the colours are the later window's, so that one can be picked at once.
  const newName = el("input", { name: "name", required: true, minLength: 4, maxLength: 23, autocomplete: "off", spellcheck: false })
  const newModel = el("canvas", { class: "portrait", width: 128, height: 160, "aria-hidden": "true" })
  const newGenders = ["Male", "Female"].map(sex => el("button", {
    class: "btn create-gender", type: "button", dataset: { sex }, textContent: sex === "Male" ? ui.characters.male : ui.characters.female,
    onClick: restyle({ sex }),
  }))
  const newStyle = el("output", { class: "create-style" })
  // After the last style comes the first one.
  const stepStyle = step => () => restyle({ hair: (makeLook.hair - 1 + step + hairStyles) % hairStyles + 1 })()
  const newColors = el("div", { class: "create-colors", role: "radiogroup", "aria-label": ui.characters.hairColor }, ...hairColorButtons())
  const create = el("form", {
    class: "character-create",
    onKeydown: event => { if (event.key === "Escape" && shown.some(entry => entry !== "new")) closeMake() },
    onSubmit: makeWith(newName),
  },
  el("div", { class: "create-look" },
    el("div", { class: "create-model" }, newModel,
      el("button", { class: "create-turn", type: "button", textContent: "↺", "aria-label": ui.characters.turnLeft, title: ui.characters.turnLeft, onClick: turn(1) }),
      el("button", { class: "create-turn", type: "button", textContent: "↻", "aria-label": ui.characters.turnRight, title: ui.characters.turnRight, onClick: turn(-1) })),
    el("div", { class: "create-choices" },
      el("div", { class: "create-genders", role: "group", "aria-label": ui.characters.gender }, ...newGenders),
      el("span", { class: "create-label", textContent: ui.characters.hairStyle }),
      el("div", { class: "create-styles", role: "group", "aria-label": ui.characters.hairStyle },
        el("button", { class: "btn", type: "button", textContent: "‹", "aria-label": ui.characters.previousStyle, onClick: stepStyle(-1) }),
        newStyle,
        el("button", { class: "btn", type: "button", textContent: "›", "aria-label": ui.characters.nextStyle, onClick: stepStyle(1) })),
      el("span", { class: "create-label", textContent: ui.characters.hairColor }), newColors)),
  el("label", { class: "field" }, el("span", { textContent: ui.characters.newName }), newName),
  el("button", { class: "btn primary wide", type: "submit", textContent: ui.characters.create }))
  const another = el("button", { class: "btn wide character-another", type: "button", textContent: ui.characters.another, onClick: () => openMake() })
  const backToList = el("button", { class: "link-button", type: "button", textContent: ui.characters.back, onClick: () => closeMake() })
  const characterStatus = el("p", { class: "status-line", role: "status" })
  const manage = el("button", {
    class: "link-button", type: "button", "aria-expanded": "false", textContent: ui.characters.manage,
    onClick: () => setManaging(!list.classList.contains("managing")),
  })
  function setManaging(active) {
    list.classList.toggle("managing", active)
    manage.setAttribute("aria-expanded", String(active))
    manage.textContent = active ? ui.characters.done : ui.characters.manage
  }

  // The select window's own parts, which Bifrost's look leaves out: the table of the chosen character, the
  // count of characters, the page arrows and dots, and the buttons along its foot.
  let shown = []
  let chosen
  let page = 0
  let canMake = false
  const cell = name => el("span", { class: `info-${name}` })
  const info = {
    name: cell("name"), job: cell("job"), level: cell("level"), exp: cell("exp"), hp: cell("hp"), sp: cell("sp"),
    str: cell("str"), agi: cell("agi"), vit: cell("vit"), int: cell("int"), dex: cell("dex"), luk: cell("luk"), map: cell("map"),
  }
  const infoTable = el("div", { class: "character-info", "aria-live": "polite" }, ...Object.values(info))
  const count = el("span", { class: "character-count" })
  const balls = el("span", { class: "character-pages", "aria-hidden": "true" })
  const turnPage = step => {
    const pages = Math.max(1, Math.ceil(shown.length / perPage))
    page = (page + step + pages) % pages
    choose(shown[page * perPage])
  }
  const previous = el("button", { class: "character-page previous", type: "button", "aria-label": ui.characters.previousPage, onClick: () => turnPage(-1) })
  const next = el("button", { class: "character-page next", type: "button", "aria-label": ui.characters.nextPage, onClick: () => turnPage(1) })
  const startButton = el("button", { class: "btn character-start", type: "button", textContent: ui.characters.start, onClick: () => chosen && chosen !== "new" && play(chosen) })
  const makeButton = el("button", { class: "btn character-make", type: "button", textContent: ui.characters.make, onClick: () => openMake() })
  const deleteButton = el("button", {
    class: "btn danger character-delete", type: "button", textContent: ui.characters.delete,
    onClick: async () => {
      if (!chosen || chosen === "new") return
      if (chosen.deleteDate) {
        // Not window.prompt(): Electron has none, so in the desktop app nobody could delete a character.
        const doomed = chosen
        const dob = await askText(ui.characters.deletePrompt(doomed.name), { placeholder: "000000", maxLength: 6, confirm: ui.characters.confirmDelete })
        if (dob === undefined) return
        setStatus(ui.characters.deleting)
        onDeleteAccept(doomed, dob || "000000")
      } else {
        if (!window.confirm(ui.characters.deleteConfirm(chosen.name))) return
        setStatus(ui.characters.deleting)
        onDeleteReserve(chosen)
      }
    },
  })
  const cancelDeleteButton = el("button", {
    class: "btn character-cancel-delete", type: "button", hidden: true, textContent: ui.characters.cancelDelete,
    onClick: () => {
      if (!chosen || chosen === "new") return
      setStatus(ui.characters.deleting)
      onDeleteCancel(chosen)
    },
  })
  const leaveButton = el("button", { class: "btn character-leave", type: "button", textContent: ui.characters.disconnect, onClick: onDisconnect })
  const foot = el("div", { class: "character-foot" }, leaveButton, cancelDeleteButton, deleteButton, makeButton, startButton)

  function play(character) {
    for (const button of [...list.querySelectorAll("button"), manage, another, startButton, makeButton, deleteButton, cancelDeleteButton]) button.disabled = true
    setStatus(ui.characters.connecting)
    onSelect(character)
  }

  // Marks a character (or the empty slot, "new") as chosen and fills the table with it.
  function choose(entry) {
    chosen = entry
    for (const item of list.children) item.classList.toggle("chosen", item.entry === entry)
    const character = entry && entry !== "new" ? entry : undefined
    const [str, agi, vit, int, dex, luk] = character?.stats ?? []
    const values = character ? {
      name: character.name, job: jobName(character.job), level: `${character.level} / ${character.jobLevel}`, exp: character.exp?.toLocaleString("en-US") ?? "",
      hp: `${character.hp} / ${character.maxHp}`, sp: `${character.sp} / ${character.maxSp}`,
      str, agi, vit, int, dex, luk, map: mapName(character.map.replace(/[.]gat$/i, "")),
    } : {}
    for (const [key, node] of Object.entries(info)) node.textContent = values[key] ?? ""
    startButton.disabled = !character
    deleteButton.disabled = !character
    deleteButton.textContent = character?.deleteDate ? ui.characters.confirmDelete : ui.characters.delete
    cancelDeleteButton.hidden = !character?.deleteDate
    cancelDeleteButton.disabled = !character?.deleteDate
    for (const item of list.children) item.classList.toggle("off-page", Math.floor(item.index / perPage) !== page)
    balls.replaceChildren(...Array.from({ length: Math.max(1, Math.ceil(shown.length / perPage)) }, (_, index) =>
      el("span", { class: index === page ? "ball on" : "ball" })))
    previous.hidden = next.hidden = shown.length <= perPage
  }

  // ---- the make window (the Original look's) ----
  const makeName = el("input", { class: "make-name", name: "make-name", required: true, minLength: 4, maxLength: 23, autocomplete: "off", spellcheck: false, placeholder: ui.characters.nameHere })
  const makeModel = el("canvas", { class: "make-model", width: 92, height: 124, "aria-hidden": "true" })
  const makeNovice = el("canvas", { class: "make-novice", width: 65, height: 110, "aria-hidden": "true" })
  const makeStatus = el("p", { class: "status-line make-status", role: "status" })
  const genderButton = sex => el("button", {
    class: `make-gender ${sex.toLowerCase()}`, type: "button", "aria-label": sex === "Male" ? ui.characters.male : ui.characters.female,
    onClick: restyle({ sex }),
  })
  const male = genderButton("Male")
  const female = genderButton("Female")
  const styles = el("div", { class: "make-styles scroll", role: "radiogroup", "aria-label": ui.characters.hairStyle })
  const colors = el("div", { class: "make-colors", role: "radiogroup", "aria-label": ui.characters.hairColor }, ...hairColorButtons())
  const makeWindow = el("form", {
    class: "make-window", hidden: true, "aria-labelledby": "make-title",
    onKeydown: event => { if (event.key === "Escape") closeMake() },
    onSubmit: makeWith(makeName),
  },
  el("span", { class: "make-title", id: "make-title", textContent: ui.characters.makeTitle }),
  el("button", { class: "make-close", type: "button", "aria-label": ui.characters.close, onClick: () => closeMake() }),
  el("div", { class: "make-human" }, el("span", { class: "make-race", textContent: ui.characters.human }),
    el("p", { class: "make-about", textContent: ui.characters.humanAbout }), makeNovice),
  el("div", { class: "make-doram", "aria-disabled": "true", "aria-label": ui.characters.doram }),
  male, female,
  el("button", { class: "make-turn left", type: "button", "aria-label": ui.characters.turnLeft, onClick: turn(1) }),
  makeModel,
  el("button", { class: "make-turn right", type: "button", "aria-label": ui.characters.turnRight, onClick: turn(-1) }),
  makeName,
  el("span", { class: "make-label styles-label", textContent: ui.characters.hairStyle }), styles,
  el("span", { class: "make-label colors-label", textContent: ui.characters.hairColor }), colors,
  el("button", { class: "make-go", type: "submit", textContent: ui.characters.make }),
  makeStatus)

  // Draws the form and the make window for the look chosen so far: the gender buttons, the styles of that gender,
  // the colour, and the model (turned), which the window also has on its human card.
  function drawMake() {
    for (const button of newGenders) button.setAttribute("aria-pressed", String(button.dataset.sex === makeLook.sex))
    newStyle.textContent = ui.characters.styleOf(makeLook.hair, hairStyles)
    male.setAttribute("aria-pressed", String(makeLook.sex === "Male"))
    female.setAttribute("aria-pressed", String(makeLook.sex === "Female"))
    const prefix = makeLook.sex === "Female" ? "img_hairstyle_girl" : "img_hairstyle"
    if (styles.dataset.sex !== makeLook.sex) {
      styles.dataset.sex = makeLook.sex
      styles.replaceChildren(...Array.from({ length: hairStyles }, (_, index) => el("button", {
        class: "make-style", type: "button", role: "radio", "aria-label": ui.characters.style(index + 1), dataset: { hair: index + 1 },
        onClick: restyle({ hair: index + 1 }),
      }, art(`make_character_ver2/${prefix}${pad(index + 1)}.bmp`))))
    }
    for (const button of styles.children) button.setAttribute("aria-checked", String(Number(button.dataset.hair) === makeLook.hair))
    for (const button of [...newColors.children, ...colors.children]) button.setAttribute("aria-checked", String(Number(button.dataset.color) === makeLook.hairColor))
    drawModels()
  }

  // Draws the models one look at a time. A hair style whose sprite takes long to arrive would otherwise be painted
  // over the one chosen after it; the looks passed by meanwhile are left out.
  let drawn = Promise.resolve()
  let wanted
  function drawModels() {
    const novice = { job: 0, ...makeLook }
    const direction = makeDirection
    wanted = novice
    drawn = drawn.then(async () => {
      if (wanted !== novice) return
      await Promise.all([portrait(newModel, novice, direction), portrait(makeModel, novice, direction), portrait(makeNovice, novice, 0)])
    })
  }

  // Opens the place to make a character: the Original look's window, or the form in the card in place of the list.
  function openMake() {
    if (!canMake) return
    const windowed = original("Make")
    makeWindow.hidden = !windowed
    setCreating(!windowed)
    setStatus("")
    // Each character starts with an empty name; the look chosen last stays, to make one like it.
    newName.value = makeName.value = ""
    drawMake()
    // On a phone the focus would bring up the keyboard, over the look that is to be chosen first.
    if (!globalThis.matchMedia?.("(pointer: coarse)").matches) (windowed ? makeName : newName).focus()
  }

  function closeMake() {
    making = false
    makeWindow.hidden = true
    setCreating(false)
    setStatus("")
  }

  // Shows the form in the card, or the characters. An account without characters has nothing to go back to.
  function setCreating(active) {
    const some = shown.some(entry => entry !== "new")
    characterCard.classList.toggle("creating", active)
    characterHeading.textContent = active ? ui.characters.another : ui.characters.title
    create.hidden = !active
    another.hidden = active || !canMake
    manage.hidden = active || !some
    backToList.hidden = !active || !some
  }

  const characterHeading = el("h2", { id: "characters-title", textContent: ui.characters.title })
  const characterCard = el("div", { class: "card panel" }, brand(), characterHeading,
    list, previous, next, balls, infoTable, count, another, create, characterStatus, foot,
    el("p", { class: "switch character-links" }, manage, backToList, el("button", { class: "link-button", type: "button", textContent: ui.characters.disconnect, onClick: onDisconnect })))
  const characters = el("section", { class: "screen", id: "screen-characters", hidden: true, "aria-labelledby": "characters-title" }, characterCard, makeWindow)

  // ---- the host has closed ----
  const closedTitle = el("h2", { id: "closed-title" })
  const closedText = el("p", { class: "closed-text" })
  const closedStatus = el("p", { class: "status-line", role: "status" })
  const retry = el("button", { class: "btn wide", type: "button", textContent: ui.host.retry, onClick: () => onRetry() })
  const closed = el("section", { class: "screen", id: "screen-closed", hidden: true, "aria-labelledby": "closed-title" },
    el("div", { class: "card panel" }, brand(), closedTitle, closedText, retry, closedStatus))

  root.append(login, characters, closed)
  const setStatus = (message = "", error = false) => {
    for (const line of [loginStatus, characterStatus, makeStatus]) {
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
      // The next to sign in may have another account, and starts a look of their own.
      makeLook = undefined
      making = false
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
    // `slots` is how many characters the account may have, which the select window counts against; `sex` is the
    // account's own gender, which a new character has until another is chosen.
    showCharacters(entries, canCreate, message = "", slots = 0, sex = "Male") {
      // A message in answer to a new character says why there is none: the name and the look stay, to change them.
      const refused = making && Boolean(message)
      making = false
      makeLook ??= { sex: sex === "Female" ? "Female" : "Male", hair: 1, hairColor: 0 }
      login.hidden = true
      closed.hidden = true
      characters.hidden = false
      manage.disabled = another.disabled = false
      setManaging(false)
      canMake = canCreate
      makeButton.hidden = !canCreate
      makeButton.disabled = false
      // Whoever got this far has an account, so the next visit to this screen is a sign-in.
      if (registering) {
        registering = false
        loginForm.hidden = false
        registerForm.hidden = true
        loginCard.classList.remove("registering")
        heading.textContent = ui.login.title
        switchMode.textContent = ui.login.createAccount
      }
      // In slot order, with the empty slot last, where the select window shows its "+".
      shown = [...entries].sort((a, b) => a.slot - b.slot)
      if (canCreate) shown.push("new")
      list.replaceChildren(...shown.map((entry, index) => {
        if (entry === "new") {
          const item = el("li", { class: "character-new" },
            el("button", { class: "character-add", type: "button", "aria-label": ui.characters.emptySlot, onClick: () => { choose("new"); openMake() } }))
          return Object.assign(item, { entry, index })
        }
        const character = entry
        const picture = el("canvas", { class: "portrait", width: 128, height: 160, "aria-hidden": "true" })
        portrait(picture, character)
        const item = el("li", {},
        el("button", {
          class: "character-card", type: "button",
          // In the game a click chooses and Start (or a second click) plays; Bifrost's own cards play at once.
          onClick: () => (original("Select") && chosen !== character ? choose(character) : play(character)),
        },
        picture,
        el("span", { class: "who" }, el("strong", { textContent: character.name }),
          el("span", { textContent: `${ui.characters.level(character.level)} ${jobName(character.job)}` }),
          el("span", { class: "where", textContent: mapName(character.map.replace(/[.]gat$/i, "")) }),
          character.deleteDate ? el("span", { class: "delete-tag", textContent: character.deleteDate > 1 ? ui.characters.deleteWait(`${Math.ceil(character.deleteDate / 60)}m`) : ui.characters.deleteReady }) : null),
        el("span", { class: "go", textContent: ui.characters.play })),
        el("div", { class: "character-actions" },
          character.deleteDate ? el("button", {
            class: "btn", type: "button", textContent: ui.characters.cancelDelete,
            onClick: () => { choose(character); cancelDeleteButton.click() },
          }) : null,
          el("button", {
            class: "btn danger", type: "button", textContent: character.deleteDate ? ui.characters.confirmDelete : ui.characters.delete,
            onClick: () => { choose(character); deleteButton.click() },
          })))
        return Object.assign(item, { entry, index })
      }))
      count.textContent = slots ? ui.characters.slotsUsed(entries.length, slots) : ""
      page = 0
      choose(shown[0])
      if (!refused) closeMake()
      // With nobody to choose, Bifrost's own look goes straight to making the first one.
      if (!refused && canCreate && !entries.length && !original("Select")) openMake()
      setStatus(message, refused)
    },
    hide() {
      login.hidden = true
      characters.hidden = true
      closed.hidden = true
    },
  }
}
