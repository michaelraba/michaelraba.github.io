#!/bin/bash
# Records the "Show me" narration with a macOS voice, one clip per line of voice/lines.txt.
#
#   bash make-voice.sh                    # best Premium/Enhanced English voice you have installed
#   bash make-voice.sh "Zoe (Premium)"    # or name one
#   bash make-voice.sh --list             # see which voices you have
#
# Get the good voices first: System Settings > Accessibility > Spoken Content >
# System voice > Manage Voices… > English, then download e.g. "Ava (Premium)" or "Zoe (Premium)".
set -e
cd "$(dirname "$0")"

if [ "$1" = "--list" ]; then say -v '?' | grep -E 'en_(US|GB|AU|IE|IN)'; exit; fi

VOICE="$1"
if [ -z "$VOICE" ]; then
  for v in "Ava (Premium)" "Zoe (Premium)" "Evan (Premium)" "Nathan (Premium)" "Noelle (Premium)" \
           "Ava (Enhanced)" "Zoe (Enhanced)" "Evan (Enhanced)" "Samantha (Enhanced)" "Samantha"; do
    if say -v '?' | grep -qF "$v "; then VOICE="$v"; break; fi
  done
fi
echo "Voice: $VOICE"
case "$VOICE" in *Premium*|*Enhanced*) ;; *) echo "  (tip: download a Premium voice for a much more natural sound; see the top of this file)";; esac

mkdir -p voice
i=0
while IFS= read -r line || [ -n "$line" ]; do
  [ -z "$line" ] && continue
  i=$((i+1)); n=$(printf %02d "$i")
  say -v "$VOICE" -r 172 -o "voice/$n.aiff" -- "$line"
  afconvert -f m4af -d aac -b 64000 "voice/$n.aiff" "voice/$n.m4a"
  rm -f "voice/$n.aiff"
  printf '  voice/%s.m4a  %s\n' "$n" "$(afinfo "voice/$n.m4a" | awk '/estimated duration/ {printf "%.1fs", $3}')"
done < voice/lines.txt
echo "Done: $i clips. Reload the calculator and press Show me."
