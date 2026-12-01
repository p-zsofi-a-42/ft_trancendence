#!/usr/bin/env bash
# Smoke test for registration, friends, blocking and chats, end-to-end through the web BFF
# (register three users -> search -> friend request -> accept -> chat with an idempotent send
#  -> unread count -> read -> a stranger cannot read -> block stops the chat -> unblock -> delete accounts).
#
# Usage: ./tests/social/social_smoke_test.sh
# Env:   BASE_URL (default http://localhost:3000)
# It creates three throwaway users (two friends and a stranger) and deletes all of them at the end.
set -uo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
RUN="social-smoke-$(date +%s)"
PASSWORD="$(head -c 18 /dev/urandom | base64)"
JAR_A="$(mktemp)"
JAR_B="$(mktemp)"
JAR_C="$(mktemp)"
NO_JAR="$(mktemp)"

PASS=0
FAIL=0
STATUS=""
BODY=""

# call <cookie-jar> <method> <path> [json-body]
# Sets BODY and STATUS for the response.
call() {
  local jar="$1" method="$2" path="$3" body="${4:-}"
  local response
  response=$(curl -s -b "$jar" -c "$jar" -w '\n%{http_code}' \
    -X "$method" "$BASE_URL$path" \
    -H 'Content-Type: application/json' \
    -d "$body")
  STATUS="${response##*$'\n'}"
  BODY="${response%$'\n'*}"
}

# check <label> <expected-status>
check() {
  local label="$1" expected="$2"
  if [[ "$STATUS" == "$expected" ]]; then
    echo "PASS: $label ($STATUS)"
    PASS=$((PASS + 1))
  else
    echo "FAIL: $label (expected $expected, got $STATUS)"
    FAIL=$((FAIL + 1))
  fi
}

# expect <label> <expected> <actual>
expect() {
  if [[ "$3" == "$2" ]]; then
    echo "PASS: $1"
    PASS=$((PASS + 1))
  else
    echo "FAIL: $1 (expected '$2', got '$3')"
    FAIL=$((FAIL + 1))
  fi
}

abort() {
  echo "FAIL: $1"
  exit 1
}

delete_account() {
  call "$1" DELETE /api/auth/account "$(jq -cn --arg p "$PASSWORD" '{password: $p}')"
}

cleanup() {
  for jar in "$JAR_A" "$JAR_B" "$JAR_C"; do
    delete_account "$jar" >/dev/null 2>&1
    rm -f "$jar"
  done
  rm -f "$NO_JAR"
}
trap cleanup EXIT

register_and_login() {
  local jar="$1" name="$2"
  call "$jar" POST /api/auth/register "$(jq -cn --arg n "$name" --arg e "$name@mail.com" --arg p "$PASSWORD" '{name: $n, email: $e, password: $p}')"
  check "register $name" 200
  call "$jar" POST /api/auth/login "$(jq -cn --arg l "$name" --arg p "$PASSWORD" '{login: $l, password: $p}')"
  check "login $name" 200
}

echo "== Social smoke test against $BASE_URL =="

A="${RUN}-a"; B="${RUN}-b"; C="${RUN}-c"
register_and_login "$JAR_A" "$A"
register_and_login "$JAR_B" "$B"
register_and_login "$JAR_C" "$C"

call "$JAR_A" GET /api/auth/profile
ID_A="$(jq -r '.id' <<<"$BODY")"
call "$JAR_B" GET /api/auth/profile
ID_B="$(jq -r '.id' <<<"$BODY")"
[[ "$ID_A" =~ ^[0-9]+$ && "$ID_B" =~ ^[0-9]+$ ]] || abort "could not read the ids of the test users"

# 1. The social routes need a session
call "$NO_JAR" GET /api/friends
check "friends need a session" 401
call "$NO_JAR" GET /api/chats
check "chats need a session" 401

# 2. Search finds the other user, with no friendship yet
call "$JAR_A" POST /api/auth/search "$(jq -cn --arg q "$B" '{query: $q}')"
check "search" 200
expect "search shows no friendship yet" "none" "$(jq -r --arg id "$ID_B" '.[] | select(.id == $id) | .friendship' <<<"$BODY")"

# 3. Friend request: outgoing for A, incoming for B
call "$JAR_A" POST /api/friends/add "$(jq -cn --arg id "$ID_B" '{id: $id}')"
check "send friend request" 200
expect "request is outgoing" "outgoing" "$(jq -r '.friendship' <<<"$BODY")"
call "$JAR_B" GET /api/friends
expect "B sees an incoming request" "incoming" "$(jq -r --arg id "$ID_A" '.[] | select(.id == $id) | .friendship' <<<"$BODY")"
call "$JAR_A" POST /api/friends/add "$(jq -cn --arg id "$ID_A" '{id: $id}')"
check "cannot add yourself" 400

# 4. A chat needs a friendship
call "$JAR_A" POST /api/chats "$(jq -cn --arg id "$ID_B" '{id: $id}')"
check "no chat before the request is accepted" 403

