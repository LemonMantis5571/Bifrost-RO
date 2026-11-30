#!/usr/bin/env bash
# Start Bifrost from a Linux terminal, forwarding any options to the Node launcher.
set -euo pipefail

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$project_root"

if ! command -v node >/dev/null 2>&1; then
    echo "Bifrost needs Node.js 22.12 or newer. Install Node.js and try ./start.sh again." >&2
    exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
    echo "Bifrost needs npm. Install npm for your Node.js version and try ./start.sh again." >&2
    exit 1
fi

# A user added to the docker group keeps the old group list until they sign in again. When Docker refuses this
# session but the account is already in the group, run again under that group instead of asking for a new login.
# The options travel in a file and the path in the environment, so the command given to the group's shell stays
# fixed text that bash, zsh and fish all read the same way.
docker_refused() {
    command -v docker >/dev/null 2>&1 || return 1
    local error
    error="$(docker info 2>&1 >/dev/null)" && return 1
    [[ "${error,,}" == *"permission denied"* ]]
}
in_docker_group_but_not_session() {
    local members
    members="$(getent group docker | cut -d: -f4)" || return 1
    [[ ",$members," == *",$(id -un),"* && " $(id -nG) " != *" docker "* ]]
}
if [[ -z "${BIFROST_REGROUPED:-}" ]] && docker_refused && in_docker_group_but_not_session; then
    echo "Docker refused this session, but $(id -un) is in the docker group; continuing under that group." >&2
    BIFROST_REGROUPED="$(mktemp)"
    export BIFROST_REGROUPED BIFROST_START_SH="$project_root/start.sh"
    if (($#)); then printf '%s\0' "$@" > "$BIFROST_REGROUPED"; fi
    stdin=/dev/null
    if [[ -t 0 ]]; then stdin=/dev/tty; fi
    if command -v sg >/dev/null 2>&1; then
        exec sg docker -c "exec \"\$BIFROST_START_SH\" <$stdin"
    fi
    exec newgrp docker <<<"exec \"\$BIFROST_START_SH\" <$stdin"
fi
if [[ -n "${BIFROST_REGROUPED:-}" && -f "$BIFROST_REGROUPED" ]]; then
    mapfile -d '' -t forwarded < "$BIFROST_REGROUPED"
    rm -f "$BIFROST_REGROUPED"
    set -- "${forwarded[@]}"
fi

exec npm start -- "$@"
