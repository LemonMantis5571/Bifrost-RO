// English for the few quest log lines that the installed English tables (ROenglishRE's ongoingquests.lub and
// iRO's ongoingquestinfolist_true.lub) left in Korean (or half Korean). Keys are quest ids; each quest has
// exactly one such line, whether in its title, its log or its summary. Navigation links are already reduced
// to their visible text. The builder fails when a Korean or Japanese line of a quest the game server has gets
// no entry here.
export const questTranslations = new Map([
  [5937, "Go and find [President Mezai]."],
  [5973, "If you want to take part in tomorrow's patrol, go and find the [Guard Captain]."],
  [14984, "Now I have to clean the boar trap. Come back to me after dawn."],
  [16528, "Daily maintenance of the chip is required. Let's go and see the Secret Wings [Researcher]."],
  [16555, "Talk to Dinar"],
  [17306, "To Galstein"],
  [17366, "It is said that if you step on the wrong drain while cleaning, it will fall into the lake instead of the sewage treatment plant, so there might be something. Take a look at [that place] and come back."],
  [17414, "Show the obtained notebook to [Bled Conceed]."],
  [18100, "Collect 10x [Poison Spore], 10x [Worm Peeling] and 10x [Insect Feeler] and deliver them to 'Lime Evenor' through a booster call. The items for the quest can be obtained from the Prontera Culvert."],
  // iRO's table. The Momotaro trial fights Dokebi on ama_test (rAthena npc/quests/quests_amatsu.txt).
  [8129, "Wipe out the Dokebi."],
  // The same script: the Fox Tail goes back to Ishida Yoshinaga, the lord of the castle.
  [8135, "Take the Fox Tail back to the lord of the castle."],
  [8217, "Dequ'ee's Message"],
  // Guarnien teaches Item Appraisal before Mammonite (rAthena npc/quests/first_class/tu_merchant.txt).
  [8230, "\"I'll talk about Item Appraisal and the Mammonite skill, which is just as basic a skill as Item Appraisal. For now, let me take a little bit of a break from all of this arduous lecture.\""],
  [9024, "Collect 100 Jellopies and go back to the errand boy."],
])
