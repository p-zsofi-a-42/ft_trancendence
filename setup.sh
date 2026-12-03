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

SECRET_DB_USER="$SECRET_DIR/db_user.txt"
SECRET_DB_PASS="$SECRET_DIR/db_pass.txt"
SECRET_DB_NAME="$SECRET_DIR/db_name.txt"
SECRET_ADMIN_NAME="$SECRET_DIR/admin_name.txt"
SECRET_ADMIN_MAIL="$SECRET_DIR/admin_mail.txt"
SECRET_ADMIN_PASS="$SECRET_DIR/admin_pass.txt"

cred_check() {
	local secret_type=$1
	local file_name="$SECRET_DIR/$secret_type.txt"

	if [ "$(cat "$file_name")" = "Remove_this_line_and_enter_the_$secret_type" ]; then
		echo -e "\033[0;31mChange the $secret_type in $file_name!\033[0m"
		exit 1
	fi
}

echo -e "\e[1mPostgress Credentials\e[0m"
echo "Keep input empty to use default value from the secrets directory"

read -p "Enter Database username: " db_user
if [ -z "${db_user}" ]; then
	cred_check 'db_user'
	echo -e "Using $SECRET_DB_USER as input\n"
	db_user="$(cat $SECRET_DB_USER)"
fi

read -p "Enter Database password: " db_pass
if [ -z "${db_pass}" ]; then
	cred_check 'db_pass'
	echo -e "Using $SECRET_DB_PASS as input\n"
	db_pass="$(cat $SECRET_DB_PASS)"
fi

read -p "Enter Database name: " db_name
if [ -z "${db_name}" ]; then
	cred_check 'db_name'
	echo -e "Using $SECRET_DB_NAME as input\n"
	db_name="$(cat $SECRET_DB_NAME)"
fi

echo -e "\e[1mAdmin Credentials\e[0m"
echo "Keep input empty to use default value from the secrets directory"

read -p "Enter Admin name: " admin_name
if [ -z "${admin_name}" ]; then
	cred_check 'admin_name'
	echo -e "Using $SECRET_ADMIN_NAME as input\n"
	admin_name="$(cat $SECRET_ADMIN_NAME)"
fi

read -p "Enter Admin email: " admin_mail
if [ -z "${admin_mail}" ]; then
	cred_check 'admin_mail'
	echo -e "Using $SECRET_ADMIN_MAIL as input\n"
	admin_mail="$(cat $SECRET_ADMIN_MAIL)"
fi

read -p "Enter Admin password: " admin_pass
if [ -z "${admin_pass}" ]; then
	cred_check 'admin_pass'
	echo -e "Using $SECRET_ADMIN_PASS as input\n"
	admin_pass="$(cat $SECRET_ADMIN_PASS)"
fi

cp "$ENV_EXAMPLE_ROOT" .env
cp "$ENV_EXAMPLE_WEB" web/.env

sed -i "s/your_db_user_here/${db_user}/" ".env"
sed -i "s/your_db_pass_here/${db_pass}/" ".env"
sed -i "s/your_db_name_here/${db_name}/" ".env"
sed -i "s/your_admin_name_here/${admin_name}/" ".env"
sed -i "s/your_admin_mail_here/${admin_mail}/" ".env"
sed -i "s/your_admin_pass_here/${admin_pass}/" ".env"

SESSION_KEY=$(openssl rand -hex 20)
sed -i "s/your_session_password_here/${SESSION_KEY}/" ".env"
sed -i "s/your_session_password_here/${SESSION_KEY}/" "web/.env"

TOKEN_KEY=$(openssl rand -hex 20)
sed -i "s/your_token_secret_here/${TOKEN_KEY}/" ".env"
sed -i "s/your_token_secret_here/${TOKEN_KEY}/" "web/.env"

USER_TOKEN_KEY=$(openssl rand -hex 20)
sed -i "s/your_user_token_secret_here/${USER_TOKEN_KEY}/" ".env"
sed -i "s/your_user_token_secret_here/${USER_TOKEN_KEY}/" "web/.env"
GAME_TOKEN_KEY=$(openssl rand -hex 20)
sed -i "s/your_game_token_secret_here/${GAME_TOKEN_KEY}/" ".env"
sed -i "s/your_game_token_secret_here/${GAME_TOKEN_KEY}/" "web/.env"

REDIS_KEY=$(openssl rand -hex 20)
sed -i "s/your_redis_password_here/${REDIS_KEY}/" ".env"

OAUTH_KEY=$(openssl rand -hex 20)
sed -i "s/your_oauth_token_here/${OAUTH_KEY}/" ".env"

# Reset volumes for default, dev, and test services.
docker compose --profile dev --profile test down --volumes --remove-orphans
make clean-cache # throwing away possibly outdated node dependencies
docker compose --profile dev build web-dev user-dev game-dev

make init-db

# npm ci for every service
for dir in web services/user services/game; do
	(cd "$dir" && npm ci) || exit
done

touch "$SETUP_FLAG"
