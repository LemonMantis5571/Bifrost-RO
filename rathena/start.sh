#!/usr/bin/env bash
set -euo pipefail

mkdir -p conf/import log
cat > conf/import/inter_conf.txt <<'EOF'
login_server_ip: db
ipban_db_ip: db
char_server_ip: db
map_server_ip: db
web_server_ip: db
log_db_ip: db
EOF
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
cat > conf/import/map_conf.txt <<'EOF'
char_ip: 127.0.0.1
map_ip: 127.0.0.1
EOF
# Every player reaches the servers from the bridge's one address. rAthena's flood guard takes five connections
# from one address within three seconds for an attack and then refuses that address for ten minutes, which
# shuts everyone out as soon as a few players (or the bot players, npm start -- --bots) sign in together. Each
# sign-in opens three connections (login, characters, map). The bridge itself only lets invite holders in.
cat > conf/import/packet_conf.txt <<'EOF'
ddos_interval: 1000
ddos_count: 5000
ddos_autoreset: 10000
EOF
# rAthena says its version in the chat of everyone who signs in; a build without Git history says "Cannot
# determine SVN/Git version.", which means nothing to a player and reads like an error.
cat > conf/import/battle_conf.txt <<'EOF'
display_version: no
EOF
if [ -f conf/import/bifrost_rates.txt ]; then
    cat conf/import/bifrost_rates.txt >> conf/import/battle_conf.txt
fi
# Players create their own account on the Bifrost sign-in screen (rAthena's "_M/_F" registration). Only
# holders of the host's invite can reach the login server, because the login port is bound to loopback and
# every browser connection needs the invite token. All players share the bridge's address, so the
# registration flood limit is raised from one account per ten seconds.
cat > conf/import/login_conf.txt <<'EOF'
new_account: yes
allowed_regs: 10
time_allowed: 10
EOF
if [ -f conf/import/bifrost_login.txt ]; then
    cat conf/import/bifrost_login.txt >> conf/import/login_conf.txt
fi
if [ -f conf/import/bifrost_motd.txt ]; then
    cp conf/import/bifrost_motd.txt conf/motd.txt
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
# A server restart must not cost a party its Endless Tower week (npc/custom/bifrost_tower.txt).
cp /usr/local/share/bifrost/tower.txt npc/custom/bifrost_tower.txt
grep -q 'bifrost_tower' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_tower.txt' >> npc/scripts_custom.conf

# Modular Prontera NPCs & Progression systems. Controlled individually by Admin UI (conf/import/bifrost_npcs.conf)
# or globally via BIFROST_HELPERS=on. They are Bifrost's additions, so they are off unless the host asks for them.
sed -i -e '/^npc: npc.custom.warper.txt$/d' -e '/^npc: npc.custom.bifrost_warper_towns.txt$/d' \
    -e '/^npc: npc.custom.bifrost_helper.txt$/d' -e '/^npc: npc.custom.bifrost_supplies.txt$/d' \
    -e '/^npc: npc.custom.bifrost_cards.txt$/d' -e '/^npc: npc.custom.bifrost_gear.txt$/d' \
    -e '/^npc: npc.custom.bifrost_services.txt$/d' -e '/^npc: npc.custom.bifrost_progression.txt$/d' \
    -e '/^npc: npc.custom.bifrost_cashshop.txt$/d' -e '/^npc: npc.custom.bifrost_npc_control.txt$/d' \
    -e '/^npc: npc.custom.bifrost_battleground.txt$/d' npc/scripts_custom.conf
rm -f npc/custom/bifrost_helper.txt npc/custom/bifrost_supplies.txt npc/custom/bifrost_cards.txt \
    npc/custom/bifrost_gear.txt npc/custom/bifrost_services.txt npc/custom/bifrost_progression.txt \
    npc/custom/bifrost_cashshop.txt npc/custom/bifrost_warper_towns.txt npc/custom/bifrost_npc_control.txt \
    npc/custom/bifrost_battleground.txt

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
    [bgRecruiter]=$default_npc
)
warper_mode="all"
# Whether Bifrost's battleground bots wait in the KVM queue, which the Battleground Recruiter mentions.
battleground_bots=0

if [ -f conf/import/bifrost_npcs.conf ]; then
    while IFS='=' read -r k v; do
        k="$(printf '%s' "$k" | tr -d '\r[:space:]')"
        v="$(printf '%s' "$v" | tr -d '\r[:space:]')"
        [ -z "$k" ] && continue
        if [ "$k" = "warperMode" ]; then
            warper_mode="$v"
        elif [ "$k" = "battlegroundBots" ]; then
            battleground_bots="$v"
        elif [ -n "${NPC[$k]+x}" ]; then
            NPC[$k]="$v"
        fi
    done < conf/import/bifrost_npcs.conf
fi

if [ "${NPC[warper]}" = "1" ]; then
    if [ "$warper_mode" = "towns_only" ]; then
        cp /usr/local/share/bifrost/warper_towns.txt npc/custom/bifrost_warper_towns.txt
        echo 'npc: npc/custom/bifrost_warper_towns.txt' >> npc/scripts_custom.conf
    else
        echo 'npc: npc/custom/warper.txt' >> npc/scripts_custom.conf
    fi
