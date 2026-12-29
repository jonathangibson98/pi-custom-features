#!/bin/bash
# Mobile Files, Samba, the web terminal and SSH. Started and watched by the Hub (hub.py).
# Same steps as the old "Mobile Files & Samba" add-on; settings come from the Hub's own options.
set -u
OPTS=/data/effective.json
log() { echo "$*"; }
opt() { jq -r --arg k "$1" '.[$k] // "" | tostring' "$OPTS"; }
on() { [ "$(jq -r --arg k "$1" '.[$k] // true | tostring' "$OPTS")" = "true" ]; }

export ADMIN_USER="$(opt admin_user)"; [ -n "$ADMIN_USER" ] || ADMIN_USER=admin
export ADMIN_PASSWORD="$(opt admin_password)"
export PUID="$(opt puid)"; [ -n "$PUID" ] || PUID=0
export PGID="$(opt pgid)"; [ -n "$PGID" ] || PGID=0
export SAMBA_ENABLED=0
on samba_enabled && SAMBA_ENABLED=1
export PORT=8081 MF_ADDON=1

ROOT_PATH="$(opt root_path)"
case "$ROOT_PATH" in /*) ;; *) log "root_path must start with '/', using '/'"; ROOT_PATH=/ ;; esac
export DATA_DIR="$ROOT_PATH"
export TRASH_DIR="$(opt trash_path)"
export HIDE_WEB_JSON="$(jq -c '.hide_from_web // []' "$OPTS")"
export HIDE_SAMBA_JSON="$(jq -c '.hide_from_samba // []' "$OPTS")"
log "Root folder: ${DATA_DIR}, trash: ${TRASH_DIR:-off}"

# Its own settings live in /data/mf (Samba users, shares, favourites)
export CONFIG_DIR=/data/mf
mkdir -p /data/mf /data/samba-db /var/log/samba /run/samba
rm -rf /var/lib/samba; ln -sfn /data/samba-db /var/lib/samba; mkdir -p /var/lib/samba/private

# The old add-on saw Home Assistant's config at /config
[ -e /config ] || ln -s /homeassistant /config 2>/dev/null || true

if [ "$SAMBA_ENABLED" = "1" ]; then
  getent group files >/dev/null || groupadd -o -g "$PGID" files
  id files >/dev/null 2>&1 || useradd -o -M -N -u "$PUID" -g files -s /sbin/nologin files
fi

log "Restoring config..."
python3 /app/mf/app/main.py restore

TERMINAL_ON=0
on terminal_enabled && TERMINAL_ON=1
export TERMINAL_ENABLED="$TERMINAL_ON"

{ echo "export SUPERVISOR_TOKEN=\"${SUPERVISOR_TOKEN:-}\""; echo 'export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"'; } > /etc/profile.d/homeassistant.sh
mkdir -p /etc/zsh; cp /etc/profile.d/homeassistant.sh /etc/zsh/zshenv
cp /app/mf/terminal/tmux.conf /root/.tmux.conf; cp /app/mf/terminal/zshrc /root/.zshrc
touch /data/.zsh_history; chmod 600 /data/.zsh_history
for d in config share media backup ssl addons addon_configs; do
  [ -e "/root/$d" ] || ln -s "/$d" "/root/$d" 2>/dev/null || true
done
touch /data/.gitconfig; ln -sfn /data/.gitconfig /root/.gitconfig

if [ "$(jq -r '(.packages // []) | length' "$OPTS")" != "0" ]; then
  if apk update >/dev/null 2>&1; then
    for pkg in $(jq -r '.packages[]' "$OPTS"); do apk add --no-cache "$pkg" >/dev/null 2>&1 || log "Could not install package ${pkg}"; done
  else log "Could not update package lists, skipping custom packages"; fi
fi
jq -r '(.init_commands // [])[]' "$OPTS" | while IFS= read -r c; do
  [ -n "$c" ] || continue; log "Init command: $c"; bash -c "$c" || log "Init command failed: $c"
done

PIDS=""
SSH_USER="$(opt ssh_username | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9_-')"; [ -n "$SSH_USER" ] || SSH_USER=root
SSH_PW="$(opt ssh_password)"
SSH_KEYS="$(jq -r '.ssh_authorized_keys // [] | .[]' "$OPTS")"
if [ -z "$SSH_PW" ] && [ -z "$SSH_KEYS" ]; then
  log "SSH off (set ssh_password or ssh_authorized_keys to turn it on)"
else
  cp /app/mf/terminal/sshd_config /etc/ssh/sshd_config
  [ -f /data/ssh_host_rsa_key ] || ssh-keygen -q -t rsa -b 3072 -f /data/ssh_host_rsa_key -N ""
  [ -f /data/ssh_host_ed25519_key ] || ssh-keygen -q -t ed25519 -f /data/ssh_host_ed25519_key -N ""
  printf '%s\n' "$SSH_KEYS" > /data/ssh_authorized_keys; chmod 600 /data/ssh_authorized_keys
  if [ "$SSH_USER" != "root" ]; then
    if id "$SSH_USER" >/dev/null 2>&1; then
      usermod -o -u 0 -g 0 -d /root -s /bin/zsh "$SSH_USER" 2>/dev/null || log "Could not set up the existing user ${SSH_USER} for SSH"
    else
      useradd -o -u 0 -g 0 -d /root -s /bin/zsh -M "$SSH_USER" 2>/dev/null || log "Could not create the SSH user ${SSH_USER}"
    fi
  fi
  sed -i "s/^AllowUsers .*//" /etc/ssh/sshd_config; echo "AllowUsers ${SSH_USER}" >> /etc/ssh/sshd_config
  sed -i "s/^Port .*/Port 22/" /etc/ssh/sshd_config
  if [ -n "$SSH_PW" ]; then
    echo "${SSH_USER}:${SSH_PW}" | chpasswd 2>/dev/null || log "Could not set the SSH password"
    sed -i 's/^PasswordAuthentication .*/PasswordAuthentication yes/' /etc/ssh/sshd_config
    log "SSH password login is on. Keys are safer."
  elif [ "$SSH_USER" = "root" ]; then passwd -l root >/dev/null 2>&1 || true; fi
  on [ "$(opt ssh_sftp)" = "true" ] && sed -i '/Subsystem sftp/s/^#//' /etc/ssh/sshd_config
  [ "$(opt ssh_allow_tcp_forwarding)" = "true" ] && sed -i 's/^AllowTcpForwarding .*/AllowTcpForwarding yes/' /etc/ssh/sshd_config
  mkdir -p /run/sshd; /usr/sbin/sshd -D -e & PIDS="$PIDS $!"
  log "SSH is on for '${SSH_USER}'. Set a port for 22 in the add-on's Network section to reach it from other devices."
fi

if [ "$TERMINAL_ON" = "1" ]; then
  ( cd /root && exec ttyd -i 127.0.0.1 -p 7681 -b /terminal --writable -t fontSize=15 tmux -u new -A -s homeassistant zsh -l ) & PIDS="$PIDS $!"
  log "Web terminal ready"
fi
if [ "$SAMBA_ENABLED" = "1" ]; then
  nmbd --foreground --no-process-group & PIDS="$PIDS $!"
  smbd --foreground --no-process-group & PIDS="$PIDS $!"
  log "Samba on. Set ports 445 and 139 in the Network section to reach it from other devices."
fi

term() { kill $PIDS $WEB 2>/dev/null || true; }
trap term TERM INT
gunicorn --bind "127.0.0.1:8081" --workers 1 --threads 8 --timeout 3600 --chdir /app/mf/app main:app & WEB=$!
nginx -c /app/mf/terminal/nginx.conf -g 'daemon off;' & PIDS="$PIDS $!"
wait -n $PIDS $WEB
term; wait
