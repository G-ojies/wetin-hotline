#!/usr/bin/env bash
# Push the committed code to the Hugging Face Space that hosts the hotline.
# Needs a write token in ~/.cache/huggingface/token. Secrets (GROQ_API_KEY etc.) are set
# in the Space settings, never in the code.
set -euo pipefail
SPACE="${HF_SPACE:-G-ojies/wetin-hotline}"
TOKEN="$(cat ~/.cache/huggingface/token)"
OWNER="${SPACE%%/*}"
ROOT="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git -C "$ROOT" archive HEAD | tar -x -C "$WORK"
# Spaces read their settings from front matter at the top of README.md.
{
  printf -- '---\ntitle: Wetin Hotline\nemoji: ☎️\ncolorFrom: green\ncolorTo: gray\nsdk: docker\napp_port: 7860\nlicense: mit\npinned: false\nshort_description: Phone line for your rights under Nigerian law (Twilio)\n---\n\n'
  cat "$WORK/README.md"
} > "$WORK/README.tmp" && mv "$WORK/README.tmp" "$WORK/README.md"
cd "$WORK"
git init -q -b main
git add -A
git -c user.name="$OWNER" -c user.email="noreply@huggingface.co" commit -qm "Deploy $(git -C "$ROOT" rev-parse --short HEAD)"
git push -q --force "https://$OWNER:$TOKEN@huggingface.co/spaces/$SPACE" main
echo "pushed $(git -C "$ROOT" rev-parse --short HEAD) to https://huggingface.co/spaces/$SPACE"