fi
if [ "${NPC[trainer]}" = "1" ]; then
    cp /usr/local/share/bifrost/helper.txt npc/custom/bifrost_helper.txt
    echo 'npc: npc/custom/bifrost_helper.txt' >> npc/scripts_custom.conf
fi
if [ "${NPC[gearShops]}" = "1" ]; then
    cp /usr/local/share/bifrost/gear.txt npc/custom/bifrost_gear.txt
    echo 'npc: npc/custom/bifrost_gear.txt' >> npc/scripts_custom.conf
fi
if [ "${NPC[bgRecruiter]}" = "1" ]; then
    cp /usr/local/share/bifrost/battleground.txt npc/custom/bifrost_battleground.txt
    echo 'npc: npc/custom/bifrost_battleground.txt' >> npc/scripts_custom.conf
fi
if [ "${NPC[cashBoutique]}" = "1" ]; then
    cp /usr/local/share/bifrost/cashshop.txt npc/custom/bifrost_cashshop.txt
    echo 'npc: npc/custom/bifrost_cashshop.txt' >> npc/scripts_custom.conf
fi

# Shared multi-NPC files: load file if any member is enabled, then disable unchecked sub-NPCs via OnInit.
disables=()
if [ "${NPC[classSupplies]}" = "1" ] || [ "${NPC[consumablesShop]}" = "1" ]; then
    cp /usr/local/share/bifrost/supplies.txt npc/custom/bifrost_supplies.txt
    echo 'npc: npc/custom/bifrost_supplies.txt' >> npc/scripts_custom.conf
    if [ "${NPC[classSupplies]}" != "1" ]; then
        disables+=("Adventurer Supplies" "Alchemist Supplies" "Archer Supplies" "Assassin Supplies" "Blacksmith Supplies" "Gunslinger Supplies" "Mage Supplies" "Ninja Supplies" "Priest Supplies")
    fi
    if [ "${NPC[consumablesShop]}" != "1" ]; then
        disables+=("Consumables & MVP Shop")
    fi
fi
if [ "${NPC[cardShops]}" = "1" ] || [ "${NPC[mvpCardShop]}" = "1" ]; then
    cp /usr/local/share/bifrost/cards.txt npc/custom/bifrost_cards.txt
    echo 'npc: npc/custom/bifrost_cards.txt' >> npc/scripts_custom.conf
    if [ "${NPC[cardShops]}" != "1" ]; then
        disables+=("Cards A-F" "Cards G-M" "Cards N-S" "Cards T-Z")
    fi
    if [ "${NPC[mvpCardShop]}" != "1" ]; then
        disables+=("MVP Cards")
    fi
fi
if [ "${NPC[healer]}" = "1" ] || [ "${NPC[refineMaster]}" = "1" ] || [ "${NPC[itemSearch]}" = "1" ] || [ "${NPC[cardRemover]}" = "1" ] || [ "${NPC[stylist]}" = "1" ] || [ "${NPC[platinumSkills]}" = "1" ]; then
    cp /usr/local/share/bifrost/services.txt npc/custom/bifrost_services.txt
    echo 'npc: npc/custom/bifrost_services.txt' >> npc/scripts_custom.conf
    [ "${NPC[healer]}" != "1" ] && disables+=("Healer & Buffer")
    [ "${NPC[refineMaster]}" != "1" ] && disables+=("Refine Master")
    [ "${NPC[itemSearch]}" != "1" ] && disables+=("Item Search")
    [ "${NPC[cardRemover]}" != "1" ] && disables+=("Card Remover")
    [ "${NPC[stylist]}" != "1" ] && disables+=("Stylist")
    [ "${NPC[platinumSkills]}" != "1" ] && disables+=("Platinum Skills")
fi
if [ "${NPC[huntingBoard]}" = "1" ] || [ "${NPC[milestones]}" = "1" ] || [ "${NPC[mvpBounty]}" = "1" ] || [ "${NPC[jobMaster]}" = "1" ]; then
    cp /usr/local/share/bifrost/progression.txt npc/custom/bifrost_progression.txt
    echo 'npc: npc/custom/bifrost_progression.txt' >> npc/scripts_custom.conf
    [ "${NPC[huntingBoard]}" != "1" ] && disables+=("Bounty Board")
    [ "${NPC[milestones]}" != "1" ] && disables+=("Milestone Manager")
    [ "${NPC[jobMaster]}" != "1" ] && disables+=("Job Master")
fi

{
    printf -- '-\tscript\tBifrostNpcControl\t-1,{\nOnInit:\n'
    printf -- '\t$BIFROST_NPC_MVPBOUNTY = %s;\n' "${NPC[mvpBounty]}"
    printf -- '\t$BIFROST_BG_BOTS = %s;\n' "$([ "$battleground_bots" = "1" ] && echo 1 || echo 0)"
    for npc_name in "${disables[@]}"; do
        printf -- '\tdisablenpc "%s";\n' "$npc_name"
    done
    printf -- '\tend;\n}\n'
} > npc/custom/bifrost_npc_control.txt
echo 'npc: npc/custom/bifrost_npc_control.txt' >> npc/scripts_custom.conf

children=()
cleanup() {
    if ((${#children[@]})); then
        kill "${children[@]}" 2>/dev/null || true
        wait "${children[@]}" 2>/dev/null || true
    fi
}
trap cleanup EXIT
trap 'exit 0' INT TERM

for service in login char map; do
    "./$service-server" &
    children+=("$!")
done
wait -n
