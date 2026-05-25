# 1. Usiamo l'immagine Debian Slim stabile
FROM node:20-slim

# 2. Installiamo le dipendenze di sistema e GOOGLE CHROME STABILE
RUN apt-get update && apt-get install -y wget gnupg ca-certificates procps libxss1 --no-install-recommends \
    && wget -q -O - https://dl-ssl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/googlechrome-linux-keyring.gpg \
    && sh -c 'echo "deb [arch=amd64 signed-by=/usr/share/keyrings/googlechrome-linux-keyring.gpg] http://dl.google.com/linux/chrome/deb/ stable main" >> /etc/apt/sources.list.d/google.list' \
    && apt-get update \
    && apt-get install -y google-chrome-stable --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

# 3. Configura la cartella di lavoro
WORKDIR /usr/src/app

# 4. Copia i file dei pacchetti
COPY package*.json ./

# 5. Installa tutte le dipendenze
RUN npm ci

# 6. Copia tutto il codice del progetto
COPY . .

# 7. Compila il CSS di Tailwind v4
RUN npm run build

# 8. Pulisce le dipendenze di sviluppo per alleggerire il container
RUN npm prune --production

# 9. Variabili d'ambiente per Puppeteer (Il percorso ora sarà valido!)
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable

# 10. Esponi la porta
EXPOSE 3000

# 11. Avvia il server
CMD ["node", "server.js"]