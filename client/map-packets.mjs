// Incoming PACKETVER 20220406 sizes from Korangar ragnarok-packets (639eaab)
// and rAthena. A negative size means the length is at offset 2.
import { skippedPacketLengths } from "./skipped-packets.mjs"

export const mapPacketLengths = new Map([...skippedPacketLengths, 
  [0x006a, 23], // ConnectionRefusedPacket
  [0x0074, 3], // ZC_REFUSE_ENTER
  [0x007f, 6], // ServerTickPacket
  [0x0080, 7], // EntityDisAppearPacket
  [0x0081, 3], // SC_NOTIFY_BAN
  [0x0086, 16], // EntityMovePacket
  [0x0087, 12], // PlayerMovePacket
  [0x0088, 10], // EntityStopMovePacket
  [0x008a, 29], // DamagePacket1
  [0x008d, -1], // OverheadMessagePacket
  [0x008e, -1], // ServerMessagePacket
  [0x0091, 22], // ChangeMapPacket
  [0x009a, -1], // BroadcastMessagePacket
  [0x0095, 30], // ZC_ACK_REQNAME: the name of an NPC or monster (older servers)
  [0x009c, 9], // ZC_CHANGE_DIRECTION
  [0x009d, 19], // GroundItemAppearPacket
  [0x009e, 19], // GroundItemAppear2Packet
  [0x00a1, 6], // ItemDisappearPacket
  [0x00b0, 8], // UpdateStatPacket
  [0x00b1, 8], // ParameterChangePacket
  [0x00b3, 3], // RestartResponsePacket
  [0x00b4, -1], // NpcDialogPacket
  [0x00b5, 6], // NextButtonPacket
  [0x00b6, 6], // CloseButtonPacket
  [0x00b7, -1], // DialogMenuPacket
  [0x00bc, 6], // RequestStatUpResponsePacket
  [0x00bd, 44], // InitialStatsPacket
  [0x00be, 5], // UpdateStatPacket3
  [0x00c0, 7], // DisplayEmotionPacket
  [0x00c4, 6], // BuyOrSellPacket
  [0x00c7, -1], // SellListPacket
  [0x00cb, 3], // SellItemsResultPacket
  [0x0101, 6], // ZC_GROUPINFO_CHANGE (legacy party EXP share option)
  [0x07d8, 8], // ZC_PARTY_CONFIG (party EXP share and item distribution options)
  [0x07fc, 10], // ZC_CHANGE_GROUP_MASTER: the old leader and the new one
  [0x0b67, 33], // ZC_ITEM_PICKUP_PARTY: what a party member picked up
  [0x010a, 6], // ZC_MVP_GETTING_ITEM
  [0x010b, 6], // ZC_MVP_GETTING_SPECIAL_EXP
  [0x010c, 6], // ZC_MVP (MVP banner effect & fanfare)
  [0x010e, 11], // UpdateSkillPacket
  [0x010f, -1], // ZC_SKILLINFO_LIST
  [0x0110, 14], // ZC_ACK_TOUSESKILL: why a skill could not be used
  [0x0111, 39], // ZC_ADD_SKILL: one skill list entry
  [0x0117, 18], // NotifyGroundSkillPacket
  [0x0119, 13], // ZC_STATE_CHANGE (opt1 / opt2 / option ailments)
  [0x011c, 68], // ZC_WARPLIST (Teleport / Warp Portal destinations)
  [0x011e, 3], // ZC_ACK_REMEMBER_WARPPOINT (/memo result)
  [0x011f, 16], // ZC_SKILL_ENTRY (legacy trap look)
  [0x0120, 6], // SkillUnitDisappearPacket
  [0x0139, 16], // RequestPlayerAttackFailedPacket
  [0x013a, 4], // UpdateAttackRangePacket
  [0x013b, 4], // ZC_ACTION_FAILURE: a 16-bit reason (rAthena packets.hpp)
  [0x013c, 4], // EquipAmmunitionPacket
  [0x0141, 14], // UpdateStatPacket1
  [0x0144, 23], // MarkMinimapPositionPacket
  [0x0147, 39], // ZC_AUTORUN_SKILL (Delayconsume item skill: Butterfly Wing, Fly Wing, Magnifier, scrolls)
  [0x0148, 8], // ResurrectionPacket
  [0x0177, -1], // ZC_ITEMIDENTIFY_LIST (Magnifier / Item Appraisal)
  [0x0179, 5], // ZC_ACK_ITEMIDENTIFY (item identified result)
  [0x017b, -1], // ZC_ITEMCOMPOSITION_LIST (eligible gear for a card)
  [0x017d, 7], // ZC_ACK_ITEMCOMPOSITION (card compounding result)
  [0x018b, 4], // DisconnectResponsePacket
  [0x0191, 27], // ZC_TALKBOX_CHATCONTENTS: <unit>.L <message>.21B (TALKBOX_MESSAGE_SIZE is 21 from 2019-09-04)
  [0x01b9, 6], // ZC_DISPEL (cast cancelled)
  [0x0192, 24], // ChangeMapCellPacket
  [0x0195, 102], // ZC_ACK_REQNAMEALL: a name with party and guild (older servers)
  [0x0196, 9], // StatusChangeSequencePacket
  [0x019b, 10], // VisualEffectPacket
  [0x018c, 29], // ZC_MONSTER_INFO (Wizard Sense / Estimation)
  [0x018d, -1], // ZC_MAKABLEITEMLIST (Blacksmith Forging / Alchemist Pharmacy)
  [0x025a, -1], // ZC_MAKINGITEM_LIST (cooking kits)
  [0x018f, 8], // ZC_ACK_REQMAKINGITEM (crafting result, PACKETVER >= 20181121)
  [0x01ad, -1], // ZC_MAKINGARROW_LIST
  [0x01b3, 67], // DisplayImagePacket
  [0x01c3, -1], // Broadcast2MessagePacket
  [0x01cf, 28], // ZC_DEVOTIONLIST
  [0x01d0, 8], // ZC_SPIRITS (Monk/Champion spirit spheres)
  [0x01d7, 15], // SpriteChangePacket
  [0x01de, 33], // DisplaySkillEffectAndDamagePacket
  [0x01e1, 8], // ZC_SPIRITS2 (Gunslinger coins)
  [0x01f3, 10], // DisplaySpecialEffectPacket
  [0x01ff, 10], // ZC_HIGHJUMP (High Jump, Back Slide, Shadow Leap)
  [0x08cf, 10], // ZC_AMULET_SPIRITS (Ninja charms)
  [0x08d2, 10], // ZC_FASTMOVE (Body Relocation / Snap)
  [0x0201, -1], // FriendListPacket
  [0x0206, 35], // FriendOnlineStatusPacket
  [0x0207, 34], // FriendRequestPacket
  [0x0209, 36], // FriendRequestResultPacket
  [0x020a, 10], // NotifyFriendRemovedPacket
  [0x0229, 15], // StateChangePacket
  [0x0283, 6], // Packet8302
  [0x0291, 4], // MessageTablePacket
  [0x0293, 70], // ZC_BOSS_INFO (Convex Mirror boss radar)
  [0x07e2, 8], // ZC_MSG_VALUE: message id, value for its %d
  [0x07e6, 8], // ZC_MSG_SKILL: skill id, message id
  [0x09cd, 8], // ZC_MSG_COLOR: message id, colour
  [0x09da, -1], // ZC_ACK_GUILDSTORAGE_LOG (Guild Storage deposit/withdrawal history)
  [0x02b4, 6], // QuestRemovedPacket
  [0x02c1, -1], // EntityMessagePacket
  [0x02c6, 30], // PartyInvitePacket
  [0x02c9, 3], // UpdatePartyInvitationStatePacket
  [0x02cb, 65], // ZC_MEMORIALDUNGEON_SUBSCRIPTION_INFO (Instance queue)
  [0x02cc, 4], // ZC_MEMORIALDUNGEON_SUBSCRIPTION_NOTIFY
  [0x02cd, 71], // ZC_MEMORIALDUNGEON_INFO (Active instance timer)
  [0x02ce, 10], // ZC_MEMORIALDUNGEON_NOTIFY
  [0x02d9, 10], // UpdateConfigurationPacket
  [0x02da, 3], // UpdateShowEquipPacket
  [0x02eb, 13], // MapServerLoginSuccessPacket
  [0x02f0, 10], // ZC_PROGRESS (Quest/NPC progress bar)
  [0x02f2, 2], // ZC_PROGRESS_CANCEL
  [0x043d, 8], // DisplaySkillCooldownPacket
  [0x043f, 25], // ZC_MSG_STATE_CHANGE2 (status effect change)
  [0x0441, 4], // RemoveSkillPacket
  [0x0446, 14], // QuestEffectPacket
  [0x07e1, 15], // ZC_SKILLINFO_UPDATE2
  [0x07fa, 8], // RemoveItemFromInventoryPacket
  [0x07fb, 25], // UseSkillSuccessPacket
  [0x07fd, -1], // ZC_BROADCASTING_SPECIAL_ITEM_OBTAIN: someone got an item flagged DropAnnounce (every card, in Bifrost)
  [0x0b1a, 29], // ZC_USESKILL_ACK (2018-12 and later): the same, plus the attack motion
  [0x084b, 21], // GroundItemAppear3Packet
  [0x08c8, 34], // DamagePacket3
  [0x08e2, 27], // NavigateToMonsterPacket
  [0x08fe, -1], // HuntingQuestNotificationPacket
  [0x0977, 14], // UpdateEntityHealthPointsPacket
  [0x0983, 29], // StatusChangePacket
  [0x0988, 6], // ClanOnlineCountPacket
  [0x098a, -1], // ClanInfoPacket
  [0x0999, 11], // RequestEquipItemStatusPacket
  [0x099a, 9], // RequestUnequipItemStatusPacket
  [0x099b, 8], // MapTypePacket
  [0x099f, 22], // ZC_SKILL_ENTRY4
  [0x01c9, 97], // ZC_SKILL_ENTRY2: a skill unit with words on it (Graffiti)
  [0x09ca, 23], // NotifySkillUnitPacket
  [0x09cb, 17], // DisplaySkillEffectNoDamagePacket
  [0x09e7, 3], // NewMailStatusPacket
  [0x09f8, -1], // QuestListPacket
  [0x09f9, 143], // QuestNotificationPacket1
  [0x09fa, -1], // HuntingQuestUpdateObjectivePacket
  [0x09fd, -1], // MovingEntityAppearPacket
  [0x09fe, -1], // EntityAppearPacket
  [0x09ff, -1], // EntityAppear2Packet
  [0x0a23, -1], // AchievementListPacket
  [0x0a24, 66], // AchievementUpdatePacket
  [0x0a27, 8], // DisplayPlayerHealEffect
  [0x0a30, 106], // RequestPlayerDetailsSuccessPacket
  [0x0a9b, -1], // EquippableSwitchItemListPacket
  [0x0abe, -1], // ZC_WARPLIST2 (variable-length Teleport / Warp Portal list)
  [0x0acb, 12], // UpdateStatPacket2
  [0x0acc, 18], // DisplayGainedExperiencePacket
  [0x0add, 24], // GroundItemAppear4Packet
  [0x0ade, 6], // CriticalWeightUpdatePacket
  [0x0adf, 58], // RequestEntityDetailsSuccessPacket
  [0x0b08, -1], // InventoyStartPacket
  [0x0b09, -1], // RegularItemListPacket
  [0x0b0b, 4], // InventoyEndPacket
  [0x0b18, 4], // ZC_EXTEND_BODYITEM_SIZE
  [0x0b1b, 2], // ZC_NOTIFY_ACTORINIT
  [0x0b1d, 2], // MapServerPingPacket
  [0x0b20, 271], // UpdateHotkeysPacket
  [0x0b37, -1], // ZC_EQUIPWIN_MICROSCOPE_V7 (View another player's equipment)
  [0x0b39, -1], // EquippableItemListPacket
  [0x0b41, 70], // ItemPickupPacket
  [0x0b4e, -1], // BuyShopItemsResultPacket
  [0x0b77, -1], // ShopItemListPacket
  [0x0b7a, -1], // OpenMarketPacket
  [0x0b8d, -1], // ReputationPacket
  [0x00ca, 3], // ZC_PC_PURCHASE_RESULT
  [0x00ea, 5], // ZC_ACK_ADD_EXCHANGE_ITEM
  [0x00ec, 3], // ZC_CONCLUDE_EXCHANGE_ITEM
  [0x00ee, 2], // ZC_CANCEL_EXCHANGE_ITEM
  [0x00f0, 3], // ZC_EXEC_EXCHANGE_ITEM
  [0x00fa, 3], // ZC_ACK_MAKE_GROUP
  [0x0105, 31], // ZC_DELETE_MEMBER_FROM_GROUP
  [0x0107, 10], // ZC_NOTIFY_POSITION_TO_GROUPM
  [0x0109, -1], // ZC_NOTIFY_CHAT_PARTY
  [0x02dc, -1], // ZC_BATTLEFIELD_CHAT
  [0x01f4, 32], // ZC_REQ_EXCHANGE_ITEM
  [0x01f5, 9], // ZC_ACK_EXCHANGE_ITEM
  [0x02c5, 30], // ZC_PARTY_JOIN_REQ_ACK
  [0x080e, 14], // ZC_NOTIFY_HP_TO_GROUPM_R2
  [0x0ab2, 7], // ZC_GROUP_ISALIVE
  [0x0abd, 10], // ZC_NOTIFY_MEMBERINFO_TO_GROUPM
  [0x0ae4, 89], // ZC_ADD_MEMBER_TO_GROUP
  [0x0ae5, -1], // ZC_GROUP_LIST
  [0x0b42, 62], // ZC_ADD_EXCHANGE_ITEM
  [0x00f2, 6], // ZC_NOTIFY_STOREITEM_COUNTINFO
  [0x00f6, 8], // ZC_DELETE_ITEM_FROM_STORE
  [0x00f8, 2], // ZC_CLOSE_STORE
  [0x0984, 28], // ZC_EFST_SET_ENTER
  [0x09de, -1], // ZC_WHISPER
  [0x09df, 7], // ZC_ACK_WHISPER
  [0x0b44, 58], // ZC_ADD_ITEM_TO_STORE
  // ---- quests, guilds, /who and whisper blocking (decoded in map-events.mjs) ----
  [0x014c, -1], // ZC_MYGUILD_BASIC_INFO
  [0x014e, 6], // ZC_ACK_GUILD_MENUINTERFACE
  [0x0152, -1], // ZC_GUILD_EMBLEM_IMG
  [0x0156, -1], // ZC_ACK_REQ_CHANGE_MEMBERS
  [0x015e, 6], // ZC_ACK_DISORGANIZE_GUILD_RESULT
  [0x0160, -1], // ZC_POSITION_INFO
  [0x0162, -1], // ZC_GUILD_SKILLINFO
  [0x0166, -1], // ZC_POSITION_ID_NAME_INFO
  [0x0167, 3], // ZC_RESULT_MAKE_GUILD
  [0x0169, 3], // ZC_ACK_REQ_JOIN_GUILD
  [0x016a, 30], // ZC_REQ_JOIN_GUILD
  [0x016d, 14], // ZC_UPDATE_CHARSTAT
  [0x016f, 182], // ZC_GUILD_NOTICE
  [0x0171, 30], // ZC_REQ_ALLY_GUILD
  [0x0173, 3], // ZC_ACK_REQ_ALLY_GUILD
  [0x0174, -1], // ZC_ACK_CHANGE_GUILD_POSITIONINFO
  [0x017f, -1], // ZC_GUILD_CHAT
  [0x0181, 3], // ZC_ACK_REQ_HOSTILE_GUILD
  [0x0184, 10], // ZC_DELETE_RELATED_GUILD
  [0x01eb, 10], // ZC_NOTIFY_POSITION_TO_GUILDM
  [0x01f2, 20], // ZC_UPDATE_CHARSTAT2
  [0x02b7, 7], // ZC_ACTIVE_QUEST
  [0x02f7, 47], // ZC_UPDATE_GDID
  [0x0a82, 46], // ZC_ACK_BAN_GUILD3
  [0x0a83, 46], // ZC_ACK_LEAVE_GUILD2
  [0x0afd, -1], // ZC_GUILD_POSITION
  [0x0b47, 14], // ZC_CHANGE_GUILD
  [0x0b7b, 118], // ZC_GUILD_INFO
  [0x0b7c, -1], // ZC_BAN_LIST
  [0x0b7d, -1], // ZC_MEMBERMGR_INFO
  [0x00c2, 6], // ZC_USER_COUNT
  [0x00d1, 4], // ZC_SETTING_WHISPER_PC
  [0x00d2, 4], // ZC_SETTING_WHISPER_STATE
  [0x00d4, -1], // ZC_WHISPER_LIST
  // ---- chat rooms ----
  [0x00d6, 3], // ZC_ACK_CREATE_CHATROOM
  [0x00d7, -1], // ZC_ROOM_NEWENTRY
  [0x00d8, 6], // ZC_DESTROY_ROOM
  [0x00da, 3], // ZC_REFUSE_ENTER_ROOM
  [0x00db, -1], // ZC_ENTER_ROOM
  [0x00dc, 28], // ZC_MEMBER_NEWENTRY
  [0x00dd, 29], // ZC_MEMBER_EXIT
  [0x00df, -1], // ZC_CHANGE_CHATROOM
  [0x00e1, 30], // ZC_ROLE_CHANGE
  // ---- manners, mutes and adoption ----
  [0x014a, 6], // ZC_ACK_GIVE_MANNER_POINT
  [0x014b, 27], // ZC_NOTIFY_MANNER_POINT_GIVEN
  [0x01ab, 12], // ZC_PAR_CHANGE_USER
  [0x01f6, 34], // ZC_REQ_BABY
  [0x0216, 6], // ZC_BABYMSG
  // ---- rankings and script sounds ----
  [0x01d3, 35], // ZC_SOUND
  [0x097e, 12], // ZC_UPDATE_RANKING_POINT
  [0x0af6, 88], // ZC_ACK_RANKING2
  [0x0af7, 32], // ZC_ACK_REQNAME_BYGID
  // ---- map notices, combos, weddings and PvP ----
  [0x0189, 4], // ZC_NOTIFY_MAPINFO
  [0x01e6, 26], // ZC_COUPLENAME
  [0x01fe, 5], // ZC_ACK_ITEMREPAIR
  [0x0210, 22], // ZC_ACK_PVPPOINT
  [0x0298, 10], // ZC_CASH_TIME_COUNTER
  [0x0299, 8], // ZC_CASH_ITEM_DELETE
  [0x02bb, 8], // ZC_EQUIPITEM_DAMAGED
  [0x01d2, 10], // ZC_COMBODELAY
  [0x01d1, 14], // ZC_BLADESTOP
  [0x01ea, 6], // ZC_CONGRATULATION
  [0x0205, 26], // ZC_DIVORCE
  [0x01b0, 11], // ZC_NPCSPRITE_CHANGE
  [0x028a, 18], // ZC_NPC_SHOWEFST_UPDATE
  [0x0215, 6], // ZC_SKILLMSG
  [0x010d, 2], // ZC_THROW_MVPITEM
  [0x019a, 14], // ZC_NOTIFY_RANKING
  [0x0908, 5], // ZC_INVENTORY_TAB
  // ---- the cart and vending ----
  [0x0121, 14], // ZC_NOTIFY_CARTITEM_COUNTINFO
  [0x0125, 8], // ZC_DELETE_ITEM_FROM_CART
  [0x012b, 2], // ZC_CARTOFF
  [0x012c, 3], // ZC_ACK_ADDITEM_TO_CART
  [0x012d, 4], // ZC_OPENSTORE
  [0x0131, 86], // ZC_STORE_ENTRY: <account>.L <shop name>.80B
  [0x0132, 6], // ZC_DISAPPEAR_ENTRY
  [0x0135, 7], // ZC_PC_PURCHASE_RESULT_FROMMC
  [0x09e5, 18], // ZC_DELETEITEM_FROM_MCSTORE2
  [0x0a28, 3], // ZC_ACK_OPENSTORE2
  [0x0b3d, -1], // ZC_PC_PURCHASE_ITEMLIST_FROMMC
  [0x0b40, -1], // ZC_PC_PURCHASE_MYITEMLIST
  [0x0b45, 58], // ZC_ADD_ITEM_TO_CART
  // ---- mail (RODEX) ----
  [0x09ed, 3], // ZC_ACK_WRITE_MAIL
  [0x09f2, 12], // ZC_ACK_ZENY_FROM_MAIL
  [0x09f4, 12], // ZC_ACK_ITEM_FROM_MAIL
  [0x09f6, 11], // ZC_ACK_DELETE_MAIL
  [0x0a07, 9], // ZC_ACK_REMOVE_ITEM_MAIL
  [0x0a12, 27], // ZC_ACK_OPEN_WRITE_MAIL
  [0x0a32, 2], // ZC_OPEN_RODEX_THROUGH_NPC_ONLY
  [0x0a51, 34], // ZC_CHECK_RECEIVE_CHARACTER_NAME2
  [0x0ac2, -1], // ZC_ACK_MAIL_LIST3 (clif_Mail_refreshinbox builds it by hand, so the struct reader never saw it)
  [0x0b3f, 64], // ZC_ACK_ADD_ITEM_RODEX
  [0x0b63, -1], // ZC_ACK_READ_RODEX
  // ---- mercenaries ----
  [0x029b, 80], // ZC_MER_INIT
  [0x029d, -1], // ZC_MER_SKILLINFO_LIST
  [0x02a2, 8], // ZC_MER_PAR_CHANGE
  // ---- pets ----
  [0x019e, 2], // ZC_START_CAPTURE
  [0x01a0, 3], // ZC_TRYCAPTURE_MONSTER
  [0x01a2, 37], // ZC_PROPERTY_PET
  [0x01a3, 7], // ZC_FEED_PET
  [0x022f, 7], // ZC_FEED_MER: how feeding the homunculus went
  [0x01a4, 11], // ZC_CHANGESTATE_PET
  [0x01a6, -1], // ZC_PETEGG_LIST
  [0x01aa, 10], // ZC_PET_ACT
  // ---- skills that ask the player to choose ----
  [0x0afb, -1], // ZC_AUTOSPELLLIST
  [0x0188, 8], // ZC_ACK_ITEMREFINING
  [0x0221, -1], // ZC_NOTIFY_WEAPONITEMLIST
  [0x0223, 10], // ZC_ACK_WEAPONREFINE
  [0x0b65, -1], // ZC_REPAIRITEMLIST
  [0x0253, 3], // ZC_STARPLACE
  [0x020e, 32], // ZC_STARSKILL
  // ---- the party booking board ----
  [0x0803, 4], // ZC_PARTY_BOOKING_ACK_REGISTER
  [0x0805, -1], // ZC_PARTY_BOOKING_ACK_SEARCH
  [0x0807, 4], // ZC_PARTY_BOOKING_ACK_DELETE
  [0x0809, 50], // ZC_PARTY_BOOKING_NOTIFY_INSERT
  [0x080a, 18], // ZC_PARTY_BOOKING_NOTIFY_UPDATE
  [0x080b, 6], // ZC_PARTY_BOOKING_NOTIFY_DELETE
  // ---- buying stores & Universal Catalog Search ----
  [0x0810, 3], // ZC_OPEN_BUYING_STORE
  [0x0812, 8], // ZC_FAILED_OPEN_BUYING_STORE_TO_BUYER
  [0x0813, -1], // ZC_MYITEMLIST_BUYING_STORE
  [0x0814, 86], // ZC_BUYING_STORE_ENTRY
  [0x0816, 6], // ZC_DISAPPEAR_BUYING_STORE_ENTRY
  [0x0818, -1], // ZC_ACK_ITEMLIST_BUYING_STORE
  [0x081a, 4], // ZC_FAILED_TRADE_BUYING_STORE_TO_BUYER
  [0x081c, 10], // ZC_DELETE_ITEM_FROM_BUYING_STORE
  [0x0824, 6], // ZC_FAILED_TRADE_BUYING_STORE_TO_SELLER
  [0x09e6, 24], // ZC_UPDATE_ITEM_FROM_BUYING_STORE2
  [0x0837, 3], // ZC_SEARCH_STORE_INFO_FAILED
  [0x083a, 5], // ZC_OPEN_SEARCH_STORE_INFO
  [0x083d, 6], // ZC_SSILIST_ITEM_CLICK_ACK
  [0x0b64, -1], // ZC_SEARCH_STORE_INFO_ACK (20200916+)
  // ---- Cash Shops & NPC Market Shops ----
  [0x0287, -1], // ZC_PC_CASH_POINT_ITEMLIST
  [0x0289, 12], // ZC_PC_CASH_POINT_UPDATE
  [0x0845, 10], // ZC_SE_CASHSHOP_OPEN
  [0x0849, 16], // ZC_SE_PC_BUY_CASHITEM_RESULT
  [0x08c0, -1], // ZC_ACK_SE_CASH_ITEM_LIST2
  [0x0b7a, -1], // ZC_NPC_MARKET_OPEN (20210203+)
  [0x0b4e, -1], // ZC_NPC_MARKET_PURCHASE_RESULT (20190807+)
  // ---- Auction House ----
  [0x0250, 3], // ZC_AUCTION_RESULT
  [0x0252, -1], // ZC_AUCTION_ITEM_REQ_SEARCH
  [0x0256, 5], // ZC_ACK_AUCTION_ADD_ITEM
  [0x025d, 4], // ZC_AUCTION_ACK_MY_SELL_STOP: rAthena sends 0x025e under this number (clif_Auction_close)
  [0x025f, 6], // ZC_AUCTION_WINDOWS
])
