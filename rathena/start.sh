#!/usr/bin/env bash
set -euo pipefail

mkdir -p conf/import log
# The three servers sign in to each other with a name and a password, on the ports the players use too, and
# rAthena ships everyone the same pair (s1 and p1, conf/char_athena.conf and conf/map_athena.conf). The bridge
# passes a player's bytes on unread, so with that pair anyone holding the invite could sign in as a second map
# server and rewrite any character (chclif_parse_maplogin in src/char/char_clif.cpp). The password is therefore a
# new random one at every start, which nothing outside this container ever sees. rAthena reads 23 characters.
server_password="$(head -c 32 /dev/urandom | sha256sum | cut -c1-23)"
if ! [[ "$server_password" =~ ^[0-9a-f]{23}$ ]]; then
    echo "Could not make a password for the game servers." >&2
    exit 1
fi
cat > conf/import/inter_conf.txt <<'EOF'
login_server_ip: db
ipban_db_ip: db
char_server_ip: db
map_server_ip: db
web_server_ip: db
log_db_ip: db
EOF
# How many levels apart a party may be and still share experience, from the admin page. The character server reads it
# here, among the settings the servers share, and not in the battle settings (inter_config_read in src/char/inter.cpp).
if [ -f conf/import/bifrost_inter.txt ]; then
    cat conf/import/bifrost_inter.txt >> conf/import/inter_conf.txt
fi
# rAthena writes a line to its table picklog for every item a character gets or loses, which is how a player's Item
# History (server/world/items.mjs) and a host can tell what became of a lost item. Left out is only what each monster
# drops (0x8, LOG_TYPE_PICKDROP_MONSTER in src/map/log.hpp): those lines name the monster and nobody who picked it up,
# and they were nine of ten. patches/item-log.patch keeps the rest small, and the table is cleared below.
echo "enable_logs: 0xFFFFFFF7" > conf/import/log_conf.txt
cat > conf/import/char_conf.txt <<'EOF'
login_ip: 127.0.0.1
char_ip: 127.0.0.1
pincode_enabled: no
start_point: prontera,155,185
start_point_pre: prontera,155,185
EOF
if [ -f conf/import/bifrost_char.txt ]; then
    cat conf/import/bifrost_char.txt >> conf/import/char_conf.txt
