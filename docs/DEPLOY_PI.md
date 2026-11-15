# Déploiement sur le Raspberry Pi

Le jeu est un site statique: `npm run build` produit un dossier `dist/` qu'il suffit de servir. Un exécuteur
GitHub Actions installé sur le Pi construit et met en ligne le site à chaque envoi sur `main`.

```
push sur main ─▶ exécuteur (Pi) ─▶ npm ci · typecheck · tests · build ─▶ scripts/deploy.sh ─▶ serveur web
```

## 1. Préparer le dossier du site

Le dossier doit être **inscriptible par l'utilisateur de l'exécuteur** et lisible par le serveur web:

```bash
sudo mkdir -p /var/www/carpet-survivor
sudo chown -R <utilisateur-de-l-exécuteur>: /var/www/carpet-survivor
```

Le script crée dedans `releases/<version>/` (les 5 dernières versions sont gardées) et un lien `current` qui pointe
sur la version active. **Le serveur web doit servir `/var/www/carpet-survivor/current`.** La bascule est atomique:
pas de coupure pendant la mise en ligne.

## 2. Installer la tâche GitHub Actions

Copier [`deploy-pi.yml.example`](deploy-pi.yml.example) dans `.github/workflows/deploy-pi.yml`.

GitHub refuse un fichier de workflow poussé avec un jeton sans la permission `workflow`. Deux façons de faire:

- **Interface web**: sur GitHub, « Add file > Create new file », chemin `.github/workflows/deploy-pi.yml`, coller le contenu.
- **Ligne de commande**: `gh auth refresh -h github.com -s workflow` (autorisation dans le navigateur), puis `git push`.

Optionnel: définir la variable de dépôt `DEPLOY_DIR` (Settings > Secrets and variables > Actions > Variables) si le
dossier n'est pas `/var/www/carpet-survivor`.

Prérequis sur le Pi: `git`, `bash`, et Node 22 (ou garder le pas `setup-node` du workflow).

## 3. Configurer le serveur web

### nginx + certbot (recommandé)

1. Créer le site `/etc/nginx/sites-available/carpet-survivor` (remplacer `carpet.example.com` par ton nom de domaine):

```nginx
server {
  listen 80;
  server_name carpet.example.com;

  root /var/www/carpet-survivor/current;
  index index.html;

  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml application/manifest+json;

  # Ces fichiers doivent toujours être revalidés, pour que la dernière version arrive au rafraîchissement
  location = /index.html            { add_header Cache-Control "no-cache"; }
  location = /sw.js                 { add_header Cache-Control "no-cache"; }
  location = /manifest.webmanifest  { add_header Cache-Control "no-cache"; }

  # Les fichiers de /assets/ ont un nom qui change à chaque build: cache longue durée
  location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
}
```

2. L'activer, vérifier et recharger:

```bash
sudo ln -s /etc/nginx/sites-available/carpet-survivor /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

3. Obtenir et installer le certificat (certbot ajoute le bloc HTTPS et la redirection dans ce même fichier, et
   renouvelle le certificat tout seul):

```bash
sudo certbot --nginx -d carpet.example.com
sudo certbot renew --dry-run   # vérifie que le renouvellement automatique fonctionne
```

Notes:
- Le dossier du site doit être lisible par l'utilisateur de nginx (`www-data`): `sudo chmod o+x /var/www/carpet-survivor`
  si besoin. nginx suit le lien `current` sans réglage particulier.
- Les `add_header` sont volontairement dans chaque `location` (nginx n'hérite pas des `add_header` du `server`
  quand un `location` en définit un).
- Si le Pi n'est pas joignable depuis Internet sur le port 80 (nécessaire au défi HTTP de certbot), utiliser le défi
  DNS (`--manual --preferred-challenges dns`, ou le plugin de ton fournisseur DNS).
### Caddy (HTTPS automatique si le nom de domaine pointe vers le Pi)

```caddy
carpet.example.com {
  root * /var/www/carpet-survivor/current
  encode gzip
  file_server
  @revalidate path /index.html /sw.js /manifest.webmanifest
  header @revalidate Cache-Control "no-cache"
  header /assets/* Cache-Control "public, max-age=31536000, immutable"
}
```

## 4. HTTPS (pour installer le jeu comme une appli)

Le navigateur n'active le service worker, l'installation sur l'écran d'accueil et le mode hors ligne qu'en
**HTTPS** (ou sur `localhost`). En HTTP simple sur l'IP du réseau local, le jeu se joue normalement mais ne
s'installe pas. Pour un accès sécurisé depuis l'extérieur sans ouvrir de port: Cloudflare Tunnel ou Tailscale
(Funnel) sont les plus simples; Caddy gère le certificat tout seul avec un vrai nom de domaine.

## 5. Retour arrière

Si une version pose problème, repointer `current` vers une version précédente (sans redéployer):

```bash
ls -t /var/www/carpet-survivor/releases
ln -sfn /var/www/carpet-survivor/releases/<ancienne-version> /var/www/carpet-survivor/current.tmp
mv -T /var/www/carpet-survivor/current.tmp /var/www/carpet-survivor/current
```

Le nom d'une version est le début du hash du commit (7 caractères), par exemple `4791acd`.

## Remarques

- Le dépôt est privé; l'exécuteur n'exécute que le code de ce dépôt. Ne jamais utiliser un exécuteur auto-hébergé
  pour un dépôt **public** qui accepte des pull requests extérieures: n'importe qui pourrait exécuter du code sur le Pi.
- Le site fonctionne depuis n'importe quel chemin (`/`, `/carpet/`...): les liens sont relatifs.
- Le service worker est « réseau d'abord »: un rafraîchissement récupère toujours la dernière version publiée; le
  cache ne sert qu'hors ligne.
