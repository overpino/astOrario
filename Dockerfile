# Usa un'immagine Node ufficiale
FROM node:18-slim

# Installa le dipendenze di sistema necessarie per Puppeteer (Chromium)
RUN apt-get update \
    && apt-get install -y wget gnupg \
    && wget -q -O - https://dl-ssl.google.com/linux/linux_signing_key.pub | apt-key add - \
    && sh -c 'echo "deb [arch=amd64] http://dl.google.com/linux/chrome/deb/ stable main" >> /etc/apt/sources.list.d/google.list' \
    && apt-get update \
    && apt-get install -y google-chrome-stable fonts-ipafont-gothic fonts-wqy-zenhei fonts-thai-tlwg fonts-kacst fonts-freefont-ttf libxss1 \
      --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

# Configura la cartella di lavoro
WORKDIR /usr/src/app

# Copia i file del progetto
COPY package*.json ./

# Installa le dipendenze Node utili
RUN npm ci --omit=dev

# Copia il resto del codice
COPY . .

# Diciamo a Puppeteer di non scaricare la sua versione di Chrome, useremo quella installata sopra
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable

# Esponi la porta
EXPOSE 3000

# Avvia l'app
CMD ["node", "server.js"]