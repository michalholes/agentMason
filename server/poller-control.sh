#!/bin/sh
set -eu
umask 077

ROOT=/workspace/agentmason-am020
PRIVATE="$ROOT/private"
PID_FILE="$PRIVATE/telegram-poller.pid"
LOCK_FILE="$PRIVATE/telegram-poller.lock"

case "${1:-}" in
  start)
    test -r "$PRIVATE/config.json"
    test -r "$PRIVATE/telegram.token"
    : >> "$LOCK_FILE"
    chmod 600 "$LOCK_FILE"
    exec flock --no-fork --nonblock "$LOCK_FILE" /bin/sh -c '
      set -eu
      pid_file=$1
      token_file=$2
      daemon=$3
      config=$4
      state=$5
      printf "%s\n" "$$" > "$pid_file"
      chmod 600 "$pid_file"
      exec env AM_TELEGRAM_BOT_TOKEN_FILE="$token_file" AM_TELEGRAM_BOT_PID_FILE="$pid_file" node "$daemon" "$config" "$state"
    ' am020-poller "$PID_FILE" "$PRIVATE/telegram.token" "$ROOT/current/server/daemon.mjs" "$PRIVATE/config.json" "$PRIVATE/state.json"
    ;;
  stop)
    if [ -r "$PID_FILE" ]; then
      pid=$(cat "$PID_FILE")
      case "$pid" in ''|*[!0-9]*) exit 0;; esac
      [ -r "/proc/$pid/cmdline" ] || exit 0
      command_line=$(tr '\000' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)
      case "$command_line" in *"/server/daemon.mjs"*) ;; *) exit 0;; esac
      kill -TERM "$pid" 2>/dev/null || true
      attempt=0
      while [ -r "/proc/$pid/cmdline" ]; do
        command_line=$(tr '\000' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)
        case "$command_line" in *"/server/daemon.mjs"*) ;; *) break;; esac
        attempt=$((attempt+1))
        [ "$attempt" -lt 40 ] || exit 1
        sleep 1
      done
    fi
    ;;
  *)
    exit 2
    ;;
esac
