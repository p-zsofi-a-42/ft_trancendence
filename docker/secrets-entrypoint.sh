#!/bin/sh
# Entrypoint for the Node services: turns Docker secrets (files in /run/secrets) into the
# environment variables the apps expect, then starts the real command.
#   NAME_FILE=/run/secrets/x   ->  NAME is set to the content of that file
#   <secret:x> inside a value  ->  replaced by the content of /run/secrets/x (for connection URLs)
# Baked into the Node images as their ENTRYPOINT (see the Dockerfiles); the real command is CMD.
set -e

for var in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)_FILE=.*/\1/p'); do
	eval "path=\${${var}_FILE}"
	export "$var=$(cat "$path")"
done

for var in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*<secret:.*/\1/p'); do
	eval "val=\${$var}"
	while :; do
		case $val in *"<secret:"*">"*) ;; *) break ;; esac
		rest=${val#*<secret:}
		name=${rest%%>*}
		val=${val%%"<secret:"*}$(cat "/run/secrets/$name")${rest#*>}
	done
	export "$var=$val"
done

exec "$@"