fi
printf 'userid: s1\npasswd: %s\n' "$server_password" >> conf/import/char_conf.txt
cat > conf/import/map_conf.txt <<'EOF'
char_ip: 127.0.0.1
map_ip: 127.0.0.1
channel_conf: conf/import/channels.conf
EOF
printf 'userid: s1\npasswd: %s\n' "$server_password" >> conf/import/map_conf.txt
# The login server keeps the pair as account 1 (sql-files/main.sql). A restored backup brings an old one back,
# or none, so the row is written whole.
MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl ragnarok <<EOF
INSERT INTO \`login\` (\`account_id\`, \`userid\`, \`user_pass\`, \`sex\`, \`email\`)
VALUES (1, 's1', '$server_password', 'S', 'athena@athena.com')
ON DUPLICATE KEY UPDATE \`userid\` = VALUES(\`userid\`), \`user_pass\` = VALUES(\`user_pass\`), \`sex\` = VALUES(\`sex\`);
EOF
# Global server chat channels (rAthena's built-in channel system). Every player auto-joins them quietly on login
# and talks via whisper to #general, #trade, #lfg or #bg (which the Bifrost client exposes as chat tabs and channels).
cat > conf/import/channels.conf <<'EOF'
channel_config: {
	colors: {
		Default: "0xffffff"
		Red: "0xff0000"
		Blue: "0x83cfe9"
		Orange: "0xffa85c"
		Cyan: "0x7de3eb"
		Yellow: "0xffff90"
		Green: "0x28bf00"
		White: "0xFFFFFF"
		Purple: "0xD67FFF"
		LightGreen: "0x8ce69c"
		Normal: "0x00ff00"
	}
	private_channel: {
		allow: true
		color: "Default"
		delay: 1000
		max_member: 1000
		self_notif: true
		join_notif: false
		leave_notif: false
		ban: true
		kick: true
		color_override: false
		change_delay: false
	}
	channels: (
	{
		name: "#general"
		alias: "[General]"
		color: "White"
		type: "CHAN_TYPE_PUBLIC"
		delay: 1000
		autojoin: true
		leave: false
		self_notif: false
	},
	{
		name: "#trade"
		alias: "[Trade]"
		color: "LightGreen"
		type: "CHAN_TYPE_PUBLIC"
		delay: 1000
		autojoin: true
		leave: false
		self_notif: false
	},
	{
		name: "#lfg"
		alias: "[LFG]"
		color: "Cyan"
		type: "CHAN_TYPE_PUBLIC"
		delay: 1000
		autojoin: true
		leave: false
		self_notif: false
	},
	{
		name: "#bg"
		alias: "[BG]"
		color: "Orange"
		type: "CHAN_TYPE_PUBLIC"
		delay: 1000
		autojoin: true
		leave: false
		self_notif: false
	},
	{
		name: "#support"
		alias: "[Support]"
		color: "Blue"
		type: "CHAN_TYPE_PUBLIC"
		delay: 1000
		autojoin: false
	}
	)
	ally: {
		name: "#ally"
		alias: "[Ally]"
		color: "Green"
		type: "CHAN_TYPE_ALLY"
		delay: 1000
		autojoin: false
		leave: true
		chat: true
	}
	map: {
		name: "#map"
		alias: "[Map]"
		color: "Yellow"
		type: "CHAN_TYPE_MAP"
		delay: 1000
		autojoin: false
		leave: true
		chat: true
	}
}
EOF
# Every player reaches the servers from the bridge's one address. rAthena's flood guard takes five connections
# from one address within three seconds for an attack and then refuses that address for ten minutes, which
# shuts everyone out as soon as a few players (or the bot players, npm start -- --bots) sign in together. Each
# sign-in opens three connections (login, characters, map). The bridge itself only lets invite holders in.
cat > conf/import/packet_conf.txt <<'EOF'
ddos_interval: 1000
ddos_count: 10000
ddos_autoreset: 10000
EOF
# rAthena says its version in the chat of everyone who signs in; a build without Git history says "Cannot
# determine SVN/Git version.", which means nothing to a player and reads like an error.
# broadcast_hide_name: rAthena hides the last two letters of a name in the announcement that someone got an
# item with DropAnnounce (conf/battle/items.conf). Bifrost's card-drop announcement names the finder in full.
# feature.refineui: off makes the refiners (Hollgrehenn and the others in npc/merchants/refine.txt) ask in their
# dialogue, as they do in Pre-Renewal. On, they open the refine window of later clients, which Bifrost's client
# does not have, and the character can do nothing until that window is closed (pc_cant_act2 in src/map/pc.hpp).
cat > conf/import/battle_conf.txt <<'EOF'
display_version: no
broadcast_hide_name: 0
feature.refineui: off
EOF
if [ -f conf/import/bifrost_rates.txt ]; then
    cat conf/import/bifrost_rates.txt >> conf/import/battle_conf.txt
fi
# Players create their own account on the Bifrost sign-in screen (rAthena's "_M/_F" registration). Only
# holders of the host's invite can reach the login server, because the login port is bound to loopback and
# every browser connection needs the invite token. All players share the bridge's address, so the
# registration flood limit is raised from one account per ten seconds.
# For the same reason rAthena must not answer failed sign-ins with a ban: it bans the address for five minutes
# after seven of them (src/login/ipban.cpp), so a few mistyped passwords kept every player and bot out.
cat > conf/import/login_conf.txt <<'EOF'
new_account: yes
allowed_regs: 10
time_allowed: 10
ipban_dynamic_pass_failure_ban: no
EOF
if [ -f conf/import/bifrost_login.txt ]; then
    cat conf/import/bifrost_login.txt >> conf/import/login_conf.txt
fi
# Optional quality-of-life @ commands for group-0 players, written by the admin panel.
if [ -f conf/import/bifrost_groups.yml ]; then
    cp conf/import/bifrost_groups.yml conf/import/groups.yml
else
    rm -f conf/import/groups.yml
fi
# The message of the day: the host's own from the admin page, or else Bifrost's greeting in place of rAthena's.
if [ -f conf/import/bifrost_motd.txt ]; then
    cp conf/import/bifrost_motd.txt conf/motd.txt
else
    cat > conf/motd.txt <<'EOF'
Welcome to Bifrost! Report any bugs you find in the Issues tab: github.com/LemonMantis5571/Bifrost-RO/issues
EOF
fi

# Storages. Every account has several (BIFROST_STORAGES of them, 9 unless set otherwise): the ordinary one
# that a Kafra opens, and more that the Bifrost storage window switches between. rAthena keeps each extra
# storage in a table of its own, made here when it is not there yet, and opens it through the script in
# npc/custom/bifrost_storage.txt.
storages="${BIFROST_STORAGES:-9}"
if ! [[ "$storages" =~ ^[0-9]+$ ]] || ((storages < 1 || storages > 50)); then
    echo "BIFROST_STORAGES must be a number from 1 to 50, not '$storages'." >&2
    exit 1
fi
{
    printf 'Header:\n  Type: INTER_SERVER_DB\n  Version: 1\n\nBody:\n'
    printf '  - ID: 0\n    Name: "Storage 1"\n    Table: storage\n'
    for ((number = 2; number <= storages; number++)); do
        printf '  - ID: %d\n    Name: "Storage %d"\n    Table: storage_%d\n' "$((number - 1))" "$number" "$number"
    done
} > conf/import/inter_server.yml
for ((number = 2; number <= storages; number++)); do
    MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl ragnarok \
        -e "CREATE TABLE IF NOT EXISTS \`storage_$number\` LIKE \`storage\`;"
done

# Populate lightweight Pre-Renewal item catalog in MariaDB so Prontera NPCs can search any item by ID or
# partial name across all categories without requiring a category selection first.
{
    cat <<'SQL'
CREATE TABLE IF NOT EXISTS `bifrost_items` (
  `id` INT UNSIGNED NOT NULL PRIMARY KEY,
  `name` VARCHAR(128) NOT NULL,
  `category` VARCHAR(32) NOT NULL,
  `slots` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `price` INT UNSIGNED NOT NULL DEFAULT 1000,
  INDEX `idx_bifrost_items_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
