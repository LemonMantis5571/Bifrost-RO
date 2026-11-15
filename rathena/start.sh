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
EOF
cat > conf/import/map_conf.txt <<'EOF'
char_ip: 127.0.0.1
map_ip: 127.0.0.1
EOF
# Players create their own account on the Bifrost sign-in screen (rAthena's "_M/_F" registration). Only
# holders of the host's invite can reach the login server, because the login port is bound to loopback and
# every browser connection needs the invite token. All players share the bridge's address, so the
# registration flood limit is raised from one account per ten seconds.
cat > conf/import/login_conf.txt <<'EOF'
new_account: yes
allowed_regs: 10
time_allowed: 10
EOF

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
    -e '/^npc: npc.custom.bifrost_supplies.txt$/d' npc/scripts_custom.conf
helpers="${BIFROST_HELPERS:-on}"
case "${helpers,,}" in
    off | no | false | 0) rm -f npc/custom/bifrost_helper.txt npc/custom/bifrost_supplies.txt ;;
    *)
        cp /usr/local/share/bifrost/helper.txt npc/custom/bifrost_helper.txt
        cp /usr/local/share/bifrost/supplies.txt npc/custom/bifrost_supplies.txt
        echo 'npc: npc/custom/warper.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_helper.txt' >> npc/scripts_custom.conf
        echo 'npc: npc/custom/bifrost_supplies.txt' >> npc/scripts_custom.conf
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
