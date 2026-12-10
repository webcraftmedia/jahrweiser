# Production Deploy — Befehls-Cheatsheet

Jeder Block kannst du einzeln auswählen + kopieren + ausführen.
Alle Befehle als **root** auf der App-/DB-Box. Voraussetzung: MariaDB läuft
(`rc-service mariadb status` → `started`).


## 1) DB + App-User anlegen

Passwort vorher generieren und ZWEIMAL einsetzen (im Block unten + später
in `.env`). Keine Quotes/Apostrophe im Passwort verwenden.

```
openssl rand -base64 32 | tr -d '/+='
```

Dann den folgenden Block — Passwort an der markierten Stelle ersetzen:

```
mariadb --socket=/run/mysqld/mysqld.sock -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`jahrweiser\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'jahrweiser'@'localhost' IDENTIFIED BY 'ERSETZE_MICH_MIT_DEM_PASSWORT';
GRANT ALL PRIVILEGES ON \`jahrweiser\`.* TO 'jahrweiser'@'localhost';
FLUSH PRIVILEGES;
SQL
```


## 2) DB-User-Connect prüfen

Passwort wieder einsetzen. Connect über Socket (passt zu `@'localhost'`-User):

```
mariadb --socket=/run/mysqld/mysqld.sock -u jahrweiser -pERSETZE_MICH_MIT_DEM_PASSWORT -e "SHOW DATABASES;"
```

Erwartet: Liste mit `information_schema` und `jahrweiser`.


## 3) SYNC_SECRET und NUXT_APP_SECRET für die App generieren

`SYNC_SECRET` — den Output speichern, den Wert brauchst du in `.env` UND später
im Cron:

```
openssl rand -hex 32
```

`NUXT_APP_SECRET` — der Hauptschlüssel, aus dem Nuxt alle weiteren Schlüssel
ableitet (u. a. den, mit dem nuxt-auth-utils das Session-Cookie versiegelt).
Mindestens 32 Zeichen; ein Build erzeugt keinen, ohne ihn bricht der Server
beim Start ab (`server/plugins/app-secret.ts`):

```
openssl rand -base64 32
```

Ein Wechsel des Werts meldet alle Mitglieder einmal ab.


## 4) Prod-`.env` ergänzen

In `app/.env` diese Zeilen anhängen (Werte aus Schritt 1 und 3 einsetzen):

```
DB_SOCKET=/run/mysqld/mysqld.sock
DB_NAME=jahrweiser
DB_USER=jahrweiser
DB_PASSWORD=ERSETZE_MICH_MIT_DEM_PASSWORT
SYNC_SECRET=ERSETZE_MICH_MIT_DEM_SYNC_SECRET
NUXT_APP_SECRET=ERSETZE_MICH_MIT_DEM_APP_SECRET
```

`DB_SOCKET` lässt den mysql2-Treiber direkt den Unix-Socket nutzen statt
TCP. Voraussetzung: der DB-User wurde als `@'localhost'` angelegt (Schritt 1)
und MariaDB lauscht nicht auf TCP — was auf Alpine Default ist.

