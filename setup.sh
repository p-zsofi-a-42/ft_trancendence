#!/bin/bash
set -e

SETUP_FLAG=".setup-complete"
SKIP_IF_SETUP=0

case "${1:-}" in
	"") ;;
	--if-needed) SKIP_IF_SETUP=1 ;;
	*)
		echo "Usage: $0 [--if-needed]" >&2
		exit 2
		;;
esac

if [ -e "$SETUP_FLAG" ]; then
	if [ "$SKIP_IF_SETUP" -eq 1 ]; then
		printf '\033[0;33mSetup already completed; skipping setup.\033[0m\n'
		exit 0
	fi

	read -r -p $'\033[0;33mSetup already exists. Overwrite configuration and reset the Compose environment? \033[0;31mThis permanently deletes database, avatar, and dependency volumes and may invalidate sessions or OAuth tokens.\033[0m\033[0;33m [y/N] \033[0m' confirm
	case "$confirm" in
		[yY]|[yY][eE][sS]) rm -f "$SETUP_FLAG" ;;
		*)
			printf '\033[0;33mSetup unchanged.\033[0m\n'
			exit 0
			;;
	esac
fi

ENV_EXAMPLE_ROOT="./.env.example"
ENV_EXAMPLE_WEB="./web/.env.example"
SECRET_DIR="./secrets"

SECRET_USER="$SECRET_DIR/db_user.txt"
SECRET_PASS="$SECRET_DIR/db_pass.txt"
SECRET_NAME="$SECRET_DIR/db_name.txt"

cred_check() {
	local secret_type=$1
	local file_name="$SECRET_DIR/db_$(echo $secret_type | cut -c1-4).txt"

	if [ "$(cat "$file_name")" = "Remove_this_line_and_enter_the_Database_$secret_type" ]; then
		echo -e "\033[0;31mChange the $secret_type in $file_name!\033[0m"
		exit 1
	fi
}

echo -e "\e[1mPostgress Credentials\e[0m"
echo "Keep input empty to use default value from the secrets directory"

read -p "Enter Username: " db_user
if [ -z "${db_user}" ]; then
	cred_check 'username'
	echo -e "Using $SECRET_USER as input\n"
	db_user="$(cat $SECRET_USER)"
fi

read -p "Enter Password: " db_pass
if [ -z "${db_pass}" ]; then
	cred_check 'password'
	echo -e "Using $SECRET_PASS as input\n"
	db_pass="$(cat $SECRET_PASS)"
fi

read -p "Enter Database name: " db_name
if [ -z "${db_name}" ]; then
	cred_check 'name'
	echo -e "Using $SECRET_NAME as input\n"
	db_name="$(cat $SECRET_NAME)"
fi

cp "$ENV_EXAMPLE_ROOT" .env
cp "$ENV_EXAMPLE_WEB" web/.env

sed -i "s/your_database_user_here/${db_user}/" ".env"
sed -i "s/your_database_password_here/${db_pass}/" ".env"
sed -i "s/your_database_name_here/${db_name}/" ".env"

SESSION_KEY=$(openssl rand -hex 16)
sed -i "s/your_session_password_here/${SESSION_KEY}/" ".env"
sed -i "s/your_session_password_here/${SESSION_KEY}/" "web/.env"

TOKEN_KEY=$(openssl rand -hex 16)
sed -i "s/your_token_secret_here/${TOKEN_KEY}/" ".env"
sed -i "s/your_token_secret_here/${TOKEN_KEY}/" "web/.env"

REDIS_KEY=$(openssl rand -hex 16)
sed -i "s/your_redis_password_here/${REDIS_KEY}/" ".env"

# Reset volumes for default, dev, and test services.
docker compose --profile dev --profile test down --volumes --remove-orphans
make clean-cache # throwing away possibly outdated node dependencies
docker compose --profile dev build web-dev user-dev game-dev

make init-db
touch "$SETUP_FLAG"