TRUNCATE TABLE `bifrost_items`;
SQL
    awk '
    function flush() {
        if (id == "" || name == "") return
        if (type == "") type = "Etc"
        if (slots == "") slots = 0
        if (sell == "" && buy != "") sell = int(buy / 2)
        if (buy == "" && sell != "") buy = sell * 2
        if (buy == "") buy = 0
        if (sell == "") sell = 0
        if (type == "Card") {
            price = 1000
        } else {
            min_safe = int((sell * 125 + 74) / 75)
            base = (buy > 0 ? buy : 1000)
            price = (base > min_safe ? base : min_safe)
            if (price < 100) price = 100
        }
        gsub(/\\/, "\\\\", name)
        gsub(/\047/, "\047\047", name)
        if (batch == 0) printf "INSERT IGNORE INTO `bifrost_items` (`id`,`name`,`category`,`slots`,`price`) VALUES\n"
        else printf ",\n"
        printf "(%d,\047%s\047,\047%s\047,%d,%d)", id, name, type, slots, price
        batch++
        if (batch >= 250) { printf ";\n"; batch = 0 }
    }
    /^  - Id:[[:space:]]*[0-9]+/ {
        flush()
        id = $3; name = ""; type = ""; buy = ""; sell = ""; slots = 0
        next
    }
    /^    Name:[[:space:]]*/ {
        sub(/^    Name:[[:space:]]*/, "")
        gsub(/^["\047]|["\047]$/, "")
        name = $0
        next
    }
    /^    Type:[[:space:]]*/ { sub(/^    Type:[[:space:]]*/, ""); type = $0; next }
    /^    Buy:[[:space:]]*[0-9]+/ { buy = $2; next }
    /^    Sell:[[:space:]]*[0-9]+/ { sell = $2; next }
    /^    Slots:[[:space:]]*[0-9]+/ { slots = $2; next }
    END {
        flush()
        if (batch > 0) printf ";\n"
    }
    ' db/pre-re/item_db_usable.yml db/pre-re/item_db_equip.yml db/pre-re/item_db_etc.yml db/import/item_db.yml
} | MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl ragnarok
mkdir -p npc/custom
sed "s/__STORAGES__/$storages/g" /usr/local/share/bifrost/storage.txt > npc/custom/bifrost_storage.txt
grep -q 'bifrost_storage' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_storage.txt' >> npc/scripts_custom.conf
# The Skill Tree asks when its tabs open, and npc/custom/bifrost_skills.txt answers.
cp /usr/local/share/bifrost/skills.txt npc/custom/bifrost_skills.txt
grep -q 'bifrost_skills' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_skills.txt' >> npc/scripts_custom.conf
# Party members' live HP/SP vitals for the Bifrost client (npc/custom/bifrost_party.txt).
cp /usr/local/share/bifrost/party.txt npc/custom/bifrost_party.txt
grep -q 'bifrost_party' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_party.txt' >> npc/scripts_custom.conf
# Bifrost's declarative packs are generated by the host; they never contain executable host code.
if [[ -f /bifrost-world/npc.txt ]]; then
    grep -q '^npc: /bifrost-world/npc.txt' npc/scripts_custom.conf || echo 'npc: /bifrost-world/npc.txt' >> npc/scripts_custom.conf
