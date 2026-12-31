// English names for maps that neither the English client table nor rAthena's instance database names.
// Two sources, both about game data and nothing else:
//
//   - Names the public Divine Pride database shows for the map (its English heading), marked "database" below.
//     Where the database misspells a word, the spelling of the English client table is used instead.
//   - Names translated from the Korean map names in the installed client's navigation table
//     (data/luafiles514/lua files/navigation/navi_map_krpri.lub) and, for the last few, from the Korean
//     heading of the database page, marked "korean". Place names that appear in the English client elsewhere
//     keep their spelling ("Geneticist Lab", "Inside Jawaii").
//
// A map that has no entry here and no name anywhere else is shown as "Unnamed map (file name)" rather than
// with an invented name. Keys are lower case map names.
const entries = [
  // database
  ["06guild_01", "Guild Arena 1"], ["06guild_02", "Guild Arena 2"], ["06guild_03", "Guild Arena 3"], ["06guild_04", "Guild Arena 4"],
  ["06guild_05", "Guild Arena 5"], ["06guild_06", "Guild Arena 6"], ["06guild_07", "Guild Arena 7"], ["06guild_08", "Guild Arena 8"],
  ["06guild_r", "Guild War Arena Waiting Room"],
  ["1@4igd", "Tourney Hall of Justice"], ["1@4inq", "Monastery Basement"], ["1@4sac", "Shadow Manor"], ["1@4tro", "Kvasir's Chest"],
  ["3@vrpop", "Rainbow Lake"],
  ["hero_in1", "Spring Garden"], ["hero_in4", "Winter Garden"],
  ["hero_out1", "Silvarium"], ["hero_out2", "Lacusarium"], ["hero_out3", "Bastitarium"], ["hero_out4", "Lavinarium"],
  ["hero_tra", "Training Ground"], ["herosria", "The Jewel Room"],
  ["jor_base", "Jornville"],
  ["nguild_alde", "Luina Guild"], ["nguild_gef", "Britoniah Guild"], ["nguild_pay", "Greenwood Lake Guild"], ["nguild_prt", "Valkyrie Realm Guild"],
  ["hero_in2", "Summer Garden"], ["hero_in3", "Autumn Garden"],
  ["hero_ent1", "The First Hero's Gate"], ["hero_ent2", "The Second Hero's Gate"], ["hero_ent3", "The Third Hero's Gate"],
  ["1@4cdn", "Last Ordeal Phantom Cave"], ["1@4drk", "Dragon's Test"], ["1@4mag", "Mana Spring"], ["1@4mst", "Juperos Core VT"],
  ["1@4win", "Deep Luluka Forest"],
  ["1@ch1a", "Ominous Dark Whisper"], ["1@ch1b", "Recreated Dark Whisper"],
  ["1@exds", "The Foot of an Unknown Mountain"], ["2@exds", "The Foot of an Unknown Mountain"],
  ["1@exhn", "Novice's Memories"], ["1@exnw", "Clana Nemieri"], ["1@exsr", "Inner World"],
  ["1@vrpop", "Rainbow Road"], ["2@vrpop", "Rainbow Road"], ["vr_pop1", "Rainbow Road"], ["vr_pop2", "Rainbow Road"], ["vr_pop3", "Rainbow Lake"],
  ["1@vrsn", "Dr. Eggman's Secret Base"],
  ["1@vrcas", "Lillium Palace"], ["vr_cas", "Lillium Palace"],
  ["1@vrclo", "Mirror Monastery"], ["vr_clo1", "Mirror Monastery"],
  ["2@vrclo", "All Those Moments"], ["vr_clo2", "All Those Moments"],
  ["1@vrgen", "Generic Research Lab"], ["vr_gen", "Generic Research Lab"],
  ["1@vrpo", "Poringtera"], ["vr_po", "Poringtera"],
  ["25ros03_01", "Nightmare Toy Factory"],
  ["ch1_sf01", "Safe Place"], ["ch1_sf02", "Safe Place"], ["ch1_sf03", "Safe Place"],
  ["evt_swar_b", "Morroc Ruins"], ["evt_swar_r", "Morroc Ruins"], ["evt_swar_s", "Morroc Ruins"], ["evt_swar_t", "Morroc Ruins"],
  ["mosk_que", "Marozka's Cave"],
  ["que_moc_16", "Assassin Clan"], ["que_moon", "The Sun, the Moon and the Stars"], ["que_san04", "Holy Ground"],
  // Spelled the way the English client table spells them: the database shows "Vally", "Nifflheim" and "Revolrutiona".
  ["que_sign02", "Valley of Gyoll"], ["niflxmas", "Deadman's Land Niflheim"],
  ["g_room1-1", "Quiz Revolution"], ["g_room1-2", "Quiz Revolution"], ["g_room1-3", "Quiz Revolution"], ["g_room2", "Quiz Revolution"],

  // korean
  ["1@exse", "Galaxy Heaven Branch Office"],
  ["1@mdtem", "Temple of the Serene Order"], ["2@mdtem", "Temple of the Serene Order"],
  // The "Fantasy Series" maps; the English names that the database shows for the others leave the series name out.
  ["1@vrac1", "Academy 1F"], ["1@vrac2", "Academy 2F"], ["1@vrev", "Amicitia Secret Laboratory"],
  ["1@vrhha", "Heart Hunter Training Camp"], ["vr_bob", "Today's Table"],
  ["bl_depth1", "Biosphere Depths 1F"], ["bl_depth2", "Biosphere Depths 2F"],
  ["ch1_dw", "Second World: Dark Whisper"], ["ch1_geffen", "Second World: Ruined Geffen"], ["ch1_gef_in", "Inside Ruined Geffen"],
  ["ch1_gfn01", "Second World: Eroded Geffenia East"], ["ch1_gfn03", "Second World: Eroded Geffenia West"],
  ["ch1_que01", "Ruined Geffen Underground"], ["ch1_vrgef1", "Inside Recreated Geffen"], ["ch1_vrgef2", "Recreated Geffen"],
  ["cmd_bhole", "Unknown Blue Hole"],
  ["for_dun01", "Garden of Time: Forgotten Time Zone 1"], ["for_dun02", "Garden of Time: Forgotten Time Zone 2"],
  ["t_garden", "Garden of Time: Hall of Life"],
  ["grademk", "Grade Enhancement Station"],
  ["hem_dun01", "Second World: Destroyed Verus"], ["hem_dun02", "Second World: Destroyed Valkyrie Realm"],
  ["hem_fild", "Second World: Destroyed Geffen Field"],
  ["hero_dun1", "Sanctuary Herosria PvP Dungeon"], ["hero_lb", "Herosria Garden of Beginnings"],
  ["jalbe_in", "Inside Alberta Fishing Village"], ["jor_albe", "Alberta Fishing Village"],
  ["job4_bio", "Secret Garden"], ["job4_mag", "Spring of Magic Power"], ["job4_tro", "Empty Kvasir's Chest"],
  ["jor_crk", "Isgard Scale Island"], ["jor_crk_p", "Isgard Scale Island"],
  ["jor_mbase", "Geoborg Base Lunaforma"], ["mbase_in", "Inside Lunaforma"],
  ["jor_raise1", "Risen Land North"], ["jor_raise2", "Risen Land South"],
  ["jor_sklf1", "Jormungand Cult Temple Jorskalf 1F"], ["jor_sklf2", "Jormungand Cult Temple Jorskalf 2F"],
  ["jor_tmple1", "Jormungand Cult Temple Gimleh 1F"], ["jor_tmple2", "Jormungand Cult Temple Gimleh 2F"],
  ["memohall", "Dimensional Guardian Memorial Hall"],
  ["moc_akhet", "Ancient Temple Akhet"],
  ["mu_fild01", "Muspelheim Volund Valley Outskirts"],
  ["prt_elib", "Prontera East Library"], ["prt_mk", "Prontera Market Street"],
  ["rag_fes", "RAG-FES Exhibition Hall"], ["rag_fes_a", "RAG-FES Exhibition Hall"],
  ["tra_fild", "Prontera Outskirts Training Ground"],
  ["uknw_ruin", "Unknown Dimension: Distorted Brimir 1F"], ["uknw_ruin2", "Unknown Dimension: Distorted Brimir 2F"],
  ["ygg_edge", "Edge of the World Tree: Ash Village"], ["ygg_fruit", "Inside Ash Village"],
  ["ygg_roots", "Midgard North: Twisted Land of Darkness"],
  // The War of Emperium training castles in Aldebaran, named in rAthena's own castle database (db/re/castle_db.yml).
  // The Korean headings of their database pages are only their managers' names (Glaris, Defolty, Sorin, Bennit, W).
  ["te_aldecas1", "Kafragarten 1"], ["te_aldecas2", "Kafragarten 2"], ["te_aldecas3", "Kafragarten 3"],
  ["te_aldecas4", "Kafragarten 4"], ["te_aldecas5", "Kafragarten 5"],
  // The PvP room behind the inn arenas; its registration staff in rAthena's script (npc/other/pvp.txt, translated
  // from the official 2011 text) are titled "PVP Combat Square Register Staff".
  ["pvp_room", "PVP Combat Square"],
  // Maps that no client table or database names, which the Pre-Renewal scripts send players to. Each is named
  // for what the script that uses it calls it: the Swordman job quest (npc/pre-re/jobs/1-1/swordman.txt) warps
  // to job_sword1 with "This place is for the Swordman Test", where its "Test Hall Staff" stand; every warp to
  // que_ba is in "The Crow of the Fate" (npc/quests/quests_morocc.txt); que_sign01 holds Serin, the Witch and
  // the Queen of the Dead of "The Sign Quest" (npc/quests/the_sign_quest.txt).
  ["job_sword1", "Swordman Test Hall"], ["que_ba", "The Crow of the Fate Quest"], ["que_sign01", "The Sign Quest"],
  // Korean headings from the database, translated the same way.
  ["1@ba_go", "Hall of Life"], ["1@dime", "Beyond the Wall of Dimensions"], ["1@f_lake", "Lake of Fire"],
  ["1@gl_he2", "Incomplete Dimension"], ["1@twbs2", "Separated Sanctuary"], ["1@wtgs", "Unidentified Ghost Ship"],
  ["ch1fild1", "Twisted Land of Darkness 1: Eroded Land"],
  ["ch1zero1", "Zerocell Sector: Lux"], ["ch1zero2", "Zerocell Sector: Nox"], ["ch1zero3", "Zerocell Sector: Vita"], ["ch1zero4", "Zerocell Sector: Arc"],
  ["httyd_01", "Serene Abyss Lake"], ["httyd_02", "Serene Abyss Lake Cave"],
  ["iz_in_a", "Inside Izlude"], ["iz_in_b", "Inside Izlude"], ["iz_in_c", "Inside Izlude"], ["iz_in_d", "Inside Izlude"],
  ["luna_sf1", "Safe Place"], ["luna_sf2", "Safe Place"],
  ["tra_fild01", "Basic Training Ground"], ["tra_fild02", "1/10 Training Ground"], ["tra_fild03", "1/100 Training Ground"],
]

export const curatedMapNames = new Map(/** @type {[string, string][]} */ (entries))