# 5. Accept; both users are friends
call "$JAR_A" POST /api/friends/accept "$(jq -cn --arg id "$ID_B" '{id: $id}')"
check "sender cannot accept their own request" 404
call "$JAR_B" POST /api/friends/accept "$(jq -cn --arg id "$ID_A" '{id: $id}')"
check "accept friend request" 200
call "$JAR_A" GET /api/friends/accepted
expect "A lists B as a friend" "$ID_B" "$(jq -r --arg id "$ID_B" '.[] | select(.id == $id) | .id' <<<"$BODY")"

# 5b. The stranger cannot start a chat with A either
call "$JAR_C" POST /api/chats "$(jq -cn --arg id "$ID_A" '{id: $id}')"
check "stranger cannot start a chat" 403

# 6. Chat: both users get the same conversation
call "$JAR_A" POST /api/chats "$(jq -cn --arg id "$ID_B" '{id: $id}')"
check "start chat" 200
CHAT="$(jq -r '.id' <<<"$BODY")"
call "$JAR_B" POST /api/chats "$(jq -cn --arg id "$ID_A" '{id: $id}')"
expect "B gets the same conversation" "$CHAT" "$(jq -r '.id' <<<"$BODY")"

# 7. Sending: a retry with the same client id does not duplicate the message
CLIENT_ID="$(cat /proc/sys/kernel/random/uuid)"
call "$JAR_A" POST "/api/chats/$CHAT/messages" "$(jq -cn --arg c "$CLIENT_ID" '{body: "hello from A", client_id: $c}')"
check "send message" 200
MSG="$(jq -r '.id' <<<"$BODY")"
call "$JAR_A" POST "/api/chats/$CHAT/messages" "$(jq -cn --arg c "$CLIENT_ID" '{body: "hello from A", client_id: $c}')"
expect "retry returns the same message" "$MSG" "$(jq -r '.id' <<<"$BODY")"
call "$JAR_A" POST "/api/chats/$CHAT/messages" '{"body": "   "}'
check "blank message rejected" 400

# 8. B sees one unread message, reads it, and the count drops
call "$JAR_B" GET /api/chats
expect "B has one unread message" "1" "$(jq -r --arg id "$CHAT" '.[] | select(.id == $id) | .unread_count' <<<"$BODY")"
call "$JAR_B" GET "/api/chats/$CHAT/messages"
check "B reads the history" 200
expect "history has exactly one message" "1" "$(jq -r 'length' <<<"$BODY")"
call "$JAR_B" POST "/api/chats/$CHAT/read" "$(jq -cn --arg m "$MSG" '{last_message_id: $m}')"
check "B marks the message as read" 200
call "$JAR_B" GET /api/chats
expect "B has no unread messages left" "0" "$(jq -r --arg id "$CHAT" '.[] | select(.id == $id) | .unread_count' <<<"$BODY")"

# 9. The stranger cannot read or write in the chat
call "$JAR_C" GET "/api/chats/$CHAT/messages"
check "stranger cannot read the chat" 404
call "$JAR_C" POST "/api/chats/$CHAT/messages" '{"body": "let me in"}'
check "stranger cannot write in the chat" 404
call "$JAR_C" POST "/api/chats/$CHAT/ws-ticket"
check "stranger gets no live-chat ticket" 404
call "$JAR_C" POST "/api/chats/abc/ws-ticket"
check "malformed chat id gets no ticket" 400

# 10. Members get tickets for the live connections
call "$JAR_A" POST "/api/chats/$CHAT/ws-ticket"
check "member gets a chat ticket" 200
call "$JAR_A" POST /api/presence/ws-ticket
check "presence ticket" 200

# 11. Blocking ends the friendship and the chat
call "$JAR_B" POST /api/blocks/block "$(jq -cn --arg id "$ID_A" '{id: $id}')"
check "block" 200
call "$JAR_A" POST "/api/chats/$CHAT/messages" '{"body": "are you there?"}'
check "blocked user cannot write" 403
call "$JAR_A" GET /api/friends
expect "A no longer lists B" "" "$(jq -r --arg id "$ID_B" '.[] | select(.id == $id) | .id' <<<"$BODY")"
call "$JAR_B" GET /api/blocks
expect "B lists A as blocked" "$ID_A" "$(jq -r --arg id "$ID_A" '.[] | select(.id == $id) | .id' <<<"$BODY")"
call "$JAR_A" POST /api/friends/add "$(jq -cn --arg id "$ID_B" '{id: $id}')"
check "blocked user cannot send a request" 403

# 12. Unblocking does not restore the friendship
call "$JAR_B" POST /api/blocks/unblock "$(jq -cn --arg id "$ID_A" '{id: $id}')"
check "unblock" 200
call "$JAR_A" GET /api/friends
expect "friendship stays ended" "" "$(jq -r --arg id "$ID_B" '.[] | select(.id == $id) | .id' <<<"$BODY")"

# 13. Deleting an account ends its session (the remaining users are removed by the cleanup trap)
delete_account "$JAR_C"
check "delete stranger account" 200
call "$JAR_C" GET /api/auth/profile
check "session ends with the account" 401

echo "== $PASS passed, $FAIL failed =="
[[ "$FAIL" -eq 0 ]]
