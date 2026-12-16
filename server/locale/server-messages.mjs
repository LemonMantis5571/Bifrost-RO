// English for the messages that rAthena's map server sends by number (clif_msg, clif_msg_value, clif_msg_color
// and clif_msg_skill). The numbers are the MSI_* ids of src/map/clif.hpp at the commit the game server is built
// from (rathena/Dockerfile), in the numbering used by PACKETVER 20220406.
//
// Every id the server can send has text here, which takes priority over the installed client's message table:
// that table stops at id 1825, a few of its lines read badly, and some installs lack even everyday ones. The wording follows rAthena's own comments and the installed Japanese client table,
// cleaned up; a few of rAthena's comments are machine translations of the Korean. Item and weapon names are
// the ones Bifrost's own tables use.

/** Every message id that rAthena can send, found by reading every clif_msg* call in its map server. */
export const sentMessageIds = [
  52, 220, 372, 663, 1221, 1222, 1266, 1267, 1334, 1335, 1357, 1435, 1519, 1563, 1570, 1572, 1574, 1575, 1581, 1691,
  1862, 1923, 1931, 2094, 2183, 2493, 2554, 2555, 2556, 2557, 2558, 2561, 2963, 2964, 3015, 3022, 3474, 3826, 3837, 3857, 3858,
]

export const serverMessages = new Map([
  // Everyday ones, in most installs' tables but not in every one: with a Renewal client's data (a player's report,
  // v0.11.0), the English table had no text for any of them, and Bifrost warned at step 4.
  [52, "You cannot carry any more items because you are overweight."],
  // Sent when a pet is caught with no free inventory slot (pet.cpp, pc_inventoryblank).
  [220, "You cannot carry any more kinds of items. Please make some free space in your inventory."],
  [372, "You cannot put this item on."],
  [663, "You cannot use this item while sitting."],
  [1221, "Only the party leader can summon party members."],
  [1222, "There is no party member on this map to summon."],
  [1266, "The mercenary's contract has expired."],
  [1267, "The mercenary has died."],
  [1334, "This skill cannot be used in this area."],
  [1335, "This item cannot be used in this area."],
  [1357, "This character's equipment is not open to the public."],

  // In the client table, but unclear, ungrammatical or wrong there.
  [1435, "This can only be used while a Mado Gear is mounted."],
  [1519, "This is only available while a cart is mounted."],
  [1563, "You cannot create more Runestones than the maximum amount."],
  [1570, "These items cannot be combined for this conversion."],
  [1572, "You are carrying too many kinds of items. Please make some free space in your inventory."],
  [1574, "Successful."],
  [1575, "Failed."],
  [1581, "Items that have not been identified cannot be used as materials."],
  [1691, "A Bow must be equipped."],

  // Not in the client table at all.
  [1862, "You must wait %d more seconds before you can use this."],
  [1923, "Finish what you are doing (an NPC conversation, crafting and so on) and try again."],
  [1931, "This item cannot be used while riding."],
  [2094, "You can only change the party leader while you are on the same map."],
  [2183, "There are no items that can be merged."],
  [2493, "This ammunition does not suit the weapon you have equipped."],
  [2554, "A Gatling Gun must be equipped."],
  [2555, "A Shotgun must be equipped."],
  [2556, "A Rifle must be equipped."],
  [2557, "A Revolver must be equipped."],
  [2558, "A Silver Bullet or a Purifying Bullet must be equipped."],
  [2561, "A Grenade Launcher must be equipped."],
  [2963, "The guild leader cannot be changed during War of Emperium."],
  [2964, "You must wait one day before you can change the guild leader again."],
  [3015, "This item is already registered for equipment swapping."],
  [3022, "You cannot pick this up: you are carrying more than 70% of your weight limit, or you have fewer than 10 free inventory slots."],
  [3474, "There is no attendance event right now."],
  [3826, "The total price of the items you are selling is more Zeny than you can carry. Please change the quantity or the price."],
  [3837, "You are carrying more than 70% of your weight limit. Lighten your load and try again."],
  [3857, "Enchantment successful!"],
  [3858, "Enchantment failed!"],
])