Falls du stattdessen über TCP gehen willst (z.B. weil DB auf anderer Box):

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=jahrweiser
DB_USER=jahrweiser
DB_PASSWORD=ERSETZE_MICH_MIT_DEM_PASSWORT
SYNC_SECRET=ERSETZE_MICH_MIT_DEM_SYNC_SECRET
NUXT_APP_SECRET=ERSETZE_MICH_MIT_DEM_APP_SECRET
```

Dann muss der DB-User aber `@'%'` oder `@'127.0.0.1'` sein, nicht `@'localhost'`.

Die bestehenden Werte (`DAV_URL`, `DAV_USERNAME`, `DAV_PASSWORD`, `CLIENT_URI`,
`SMTP_*`) UNVERÄNDERT lassen. Ein altes `NUXT_SESSION_PASSWORD` wird seit
nuxt-auth-utils 0.6 nicht mehr gelesen und kann raus (das Modul warnt, solange
es gesetzt ist).

### Adressen, ohne die eine Funktion still ausbleibt

Zwei Adressen haben in Produktion **keinen** Default. Ohne sie fehlt still ein
Stück Oberfläche — ohne Fehler und ohne Logzeile. Das ist Absicht (eine Mail in
ein nicht existierendes Postfach wäre schlimmer als eine abwesende Schaltfläche),
kostet aber beim Deploy genau dann eine Runde, wenn niemand daran denkt:

```
FEEDBACK_EMAIL=ERSETZE_MICH_MIT_DER_TEAM_ADRESSE
BLAETTCHEN_CONTACT_EMAIL=ERSETZE_MICH_MIT_DER_REDAKTIONS_ADRESSE
```

Ohne `FEEDBACK_EMAIL` antwortet `/api/feedback` mit `enabled: false`, und
`/projekt/feedback` zeigt statt des Formulars „Der Versand ist gerade nicht
eingerichtet" — die Seite ist erreichbar, nur nutzlos, und der `+`-Knopf im
Kalender führt genau dorthin. Ohne `BLAETTCHEN_CONTACT_EMAIL` bleibt das Archiv
sichtbar, nur der Aufruf zum Mitschreiben fehlt. Siehe
`docu/projekt-und-feedback.md` und `docu/blaettchen.md`.

Beide Adressen sind privat und gehören nur in die git-ignorierte `.env`, nicht
nach `nuxt.config.ts` und erst recht nicht unter `runtimeConfig.public` — dort
lägen sie im Client-Bundle.

`FEEDBACK_RATE_LIMIT_MS` ist **nicht** zu setzen: der Default (60 s Cooldown je
Mitglied) ist der Produktionswert, und `0` schaltet die Bremse ab.


## 5) Deploy triggern

Entweder Webhook auslösen oder manuell:

```
cd /var/www/localhost/htdocs
.github/webhooks/deploy.sh
```

Der ruft intern auf:
- `git pull`
- `npm ci`
- `npm run db:migrate`   ← legt die 5 Tabellen in jahrweiser an
- `npm run build`
- `pm2 start`

Bei Fehler bricht das Skript ab (`set -e`) — alte App bleibt unterm pm2 gestoppt.

Der pm2-Prozess heißt **`jahrweiser-app`** (`pm2 logs jahrweiser-app`,
`pm2 restart jahrweiser-app`). Bis zur Umbenennung des Verzeichnisses von
`frontend/` nach `app/` hieß er `jahrweiser-frontend`; deploy.sh löscht den alten
Namen vor dem Start mit, damit beim Übergang nicht der alte Prozess Port 3000
hält, während der neue ihn binden will. Falls auf dem Host `pm2 startup`
eingerichtet ist, muss nach dem ersten Deploy einmal `pm2 save` laufen — die
gespeicherte Boot-Liste zeigt sonst weiter auf den alten Namen und den nicht
mehr existierenden Pfad `frontend/.output/server/index.mjs`.


## 6) Initial-Sync (einmalig nach erstem erfolgreichen Deploy)

Holt alle bestehenden DAV-User in MariaDB. SYNC_SECRET einsetzen:

```
curl -X POST -H "Authorization: Bearer ERSETZE_MICH_MIT_DEM_SYNC_SECRET" https://gg-g.info/api/admin/sync-now
```

Erwartet: JSON mit `{"added": N, "updated": 0, "deleted": 0, ...}` wobei N
die Anzahl deiner aktuellen DAV-User ist.


## 7) Verifikation der DB

```
mariadb --socket=/run/mysqld/mysqld.sock -u jahrweiser -pERSETZE_MICH_MIT_DEM_PASSWORT jahrweiser -e "SELECT COUNT(*) AS users FROM users;"
```

Sollte die gleiche Zahl wie `added` aus Schritt 6 zeigen.


## 8) Crontab für DAV-Sync einrichten (alle 10 Minuten)

`.env`-File für die Cron-Umgebung anlegen:

```
cat > /etc/jahrweiser-sync.env <<EOF
SYNC_SECRET=ERSETZE_MICH_MIT_DEM_SYNC_SECRET
EOF
chmod 600 /etc/jahrweiser-sync.env
```

Crontab-Eintrag:

```
crontab -l 2>/dev/null > /tmp/cron.bak
echo '*/10 * * * * . /etc/jahrweiser-sync.env && curl -sS -X POST -H "Authorization: Bearer $SYNC_SECRET" https://gg-g.info/api/admin/sync-now >> /var/log/jahrweiser-sync.log 2>&1' >> /tmp/cron.bak
crontab /tmp/cron.bak
crontab -l
```

Letzte Zeile bestätigt dass der Eintrag drin ist.

Der Sync ist idempotenz-gesichert (10-min-Lock in `sync_state`); parallele
Läufe sind unschädlich. Letzten erfolgreichen Sync abfragen:

```
mariadb --socket=/run/mysqld/mysqld.sock -u jahrweiser -pERSETZE_MICH_MIT_DEM_PASSWORT jahrweiser \
  -e "SELECT collection_url, last_synced_at, running_since FROM sync_state;"