fi
if [[ -f /bifrost-world/map_cache.dat ]]; then
    cp /bifrost-world/map_cache.dat db/import/map_cache.dat
    cp /bifrost-world/quest_db.yml db/import/quest_db.yml
    sed -i '/# BIFROST WORLD BEGIN/,/# BIFROST WORLD END/d' conf/maps_athena.conf
    echo '# BIFROST WORLD BEGIN' >> conf/maps_athena.conf
    cat /bifrost-world/maps.conf >> conf/maps_athena.conf
    echo '# BIFROST WORLD END' >> conf/maps_athena.conf
    while IFS= read -r world_map; do
        [[ -z "$world_map" ]] && continue
        grep -Eq "^${world_map}([[:space:]]|$)" db/map_index.txt || echo "$world_map" >> db/map_index.txt
    done < /bifrost-world/map_index.txt
fi
cp /usr/local/share/bifrost/hall.txt npc/custom/bifrost_hall.txt
grep -q 'bifrost_hall' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_hall.txt' >> npc/scripts_custom.conf
grep -q 'bifrost_world' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_world.txt' >> npc/scripts_custom.conf
grep -q 'bifrost_preferences' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_preferences.txt' >> npc/scripts_custom.conf
grep -q 'bifrost_adventure' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_adventure.txt' >> npc/scripts_custom.conf
# A server restart must not cost a party its Endless Tower week (npc/custom/bifrost_tower.txt).
cp /usr/local/share/bifrost/tower.txt npc/custom/bifrost_tower.txt
grep -q 'bifrost_tower' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_tower.txt' >> npc/scripts_custom.conf

# Spectator cameras (server/spectate.mjs): always loaded, and acting only for accounts marked as cameras.
cp /usr/local/share/bifrost/spectate.txt npc/custom/bifrost_spectate.txt
grep -q 'bifrost_spectate' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_spectate.txt' >> npc/scripts_custom.conf

# Battleground bots' supplies between matches (npc/custom/bifrost_bg_supplies.txt): always loaded, and acting only
# for characters the host marked as battleground bots.
cp /usr/local/share/bifrost/bg_supplies.txt npc/custom/bifrost_bg_supplies.txt
grep -q 'bifrost_bg_supplies' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_bg_supplies.txt' >> npc/scripts_custom.conf

