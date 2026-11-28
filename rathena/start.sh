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
cat > conf/import/map_conf.txt <<'EOF'
char_ip: 127.0.0.1
map_ip: 127.0.0.1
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
    ' db/pre-re/item_db_usable.yml db/pre-re/item_db_equip.yml db/pre-re/item_db_etc.yml
} | MYSQL_PWD=ragnarok mariadb --host=db --user=ragnarok --skip-ssl ragnarok
mkdir -p npc/custom
sed "s/__STORAGES__/$storages/g" /usr/local/share/bifrost/storage.txt > npc/custom/bifrost_storage.txt
grep -q 'bifrost_storage' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_storage.txt' >> npc/scripts_custom.conf
# The Skill Tree asks when its tabs open, and npc/custom/bifrost_skills.txt answers.
cp /usr/local/share/bifrost/skills.txt npc/custom/bifrost_skills.txt
grep -q 'bifrost_skills' npc/scripts_custom.conf || echo 'npc: npc/custom/bifrost_skills.txt' >> npc/scripts_custom.conf

# Helpers for trying the game out: the Trainer in Prontera (the highest levels, any job, every skill, Zeny;
# npc/custom/bifrost_helper.txt), the supply sellers beside it (what each kind of job uses up;
# npc/custom/bifrost_supplies.txt) and rAthena's own Warper, who stands in every town and sends a player
# to any town, field or dungeon. They are there unless the host switches them off with BIFROST_HELPERS=off.
# The container keeps its files from one start to the next, so their lines are taken out first.
sed -i -e '/^npc: npc.custom.warper.txt$/d' -e '/^npc: npc.custom.bifrost_helper.txt$/d' \
    -e '/^npc: npc.custom.bifrost_supplies.txt$/d' -e '/^npc: npc.custom.bifrost_cards.txt$/d' \
    -e '/^npc: npc.custom.bifrost_gear.txt$/d' -e '/^npc: npc.custom.bifrost_services.txt$/d' npc/scripts_custom.conf
helpers="${BIFROST_HELPERS:-on}"
if [ -f conf/import/bifrost_helpers ]; then
    helpers="$(tr -d '\r\n' < conf/import/bifrost_helpers)"
fi
case "${helpers,,}" in
    off | no | false | 0) rm -f npc/custom/bifrost_helper.txt npc/custom/bifrost_supplies.txt npc/custom/bifrost_cards.txt npc/custom/bifrost_gear.txt npc/custom/bifrost_services.txt ;;
    *)
        cp /usr/local/share/bifrost/helper.txt npc/custom/bifrost_helper.txt
        cp /usr/local/share/bifrost/supplies.txt npc/custom/bifrost_supplies.txt
        cp /usr/local/share/bifrost/cards.txt npc/custom/bifrost_cards.txt
        cp /usr/local/share/bifrost/gear.txt npc/custom/bifrost_gear.txt
        cp /usr/local/share/bifrost/services.txt npc/custom/bifrost_services.txt
        echo 'npc: npc/custom/warper.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_helper.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_supplies.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_cards.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_gear.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_services.txt' >> npc/scripts_custom.conf
        ;;
esac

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