```


## 8b) Crontab für wöchentlichen Newsletter (Sonntag 18:00)

`/etc/jahrweiser-sync.env` aus Schritt 8 wird wiederverwendet (`SYNC_SECRET`
ist derselbe). Eintrag anhängen:

```
crontab -l 2>/dev/null > /tmp/cron.bak
echo '0 18 * * 0 . /etc/jahrweiser-sync.env && curl -sS -X POST -H "Authorization: Bearer $SYNC_SECRET" https://gg-g.info/api/admin/send-newsletter >> /var/log/jahrweiser-newsletter.log 2>&1' >> /tmp/cron.bak
crontab /tmp/cron.bak
crontab -l
```

Empfänger sind ausschließlich Nutzer mit `newsletter_subscribed = 'subscribed'`
— also alle, die sich aktiv über `/settings` eingetragen haben oder per CLI
freigeschaltet wurden (siehe Schritt 8c). Frischer Deploy = leerer Verteiler =
No-Op-Versand.

Manueller Probe-Versand zur Verifikation:

```
curl -X POST -H "Authorization: Bearer ERSETZE_MICH_MIT_DEM_SYNC_SECRET" https://gg-g.info/api/admin/send-newsletter
```

Antwort sollte `{"sent": N, "skipped": 0, "errors": 0, "errorEmails": []}` sein
— `N=0` direkt nach dem Cutover.


## 8c) Einzelne Nutzer per CLI freischalten / abmelden

Wenn ein Nutzer den Newsletter haben soll, ohne sich selbst über `/settings`
einzutragen:

```
cd /var/www/localhost/htdocs/app
npm run cli:newsletter:subscribe -- nutzer@example.com
# bzw.
npm run cli:newsletter:unsubscribe -- nutzer@example.com
```

Voraussetzung: der Nutzer muss bereits in der Sidecar-DB vorhanden sein
(durch einen früheren Login oder durch einen Sync-Lauf nach Schritt 6).
Andernfalls bricht das Script mit `User with email ... not found in sidecar`
ab — dann erst Sync triggern oder den Nutzer sich einmal einloggen lassen.

Beim Subscribe wird automatisch ein `unsubscribe_token` für den
`List-Unsubscribe`-Header generiert (RFC 8058).


## 9) Login testen (eingeloggter Browser)

Ein bestehender User loggt sich ein → Mail kommt → Token funktioniert → eingeloggt.

Wenn das klappt, ist der Cutover funktional fertig.


## 10) (Optional, später) Cleanup der alten DAV-X-Properties

Erst NACHDEM mindestens ein Sync-Cron-Lauf geklappt hat und mehrere Logins
ohne Auffälligkeit liefen. Backup der DAV-DB davor!

```
cd /var/www/localhost/htdocs/app
ALLOW_PRODUCTION=1 I_HAVE_BACKED_UP_DAV=1 npm run cli:dav:purge-auth-xprops
```

Entfernt X_LOGIN_TOKEN / X_LOGIN_REQUEST_TIME / X_LOGIN_TIME /
X_LOGIN_DISABLED / X_ROLE aus allen VCards. Einbahnstraße — siehe
`docu/production-cutover.md`.
