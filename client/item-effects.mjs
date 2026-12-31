// The effect and sound the original client plays on a character who uses an item. The server sends
// only the item id and who used it (ZC_USE_ITEM_ACK2, "itemUsed" in map-events.mjs), and the client picks the effect.
// Effects are data/texture/effect/<effect>.str and sounds are data/wav/<sound>.wav, both from the player's install.
// A list of effects means that one is picked at random. `builtin` names an effect that the client draws itself, or a list
// of them that play together (render/effects.mjs). `frameMs` is how long it shows each picture of a sprite, and `lasts`
// ends the sprite after that many milliseconds. An item can have both. `redFor` turns the character red for that many
// milliseconds. `soundAt` is when its sound plays, if not at once, and `shakes` shakes the screen at that moment.
//
// Some files have Korean names. They are written as code points to keep Korean text out of the source.
const word = (...points) => String.fromCodePoint(...points)
const potion = (...colour) => word(...colour, 0xd3ec, 0xc158) // "<colour> potion"

const heal = "_heal_effect"
const fx = "effect/"
const absorb = `${fx}${word(0xd761, 0xae30)}`
const focus = `${fx}ac_concentration`
const valentine = `${fx}vallentine`
const resist = "evil_cloud_hermit_attack"
const firecracker = `${fx}itempokjuk`
const fireworks = (...occasion) => ({ builtin: `sprite:${word(0xd3ed, 0xc8fd)}_${word(...occasion)}`, frameMs: 67, sound: firecracker })
const mood = name => ({ builtin: `sprite:item_${name}`, frameMs: 33, lasts: 1650 })
const looks = {
  red: { effect: potion(0xbe68, 0xac04), sound: heal },
  orange: { effect: potion(0xc8fc, 0xd64d), sound: heal },
  yellow: { effect: potion(0xb178, 0xb780), sound: heal },
  white: { effect: potion(0xd558, 0xc580), sound: heal },
  blue: { effect: potion(0xd30c, 0xb780), sound: absorb },
  green: { effect: potion(0xcd08, 0xb85d), sound: absorb },
  fruit: { effect: "fruit", sound: heal },
  grape: { effect: "fruit_", sound: absorb },
  riceCake: { effect: word(0xcc39, 0xc300, 0xb5a1), sound: heal }, // "glutinous rice cake"
  strDish: { effect: "food_str", sound: heal },
  intDish: { effect: "food_int", sound: heal },
  vitDish: { effect: "food_vit", sound: heal },
  agiDish: { effect: "food_agi", sound: heal },
  dexDish: { effect: "food_dex", sound: heal },
  lukDish: { effect: "food_luk", sound: heal },
  food: { builtin: "food", sound: heal },
  concentration: { effect: word(0xc9d1, 0xc911), builtin: "concentration_pillar", sound: focus },
  awakening: { effect: word(0xac01, 0xc131), builtin: "awakening_pillar", sound: focus, soundAt: 500 },
  speed: { builtin: "sprite:fast", frameMs: 67, sound: `${fx}fast` },
  fireproof: { effect: ["firehit1", "firehit2", "firehit3"], sound: resist },
  earthproof: { effect: "earthhit", sound: resist },
  thunderproof: { effect: ["windhit1", "windhit2", "windhit3"], sound: resist },
  chocolate: { builtin: "sprite:vallentine:1", frameMs: 33, sound: valentine },
  handmadeChocolate: { builtin: "sprite:vallentine", frameMs: 33, sound: valentine },
  chocolateDrink: { builtin: "sprite:05vallentine", frameMs: 33, sound: valentine },
  berserk: { effect: word(0xbc84, 0xc11c, 0xd06c), builtin: "berserk_streaks", redFor: 2450, sound: focus, soundAt: 300, shakes: true },
  durian: { effect: word(0xbc84, 0xc11c, 0xd06c), builtin: ["berserk_streaks", "golden_burst"], redFor: 2450, sound: focus, soundAt: 300, shakes: true },
  slow: { builtin: "slow", sound: `${fx}ef_decagility` },
  coldproof: { builtin: "cold_burst", sound: resist },
  lucky: { effect: "itempokjuk", builtin: `sprite:${word(0xd569, 0xaca9)}_`, frameMs: 33 },
  holyWater: { sound: `${fx}ef_blessing` },
  mastela: { sound: heal },
  badge: { effect: "mapae", sound: `${fx}mapae` },
  ramadan: { effect: "ramadan" },
  firecracker: { effect: "itempokjuk", sound: firecracker },
  largeFirecracker: { effect: "pokjuk_jap", sound: `${fx}pokjuk_jap` },
  loveFirecracker: fireworks(0xb7ec, 0xbe0c),
  whiteDayFirecracker: fireworks(0xd654, 0xc774, 0xd2b8, 0xb370, 0xc774),
  valentineFirecracker: fireworks(0xbc1c, 0xb80c, 0xd0c0, 0xc778),
  birthdayFirecracker: fireworks(0xc0dd, 0xc77c),
  christmasFirecracker: fireworks(0xd06c, 0xb9ac, 0xc2a4, 0xb9c8, 0xc2a4),
  flowers: { effect: "flower_leaf" },
  angel: { effect: "mobile_ef01" },
  goddess: { builtin: "goddess" },
  snow: { effect: "mobile_ef03", sound: `${fx}storm` },
  hearts: { builtin: "sprite:mobile_ef04", frameMs: 67, lasts: 1650 },
  wrappedBox: { builtin: "sprite:ro2effect", frameMs: 67 },
  giggling: { sound: "wraith_die" },
  thunder: mood("thunder"),
  gloom: mood("cloud"),
  resentment: mood("curse"),
  drowsiness: mood("zzz"),
  storms: mood("rain"),
  sunlight: { builtin: "sunlight" },
  panting: { sound: "ork_warrior_breath" },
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
  riceCake: [
    554, // Mochi
    12122, // Sesame Pastry
    12123, // Honey Pastry
    12124, // Rainbow Cake
    12195, // Plain Rice Cake
    12196, // Hearty Rice Cake
    12197, // Salty Rice Cake
    12198, // Lucky Rice Cake
    12238, // New Year Rice Cake
    12239, // New Year Rice Cake
  ],
  strDish: [
    12041, // Fried Grasshopper Legs
    12042, // Seasoned Sticky Webfoot
    12043, // Bomber Steak
    12044, // Herb Marinade Beef
    12045, // Lutie Lady's Pancake
    12071, // Shiny Marinade Beef
    12072, // Whole Roast
    12073, // Bearfoot Special
    12074, // Tendon Satay
    12075, // Steamed Tongue
    12202, // Steamed Tongue
    12250, // Steamed Tongue
  ],
  intDish: [
    12046, // Grape Juice Herbal Tea
    12047, // Autumn Red Tea
    12048, // Honey Herbal Tea
    12049, // Morocc Fruit Wine
    12050, // Mastela Fruit Wine
    12076, // Red Mushroom Wine
    12077, // Special Royal Jelly Herbal Tea
    12078, // Royal Family Tea
    12079, // Tristan XII
    12080, // Dragon Breath Cocktail
    12204, // Dragon Breath Cocktail
    12252, // Dragon Breath Cocktail
  ],
  vitDish: [
    12051, // Steamed Crab Nippers
    12052, // Assorted Seafood
    12053, // Clam Soup
    12054, // Seasoned Jellyfish
    12055, // Spicy Fried Bao
    12081, // Awfully Bitter Bracer
    12082, // Sumptuous Feast
    12083, // Giant Burito
    12084, // Ascending Dragon Soup
    12085, // Immortal Stew
    12207, // Stew Of Immortality
    12255, // Immortal Stew
  ],
  agiDish: [
    12056, // Frog Egg Squid Ink Soup
    12057, // Smooth Noodle
    12058, // Tentacle Cheese Gratin
    12059, // Lutie Cold Noodle
    12060, // Steamed Bat Wing in Pumpkin
    12086, // Chile Shrimp Gratin
    12087, // Steamed Alligator with Vegetable
    12088, // Incredibly Spicy Curry
    12089, // Special Meat Stew
    12090, // Steamed Desert Scorpions
    12203, // Steamed Scorpion
    12251, // Steamed Desert Scorpions
  ],
  dexDish: [
    12061, // Honey Grape Juice
    12062, // Chocolate Mousse Cake
    12063, // Fruit Mix
    12064, // Cream Sandwich
    12065, // Green Salad
    12091, // Peach Cake
    12092, // Soul Haunted Bread
    12093, // Special Toast
    12094, // Heavenly Fruit Juice
    12095, // Hwergelmir's Tonic
    12205, // Hwergelmir's Tonic
    12253, // Hwergelmir's Tonic
  ],
  lukDish: [
    12066, // Fried Monkey Tails
    12067, // Mixed Juice
    12068, // Fried Sweet Potato
    12069, // Steamed Ancient Lips
    12070, // Fried Scorpion Tails
    12096, // Lucky Soup
    12097, // Assorted Shish Kebob
    12098, // Strawberry Flavored Rice Ball
    12099, // Blood Flavored Soda
    12100, // Cooked Nine Tail's Tails
    12206, // Cooked Nine Tail's Tails
    12254, // Cooked Nine Tail
  ],
  food: [
    517, // Meat
    518, // Honey
    519, // Milk
    520, // Hinalle Leaflet
    521, // Aloe Leaflet
    526, // Royal Jelly
    528, // Monster's Feed
    529, // Candy
    530, // Candy Cane
    536, // Ice Cream
    537, // Pet Food
    538, // Well-baked Cookie
    539, // Piece of Cake
    540, // Falcon Food
    541, // PecoPeco Food
    544, // Raw Fish
    551, // Sushi
    552, // Ketupat
    553, // Bao
    562, // Doublecrust Swiss Fondue
    563, // Doublecrust Swiss Fondue
    564, // Rice Ball
    565, // Vita500
    566, // Tom Yum Goong
    567, // Shrimp
    570, // Lucky Candy
    571, // Lucky Candy Cane
    572, // Lucky Cookie
    575, // 2nd Anniversary Cake
    576, // Prickly Fruit
    577, // Bag of Grain
    580, // Bread
    581, // Edible Mushroom
    583, // Ketupat Sayur
    584, // Fish Cake Soup
    585, // Brusti
    586, // Mother's Cake
    663, // Korean Rice Cake
  ],
  concentration: [
    645, // Concentration Potion
    14509, // Light Concentration Potion
  ],
  awakening: [
    656, // Awakening Potion
    14510, // Light Awakening Potion
  ],
  speed: [
    12016, // Speed Potion
  ],
  fireproof: [
    12118, // Fireproof Potion
  ],
  earthproof: [
    12120, // Earthproof Potion
  ],
  thunderproof: [
    12121, // Thunderproof Potion
  ],
  chocolate: [
    558, // Chocolate
    561, // White Chocolate
    12237, // Junky Chocolate
  ],
  handmadeChocolate: [
    559, // Hand-made Chocolate
    560, // Handmade White Chocolate
    11701, // Girl's Bouquet
  ],
  chocolateDrink: [
    573, // Chocolate Drink
    596, // Cute Strawberry-Choco
    597, // Lovely Choco-Tart
    12234, // Fierce Cacao 99%
  ],
  berserk: [
    657, // Berserk Potion
    14511, // Light Berserk Potion
  ],
  durian: [
    684, // Durian
  ],
  slow: [
    12017, // Slow Potion
  ],
  coldproof: [
    12119, // Coldproof Potion
  ],
  lucky: [
    12131, // Lucky Potion
  ],
  holyWater: [
    523, // Holy Water
  ],
  mastela: [
    522, // Mastela Fruit
  ],
  badge: [
    662, // Authoritative Badge
    12262, // Authoritative Badge
  ],
  ramadan: [
    685, // Ramadan
  ],
  firecracker: [
    12018, // Firecracker
  ],
  largeFirecracker: [
    12326, // Large Firecracker
  ],
  loveFirecracker: [
    14546, // I Love You Firecracker
  ],
  whiteDayFirecracker: [
    14547, // Whiteday Firecracker
  ],
  valentineFirecracker: [
    14548, // Valentine's Day Firecracker
  ],
  birthdayFirecracker: [
    14549, // Birthday Firecracker
  ],
  christmasFirecracker: [
    14550, // Xmas Firecracker
  ],
  flowers: [
    12310, // Spray Of Flowers
    12311, // Huge Spray Of Flowers
  ],
  angel: [
    12316, // Angel Of Blessing
  ],
  goddess: [
    12315, // Goddess Of Blessing
  ],
  snow: [
    12317, // Snow Powder
  ],
  hearts: [
    12318, // Small Hearts
  ],
  wrappedBox: [
    12023, // Wrapped Box
  ],
  giggling: [
    12027, // Giggling Box
  ],
  thunder: [
    12028, // Box of Thunder
  ],
  gloom: [
    12029, // Box of Gloom
  ],
  resentment: [
    12030, // Box of Resentment
  ],
  drowsiness: [
    12031, // Box of Drowsiness
  ],
  storms: [
    12032, // Box of Storms
  ],
  sunlight: [
    12033, // Box of Sunlight
  ],
  panting: [
    12034, // Box of Panting
  ],
}

const itemEffects = Object.fromEntries(Object.entries(shownBy).flatMap(([look, items]) => items.map(id => [id, looks[look]])))

/** The { effect, builtin, sound } to play when an item is used, or undefined if it has none here. */
export const itemLook = id => itemEffects[id]
