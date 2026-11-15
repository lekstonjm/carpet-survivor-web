#!/usr/bin/env bash
# Met en ligne un build (dossier dist/) sur le serveur web local, sans interruption de service.
#
# Usage: scripts/deploy.sh <dossier-du-build> <dossier-du-site> [identifiant-de-version]
#
# Chaque déploiement va dans <dossier-du-site>/releases/<identifiant>, puis le lien « current » bascule
# dessus d'un coup. Le serveur web doit donc servir <dossier-du-site>/current.
# Retour arrière: ln -sfn <dossier-du-site>/releases/<ancienne-version> <dossier-du-site>/current
#
# Variable d'environnement: KEEP_RELEASES (défaut 5) = nombre de versions conservées.
set -euo pipefail

SRC="${1:?Usage: deploy.sh <dossier-du-build> <dossier-du-site> [identifiant]}"
DEST="${2:?Usage: deploy.sh <dossier-du-build> <dossier-du-site> [identifiant]}"
ID="${3:-$(date +%Y%m%d-%H%M%S)}"
KEEP="${KEEP_RELEASES:-5}"

if [ ! -f "$SRC/index.html" ]; then
  echo "Erreur: $SRC/index.html introuvable (le build a-t-il réussi ?)" >&2
  exit 1
fi

RELEASES="$DEST/releases"
TARGET="$RELEASES/$ID"

mkdir -p "$RELEASES"
rm -rf "$TARGET"
mkdir "$TARGET"
cp -a "$SRC"/. "$TARGET"/

# Bascule atomique: on crée un lien temporaire puis on le renomme par-dessus « current »
ln -sfn "$TARGET" "$DEST/current.tmp"
mv -T "$DEST/current.tmp" "$DEST/current"

# Purge: on ne garde que les KEEP versions les plus récentes
# shellcheck disable=SC2012
ls -1dt "$RELEASES"/*/ | tail -n +"$((KEEP + 1))" | xargs -r rm -rf

echo "Déployé: $TARGET -> $DEST/current"
