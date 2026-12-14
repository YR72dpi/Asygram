.PHONY: dev vapid app_secret update

dev:
	@echo "\n\n\n=== Make sure you've done 'cp .env.example .env.dev' and edit it ! ===\n\n\n"
	sudo docker compose -f docker-compose.dev.yml --env-file .env.dev up --build

vapid:
	sudo apt-get install xxd -y
	clear
	@openssl ecparam -name prime256v1 -genkey -noout -out vapid_private.pem
	@openssl ec -in vapid_private.pem -pubout -out vapid_public.pem 2>/dev/null
	@echo "VAPID_PRIVATE_KEY=$$(openssl ec -in vapid_private.pem -text -noout 2>/dev/null | sed -n '/priv:/,/pub:/p' | sed '1d;$$d' | tr -d ' :\n' | xxd -r -p | base64 -w 0 | tr '+/' '-_' | tr -d '=')"
	@echo "VAPID_PUBLIC_KEY=$$(openssl ec -in vapid_private.pem -pubout -outform DER 2>/dev/null | tail -c 65 | base64 -w 0 | tr '+/' '-_' | tr -d '=')"
	@echo "Keys generated successfully."
	@rm -f vapid_private.pem vapid_public.pem

app_secret:
	@openssl rand -hex 16

update:
	@echo "Checking for updates..."
	@git fetch $(REPO) --tags --force
	@LATEST_TAG=$$(git tag --sort=-v:refname | head -n 1); \
	CURRENT_VERSION=$$(grep '^VERSION=' .env | cut -d '=' -f2); \
	if [ -z "$$LATEST_TAG" ]; then \
		echo "No version tag found."; \
		exit 1; \
	elif [ "$$LATEST_TAG" = "$$CURRENT_VERSION" ]; then \
		echo "Already up to date ($$CURRENT_VERSION)."; \
	else \
		echo "Updating from $$CURRENT_VERSION to $$LATEST_TAG..."; \
		git checkout "$$LATEST_TAG" && \
		sed -i "s/^VERSION=.*/VERSION=$$LATEST_TAG/" .env && \
		sudo docker compose build --no-cache && sudo docker compose up -d --force-recreate && \
		echo "Successfully updated to $$LATEST_TAG."; \
	fi