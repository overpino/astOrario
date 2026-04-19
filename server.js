const express = require('express');
const puppeteer = require('puppeteer');
const cors = require('cors');
const path = require('path');
const NodeCache = require('node-cache');
const rateLimit = require('express-rate-limit');

const app = express();
app.use(cors());

// --- SICUREZZA: Rate Limiting ---
// Limita ogni IP a 100 richieste ogni 15 minuti
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: { error: "Troppe richieste. Riprova più tardi." }
});
app.use('/api/', apiLimiter);

// --- PERFORMANCE: Configurazione Cache ---
const cache = new NodeCache({ stdTTL: 600 }); // Cache di default: 10 minuti

const AST_URL = 'http://www.aziendasicilianatrasporti.it:8080/default.aspx?id=1';

// --- GESTIONE BROWSER: Singleton Pattern ---
let globalBrowser = null;
async function getBrowser() {
    if (!globalBrowser) {
        globalBrowser = await puppeteer.launch({
        headless: true,
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || null, // <--- AGGIUNTA IMPORTANTE
        args: [
            '--no-sandbox', 
            '--disable-setuid-sandbox', 
            '--disable-dev-shm-usage',
            '--disable-gpu'
            ]
        });
    }
    return globalBrowser;
}

// --- LOGICA CONDIVISA: Funzione DRY ---
async function compilaModuloRicerca(page, partenza, arrivo, data) {
    // Ripristinato networkidle2 come nel tuo codice originale
    await page.goto(AST_URL, { waitUntil: 'networkidle2', timeout: 30000 });

    // Rimosso { visible: true }, usiamo solo l'attesa base
    await page.waitForSelector('select[name="FromSiteDrop"]', { timeout: 15000 });
    await page.select('select[name="FromSiteDrop"]', partenza);

    await page.waitForFunction((idArrivo) => {
        const options = document.querySelectorAll('select[name="ToSiteDrop"] option');
        return Array.from(options).some(opt => opt.value === idArrivo);
    }, { timeout: 15000 }, arrivo);

    await page.select('select[name="ToSiteDrop"]', arrivo);
    await new Promise(resolve => setTimeout(resolve, 1000));

    await page.evaluate((dataInserita) => {
        const inputData = document.getElementById('DataPartenza');
        if(inputData) inputData.value = dataInserita;
        
        const parti = dataInserita.split('/');
        if(document.getElementById('puDay')) document.getElementById('puDay').value = parti[0];
        if(document.getElementById('puMonth')) document.getElementById('puMonth').value = parti[1];
        if(document.getElementById('puYear')) document.getElementById('puYear').value = parti[2];
        
        const hiddenState = document.getElementById('MaskedEditExtender1_ClientState');
        if(hiddenState) hiddenState.value = dataInserita;
    }, data);

    await page.click('#Cerca');
}

// --- ROTTE API ---

app.get('/api/cities', async (req, res) => {
    const cacheKey = 'cities_list';
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    const browser = await getBrowser();
    const context = await browser.createBrowserContext(); // <--- CREA SESSIONE ISOLATA
    const page = await context.newPage();
    
    try {
        await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        await page.goto(AST_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });

        const cities = await page.evaluate(() => {
            const options = Array.from(document.querySelectorAll('select[name="FromSiteDrop"] option'));
            return options
                .filter(opt => opt.value !== 'Seleziona')
                .map(opt => ({ nome: opt.innerText.trim(), id: opt.value }));
        });

        cache.set(cacheKey, cities, 86400); // Salva le città in cache per 24 ore
        res.json(cities);
    } catch (error) {
        console.error("Errore in /api/cities:", error.message);
        res.status(500).json({ error: 'Errore nel recupero città' });
    } finally {
        await context.close(); // <--- CHIUDE CONTESTO, PAGINA E CANCELLA I COOKIE    
    }
});

