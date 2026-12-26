.PHONY: dev check format-check lint test-rust test-interface build bundle android

# Where Debian and the Android tools install by default. The environment can name other places.
export JAVA_HOME ?= /usr/lib/jvm/java-21-openjdk-amd64
export ANDROID_HOME ?= $(HOME)/Android/Sdk
export NDK_HOME ?= $(ANDROID_HOME)/ndk/28.2.13676358
ANDROID_KEY ?= $(HOME)/Android/mizu.jks

dev:
	cd app && npx tauri dev

check: format-check lint test-rust test-interface build

format-check:
	cd app && npx prettier --check .
	cd app/src-tauri && cargo fmt --check

lint:
	cd app/src-tauri && cargo clippy --locked --all-targets -- -D warnings

test-rust:
	cd app/src-tauri && cargo test --locked

test-interface:
	cd app && npm test

build:
	cd app && npx tauri build --no-bundle

bundle:
	cd app && npx tauri build

# Asks for the password of the key, which is never stored.
android:
	cd app && npx tauri android build --apk --target aarch64 --ci
	$(ANDROID_HOME)/build-tools/36.0.0/apksigner sign --ks $(ANDROID_KEY) \
		--out app/src-tauri/target/mizu.apk \
		app/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