# Modular Prontera NPCs & Progression systems. Controlled individually by Admin UI (conf/import/bifrost_npcs.conf)
# or globally via BIFROST_HELPERS=on. They are Bifrost's additions, so they are off unless the host asks for them.
sed -i -e '/^npc: npc.custom.warper.txt$/d' -e '/^npc: npc.custom.bifrost_warper_towns.txt$/d' \
    -e '/^npc: npc.custom.bifrost_helper.txt$/d' -e '/^npc: npc.custom.bifrost_supplies.txt$/d' \
    -e '/^npc: npc.custom.bifrost_cards.txt$/d' -e '/^npc: npc.custom.bifrost_gear.txt$/d' \
    -e '/^npc: npc.custom.bifrost_services.txt$/d' -e '/^npc: npc.custom.bifrost_progression.txt$/d' \
    -e '/^npc: npc.custom.bifrost_cashshop.txt$/d' -e '/^npc: npc.custom.bifrost_npc_control.txt$/d' \
    -e '/^npc: npc.custom.bifrost_battleground.txt$/d' -e '/^npc: npc.custom.bifrost_leveling.txt$/d' npc/scripts_custom.conf
rm -f npc/custom/bifrost_helper.txt npc/custom/bifrost_supplies.txt npc/custom/bifrost_cards.txt \
    npc/custom/bifrost_gear.txt npc/custom/bifrost_services.txt npc/custom/bifrost_progression.txt \
    npc/custom/bifrost_cashshop.txt npc/custom/bifrost_warper_towns.txt npc/custom/bifrost_npc_control.txt \
    npc/custom/bifrost_battleground.txt npc/custom/bifrost_leveling.txt

helpers="${BIFROST_HELPERS:-off}"
if [ -f conf/import/bifrost_helpers ]; then
    helpers="$(tr -d '\r\n' < conf/import/bifrost_helpers)"
fi
default_npc=0
case "${helpers,,}" in
    on | yes | true | 1) default_npc=1 ;;
esac

declare -A NPC=(
    [huntingBoard]=$default_npc [milestones]=$default_npc [mvpBounty]=$default_npc
    [cashBoutique]=$default_npc [jobMaster]=$default_npc
    [warper]=$default_npc [healer]=$default_npc [stylist]=$default_npc
    [cardRemover]=$default_npc [platinumSkills]=$default_npc [classSupplies]=$default_npc
    [consumablesShop]=$default_npc
    [trainer]=$default_npc [refineMaster]=$default_npc [itemSearch]=$default_npc
    [gearShops]=$default_npc [cardShops]=$default_npc [mvpCardShop]=$default_npc
    [bgRecruiter]=$default_npc [restedExp]=$default_npc [levelingGuide]=$default_npc
)
warper_mode="all"
# Whether Bifrost's battleground bots wait in the KVM queue, which the Battleground Recruiter mentions.
battleground_bots=0
# Whether filling battleground queues broadcast server-wide announcements.
battleground_announce=1

if [ -f conf/import/bifrost_npcs.conf ]; then
    while IFS='=' read -r k v; do
        k="$(printf '%s' "$k" | tr -d '\r[:space:]')"
        v="$(printf '%s' "$v" | tr -d '\r[:space:]')"
        [ -z "$k" ] && continue
        if [ "$k" = "warperMode" ]; then
            warper_mode="$v"
        elif [ "$k" = "battlegroundBots" ]; then
            battleground_bots="$v"
        elif [ "$k" = "battlegroundAnnounce" ]; then
            battleground_announce="$v"
        elif [ -n "${NPC[$k]+x}" ]; then
            NPC[$k]="$v"
        fi
    done < conf/import/bifrost_npcs.conf
fi

