// English names for maps that neither the English client table nor rAthena's instance database names.
// Two sources, both about game data and nothing else:
//
//   - Names the public Divine Pride database shows for the map (its English heading), marked "database" below.
//   - Names translated from the Korean map names in the installed client's navigation table
//     (data/luafiles514/lua files/navigation/navi_map_krpri.lub), marked "korean". Place names that appear in
//     the English client elsewhere keep their spelling ("Geneticist Lab", "Inside Jawaii").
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
  ["nguild_pay", "Greenwood Lake Guild"],

  // korean
  ["1@exse", "Galaxy Heaven Branch Office"],
  ["1@mdtem", "Temple of the Serene Order"], ["2@mdtem", "Temple of the Serene Order"],
  ["1@vrac1", "Fantasy Series: Academy 1F"], ["1@vrac2", "Fantasy Series: Academy 2F"], ["1@vrcas", "Fantasy Series: Lilium Palace"],
  ["1@vrclo", "Fantasy Series: Mirror Monastery"], ["2@vrclo", "Fantasy Series: All Those Moments"],
  ["1@vrev", "Fantasy Series: Amicitia Secret Laboratory"], ["1@vrgen", "Fantasy Series: Geneticist Lab"],
  ["1@vrhha", "Fantasy Series: Heart Hunter Training Camp"], ["1@vrpo", "Fantasy Series: Poringterra"], ["vr_bob", "Fantasy Series: Today's Table"],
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
]

export const curatedMapNames = new Map(entries)
