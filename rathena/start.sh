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