# Load every modular Bifrost NPC script unconditionally so BifrostNpcControl can enable or disable each one
# at run time from MariaDB (`bifrost_npc_state`) without restarting the game server.
# The pinned Warper ships Renewal Izlude coordinates; Bifrost always runs its Pre-Renewal map.
sed -i 's/^izlude,134,150,4/izlude,132,120,4/' npc/custom/warper.txt
# Bifrost's own: the Warper's travellers leave in the light the original client shows for a teleport
# (EF_TELEPORTATION2), as the towns-only Warper's do. A plain warp takes them out of sight, and others saw them
# blink out. Once only: a restarted container keeps the file it changed.
if ! grep -q 'specialeffect2 EF_TELEPORTATION2' npc/custom/warper.txt; then
    awk '/^[[:space:]]*warp getarg\(0\),getarg\(1,0\),getarg\(2,0\);/ { print "\tspecialeffect2 EF_TELEPORTATION2;" } { print }' \
        npc/custom/warper.txt > npc/custom/warper.txt.new && mv npc/custom/warper.txt.new npc/custom/warper.txt
fi
cp /usr/local/share/bifrost/adventure.txt npc/custom/bifrost_adventure.txt
cp /usr/local/share/bifrost/preferences.txt npc/custom/bifrost_preferences.txt
cp /usr/local/share/bifrost/world.txt npc/custom/bifrost_world.txt
cp /usr/local/share/bifrost/warper_towns.txt npc/custom/bifrost_warper_towns.txt
cp /usr/local/share/bifrost/helper.txt npc/custom/bifrost_helper.txt
cp /usr/local/share/bifrost/gear.txt npc/custom/bifrost_gear.txt
cp /usr/local/share/bifrost/battleground.txt npc/custom/bifrost_battleground.txt
cp /usr/local/share/bifrost/cashshop.txt npc/custom/bifrost_cashshop.txt
cp /usr/local/share/bifrost/supplies.txt npc/custom/bifrost_supplies.txt
cp /usr/local/share/bifrost/cards.txt npc/custom/bifrost_cards.txt
cp /usr/local/share/bifrost/services.txt npc/custom/bifrost_services.txt
cp /usr/local/share/bifrost/progression.txt npc/custom/bifrost_progression.txt
cp /usr/local/share/bifrost/npc_control.txt npc/custom/bifrost_npc_control.txt
cp /usr/local/share/bifrost/leveling.txt npc/custom/bifrost_leveling.txt
cat >> npc/scripts_custom.conf <<'EOF'
npc: npc/custom/warper.txt
npc: npc/custom/bifrost_warper_towns.txt
npc: npc/custom/bifrost_helper.txt
npc: npc/custom/bifrost_gear.txt
npc: npc/custom/bifrost_battleground.txt
npc: npc/custom/bifrost_cashshop.txt
npc: npc/custom/bifrost_supplies.txt
npc: npc/custom/bifrost_cards.txt
npc: npc/custom/bifrost_services.txt
npc: npc/custom/bifrost_progression.txt
npc: npc/custom/bifrost_leveling.txt
npc: npc/custom/bifrost_npc_control.txt
EOF

