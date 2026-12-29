set -euo pipefail
for current in "${@:2}"; do
  decision=$(jq -nr --arg candidate "$1" --arg current "$current" '
    def version:
      if test("^[0-9]+[.][0-9]+[.][0-9]+$") then split(".") | map(tonumber)
      else error("Invalid release version") end;
    ($candidate | version) >= ($current | version)')
  if [[ "$decision" != true ]]; then
    echo "Skipping $1 because $current is newer"
    exit 0
  fi
done
echo "promote=true" >> "$GITHUB_OUTPUT"
