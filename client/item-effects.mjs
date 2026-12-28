// The effect and sound the original client plays on a character who uses a potion, herb or fruit. The server sends
// only the item id and who used it (ZC_USE_ITEM_ACK2, "itemUsed" in map-events.mjs), and the client picks the effect.
// Effects are data/texture/effect/<effect>.str and sounds are data/wav/<sound>.wav, both from the player's install.
//
// Some files have Korean names. They are written as code points to keep Korean text out of the source.
const word = (...points) => String.fromCodePoint(...points)
const potion = (...colour) => word(...colour, 0xd3ec, 0xc158) // "<colour> potion"

const heal = "_heal_effect"
const absorb = `effect/${word(0xd761, 0xae30)}`
const looks = {
  red: { effect: potion(0xbe68, 0xac04), sound: heal },
  orange: { effect: potion(0xc8fc, 0xd64d), sound: heal },
  yellow: { effect: potion(0xb178, 0xb780), sound: heal },
  white: { effect: potion(0xd558, 0xc580), sound: heal },
  blue: { effect: potion(0xd30c, 0xb780), sound: absorb },
  green: { effect: potion(0xcd08, 0xb85d), sound: absorb },
  fruit: { effect: "fruit", sound: heal },
  grape: { effect: "fruit_", sound: absorb },
}

/** The item ids that use each effect. */
export const shownBy = {
  red: [
    501, // Red Potion
    507, // Red Herb
    545, // Condensed Red Potion
    569, // Novice Potion
    578, // Strawberry
    598, // Light Red Potion
    14601, // Tyr's Blessing
  ],
  orange: [
    502, // Orange Potion
    579, // Fresh Fish
    599, // Light Orange Potion
    12574, // Mora Berry
  ],
  yellow: [
    503, // Yellow Potion
    508, // Yellow Herb
    546, // Condensed Yellow Potion
    11500, // Light Yellow Potion
  ],
  white: [
    504, // White Potion
    509, // White Herb
    547, // Condensed White Potion
    555, // Traditional Rice Cake
    556, // Rice Cake Stick
    557, // Neatly Sliced Rice Cake
    11501, // Light White Potion
    11503, // WoE White Potion
  ],
  blue: [
    505, // Blue Potion
    510, // Blue Herb
    11502, // Light Blue Potion
    11504, // WoE Blue Potion
  ],
  green: [
    506, // Green Potion
    511, // Green Herb
  ],
  fruit: [
    512, // Apple
    513, // Banana
    515, // Carrot
    516, // Potato
    531, // Apple Juice
    532, // Banana Juice
    534, // Carrot Juice
    535, // Pumpkin
    548, // Cheese
    549, // Yam
    550, // Rice Cake
    574, // Egg
    582, // Orange
    682, // Distilled Fighting Spirit
    12342, // Manuk's Opportunity
    12344, // Pinguicula's Fruit Jam
  ],
  grape: [
    514, // Grape
    533, // Grape Juice
    568, // Lemon
    607, // Yggdrasil Berry
    680, // Magic Carnation
    683, // Herb of Incantation
    12333, // Ancilla
    12343, // Manuk's Courage
    12345, // Luciola's Honey Jam
    12353, // Small Bottle
  ],
}

const itemEffects = Object.fromEntries(Object.entries(shownBy).flatMap(([look, items]) => items.map(id => [id, looks[look]])))

/** The { effect, sound } to play when an item is used, or undefined if it has none here. */
export const itemLook = id => itemEffects[id]