app.get('/api/search', async (req, res) => {
    const { partenza, arrivo, data } = req.query;

    if (!partenza || !arrivo || !data) {
        return res.status(400).json({ error: 'Mancano i parametri.' });
    }

    const cacheKey = `search_${partenza}_${arrivo}_${data}`;
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    const browser = await getBrowser();
    const context = await browser.createBrowserContext(); // 1. Crea contesto
    const page = await context.newPage(); // 2. Nuova pagina isolata
    
    try {
        await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        await page.setViewport({ width: 1280, height: 800 });

        await compilaModuloRicerca(page, partenza, arrivo, data);

        try {
            await page.waitForSelector('table#GridView1', { timeout: 10000 });
        } catch (e) {
            return res.status(404).json({ error: 'Nessun bus trovato o errore caricamento.' });
        }

        const datiCompleti = await page.evaluate(() => {
            const risultati = [];
            const blocchi = document.querySelectorAll('fieldset');
            
            blocchi.forEach(blocco => {
                const infoTratta = blocco.querySelector('b')?.innerText.trim() || "";
                const linkOrari = blocco.querySelectorAll('a[id*="Partenza"]');
                
                linkOrari.forEach(link => {
                    risultati.push({
                        tratta: infoTratta.replace(/\s+/g, ' '),
                        partenza: link.innerText.trim(),
                        idCorsa: link.href.split('id=')[1] 
                    });
                });
            });
            return risultati;
        });

        if (datiCompleti.length === 0) {
            return res.status(404).json({ error: 'Nessun orario trovato per questa data.' });
        }

        datiCompleti.sort((a, b) => {
            const parseTime = (timeStr) => {
                if (!timeStr) return 0;
                const parts = timeStr.split(':');
                return (parseInt(parts[0], 10) * 60) + parseInt(parts[1], 10);
            };
            return parseTime(a.partenza) - parseTime(b.partenza);
        });

        cache.set(cacheKey, datiCompleti); // Salva in cache per 10 min
        res.json(datiCompleti);

    } catch (error) {
        console.error("Errore /api/search:", error.message);
        res.status(500).json({ error: 'Errore durante la comunicazione con AST.' });
    } finally {
        await context.close(); // 3. Chiude distruggendo cookie e memoria    
    }
});

app.get('/api/details', async (req, res) => {
    let { partenza, arrivo, data, idCorsa } = req.query;

    if (!partenza || !arrivo || !data || !idCorsa) {
        return res.status(400).json({ error: 'Mancano i parametri.' });
    }

    // SICUREZZA: Sanitizzazione base per evitare Injection/SSRF
    idCorsa = encodeURIComponent(idCorsa.trim());
    if (!/^[a-zA-Z0-9_]+$/.test(idCorsa)) {
        return res.status(400).json({ error: 'ID Corsa non valido.' });
    }

    const cacheKey = `details_${idCorsa}_${data}`;
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    const browser = await getBrowser();
    const context = await browser.createBrowserContext(); // 1. Crea contesto
    const page = await context.newPage(); // 2. Nuova pagina isolata

    try {
        await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        await page.setViewport({ width: 1280, height: 800 });

        await compilaModuloRicerca(page, partenza, arrivo, data);
        
        await page.waitForSelector('fieldset', { timeout: 10000 });
        await page.goto(`${AST_URL.split('?')[0]}?id=${idCorsa}`, { waitUntil: 'networkidle2' });
        await page.waitForSelector('#GridView1', { timeout: 10000 });

        const fermate = await page.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('table#GridView1 tr')).slice(1);
            return rows.map(r => {
                const c = r.querySelectorAll('td');
                return { 
                    orario: c[0] ? c[0].innerText.trim() : '', 
                    fermata: c[1] ? c[1].innerText.trim() : '',
                    durata: c[3] ? c[3].innerText.trim() : null
                };
            });
        });

        cache.set(cacheKey, fermate); // Salva i dettagli in cache
        res.json(fermate);

    } catch (error) {
        console.error("Errore dettagli:", error.message);
        res.status(500).json({ error: 'Impossibile recuperare i dettagli. Riprova.' });
    } finally {
        await context.close(); // 3. Chiude distruggendo cookie e memoria    
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Gestione pulita della chiusura del server
process.on('SIGINT', async () => {
    console.log("Chiusura del server. Terminazione di Puppeteer...");
    if (globalBrowser) await globalBrowser.close();
    process.exit();
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Proxy AST in esecuzione sulla porta ${PORT}`);
});