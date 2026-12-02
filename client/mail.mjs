// The rules of mail (RODEX) that the client has to know, as rAthena keeps them for this client version.

// MAIL_MAX_ITEM, and the longest title and text (MAIL_TITLE_LENGTH and MAIL_BODY_LENGTH less the closing zero).
export const mailItemLimit = 5
export const mailTitleLength = 39
export const mailTextLength = 499

// What sending costs: 2% of the Zeny sent and 2500 Zeny an item. rAthena charges this (mail_zeny_fee and
// mail_attachment_price in conf/battle/misc.conf, checked in mail_setattachment) and notes that the original client
// has the same numbers built in.
const zenyFeePercent = 2
const itemPostage = 2500

/** The Zeny a mail takes from its sender: what it carries, the fee on that, and the postage of its items. */
export const mailCost = (zeny, items) => zeny + Math.floor((zeny * zenyFeePercent) / 100) + items * itemPostage