# Seed the live NPC state table from conf/import/bifrost_npcs.conf (or BIFROST_HELPERS). `_ready` is reset to 0
# until BifrostNpcControl's OnInit runs, so the admin backend knows whether live toggling is active.
{
    cat <<'SQL'
CREATE TABLE IF NOT EXISTS `bifrost_npc_state` (
  `key` VARCHAR(64) NOT NULL PRIMARY KEY,
  `value` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
TRUNCATE TABLE `bifrost_npc_state`;
INSERT INTO `bifrost_npc_state` (`key`, `value`) VALUES
SQL
    printf "  ('_version', '1'),\n"
    printf "  ('_ready', '0'),\n"
    printf "  ('warperMode', '%s'),\n" "$([ "$warper_mode" = "towns_only" ] && echo towns_only || echo all)"
    printf "  ('battlegroundBots', '%s'),\n" "$([ "$battleground_bots" = "1" ] && echo 1 || echo 0)"
    printf "  ('battlegroundAnnounce', '%s')" "$([ "$battleground_announce" = "0" ] && echo 0 || echo 1)"
    for key in "${!NPC[@]}"; do
        printf ",\n  ('%s', '%s')" "$key" "$([ "${NPC[$key]}" = "1" ] && echo 1 || echo 0)"
    done
    printf ";\n"
} | MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl ragnarok

# The item log. rAthena's table has no index by character or by time, so reading one character's lines or clearing the
# old ones meant reading all of it. A table without them is made anew, once and before anyone plays, with the lines that
# are still kept: MyISAM gives no space back for lines that are only deleted. It stays MyISAM, as rAthena made it, so
# that its INSERT DELAYED (LOG_QUERY in src/map/log.cpp) never makes the game wait for the disk. A failure here is no
# reason to keep everyone out of the game.
item_log_days=30
log_sql() { MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl --batch --skip-column-names ragnarok; }
prepare_item_log() {
    local indexed
    # The map server asks this table which characters are Bifrost's bots (patches/item-log.patch).
    indexed="$(log_sql <<'SQL'
CREATE TABLE IF NOT EXISTS bifrost_world_bots (account_id INT PRIMARY KEY);
SELECT COUNT(*) FROM information_schema.statistics
 WHERE table_schema = DATABASE() AND table_name = 'picklog' AND index_name = 'bifrost_time';
SQL
)" || return 1
    [ "$indexed" = 0 ] || return 0
    log_sql <<SQL
DROP TABLE IF EXISTS bifrost_picklog;
CREATE TABLE bifrost_picklog LIKE picklog;
ALTER TABLE bifrost_picklog ADD INDEX bifrost_owner (char_id, id), ADD INDEX bifrost_time (time);
INSERT INTO bifrost_picklog SELECT * FROM picklog WHERE type <> 'M' AND time >= NOW() - INTERVAL $item_log_days DAY;
RENAME TABLE picklog TO bifrost_picklog_old, bifrost_picklog TO picklog;
DROP TABLE bifrost_picklog_old;
SQL
}
prepare_item_log || echo "[Bifrost] The item log could not be prepared; the game starts without its history." >&2

# Lines older than item_log_days go, a few at a time: the table is locked while they do.
clear_item_log() {
    local gone=2000
    while [ "$gone" = 2000 ]; do
        gone="$(log_sql <<< "DELETE FROM picklog WHERE time < NOW() - INTERVAL $item_log_days DAY LIMIT 2000; SELECT ROW_COUNT();")" || return 0
        sleep 1
    done
}

children=()
login_server="" char_server="" map_server=""
stop_server() {
    if [ -n "$1" ]; then
        kill "$1" 2>/dev/null || true
        wait "$1" 2>/dev/null || true
    fi
}
# The servers stop one after another. The map server saves everyone online on its way out, by sending them to the
# character server (MapServer::finalize in src/map/map.cpp), and that server reads nothing more once it has been
# told to stop itself. Told all at once, everyone online lost what they had done since their last save. The map
# server ends only when the character server has read it all (patches/save-on-stop.patch).
cleanup() {
    trap '' INT TERM
    stop_server "$map_server"
    stop_server "$char_server"
    stop_server "$login_server"
}
trap cleanup EXIT
trap 'exit 0' INT TERM

for service in login char map; do
    "./$service-server" &
    children+=("$!")
    printf -v "${service}_server" '%s' "$!"
done

# Bifrost's own note, for whoever reads this log after starting the containers with `docker compose up`: that
# starts this game server alone, and the link to play comes from Bifrost's launcher. It is written once the map
# server has signed in to the character server (the same sign-in compose.yml's health check waits for), so it
# comes after rAthena's start-up lines rather than among them.
(
    until grep -q ' 0100007F:17E9 01 ' /proc/net/tcp 2>/dev/null; do sleep 2; done
    cat <<'EOF'
[Bifrost] The game server is ready. This container is only Bifrost's game server: it makes no link to play.
[Bifrost] Start Bifrost from its folder with start.cmd (Windows), ./start.sh (Linux, macOS) or npm start. It
[Bifrost] uses this server and prints the Play here and Friends links. While it runs, npm run invite shows them again.
EOF
) &

(
    while :; do
        clear_item_log
        sleep 3600
    done
) &

# Only the three servers end the container; the note and the clearing above are not waited for.
wait -n "${children[@]}"
