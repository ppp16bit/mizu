.PHONY: dev check format-check lint test-rust test-interface build bundle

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
