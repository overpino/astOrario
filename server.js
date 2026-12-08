const http = require('http');
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');
const NodeCache = require('node-cache');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

const app = express();
app.set('trust proxy', 1);

app.use(
    helmet({
        xFrameOptions: false,
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.tailwindcss.com", "https://gc.zgo.at"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:", "https://salvatorefede.goatcounter.com"],
                connectSrc: ["'self'", "https://salvatorefede.goatcounter.com"],
                workerSrc: ["'self'"],
                manifestSrc: ["'self'"],
                frameAncestors: ["'self'", "https://aistudio.google.com", "https://*.google.com", "*"]
            },
        },
    })
);

app.use(cors({ // Limitazione dell'uso delle API
    origin: process.env.ALLOWED_ORIGIN || true
}));

app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
        } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        }
    }
}));

// --- RATE LIMITING ---
// Limita ogni IP a 100 richieste ogni 15 minuti
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: { error: "Troppe richieste. Riprova più tardi." }
});
app.use('/api/', apiLimiter);

// --- CACHE & IN-FLIGHT DEDUPLICATION ---
const cache = new NodeCache({ stdTTL: 600 }); // Cache di default: 10 minuti
const inFlightRequests = new Map();

function dedupe(key, fn) {
    if (inFlightRequests.has(key)) {
        return inFlightRequests.get(key);
    }
    const promise = fn().finally(() => inFlightRequests.delete(key));
    inFlightRequests.set(key, promise);
    return promise;
}

// --- CLIENT HTTP LEGGERO (Zero Puppeteer / Zero Chromium) ---
const AST_BASE_URL = 'http://www.aziendasicilianatrasporti.it:8080/';
const AST_DETAILS_URL = 'http://www.aziendasicilianatrasporti.it:8080/default.aspx';

const astHttp = axios.create({
    httpAgent: new http.Agent({ keepAlive: true, maxSockets: 20 }),
    timeout: 25000,
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8'
    }
});

// --- PARSING HTML LEGGERO ---
function decodeHtmlEntities(str) {
    if (!str) return '';
    return str
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&agrave;/gi, 'à')
        .replace(/&egrave;/gi, 'è')
        .replace(/&eacute;/gi, 'é')
        .replace(/&igrave;/gi, 'ì')
        .replace(/&ograve;/gi, 'ò')
        .replace(/&ugrave;/gi, 'ù')
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
        .replace(/\s+/g, ' ')
        .trim();
}

function stripTags(html) {
    return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '));
}

function getAttr(tag, attrName) {
    const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const match = tag.match(regex);
    return match ? (match[1] ?? match[2] ?? '') : '';
}

function extractHiddenFields(html) {
    const fields = {};
    const inputs = html.match(/<input\b[^>]*>/gi) || [];
    for (const tag of inputs) {
        const type = getAttr(tag, 'type').toLowerCase();
        if (type === 'hidden') {
            const name = getAttr(tag, 'name');
            if (name) {
                fields[name] = getAttr(tag, 'value').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"');
            }
        }
    }
    return {
        __VIEWSTATE: fields.__VIEWSTATE || '',
        __VIEWSTATEGENERATOR: fields.__VIEWSTATEGENERATOR || '',
        __EVENTVALIDATION: fields.__EVENTVALIDATION || '',
        TransactionId: fields.TransactionId || '',
        TripDate: fields.TripDate || '',
        IdRichiesta: fields.IdRichiesta || '0'
    };
}

function extractSelectOptions(html, selectId) {
    const selectRegex = new RegExp(`<select\\b[^>]*\\bid=["']${selectId}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i');
    const selectMatch = html.match(selectRegex);
    if (!selectMatch) return [];

    const options = [];
    const optRegex = /<option\b[^>]*>([\s\S]*?)<\/option>/gi;
    let m;
    while ((m = optRegex.exec(selectMatch[1])) !== null) {
        const id = getAttr(m[0], 'value').trim();
        const nome = stripTags(m[1]);
        if (id && id !== 'Seleziona' && nome) {
            options.push({ nome, id });
        }
    }
    return options;
}

function extractSearchResults(html) {
    const risultati = [];
    const fieldsets = html.match(/<fieldset\b[\s\S]*?<\/fieldset>/gi) || [];

    for (const blocco of fieldsets) {
        const bMatch = blocco.match(/<b\b[^>]*>([\s\S]*?)<\/b>/i);
        const infoTratta = bMatch ? stripTags(bMatch[1]) : '';

        const links = blocco.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
        for (const linkHtml of links) {
            const idAttr = getAttr(linkHtml, 'id');
            if (!idAttr || !idAttr.includes('Partenza')) continue;

            const href = getAttr(linkHtml, 'href');
            const idCorsaMatch = href.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
            if (!idCorsaMatch) continue;

            const textMatch = linkHtml.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
            const partenza = textMatch ? stripTags(textMatch[1]) : '';

            risultati.push({
                tratta: infoTratta,
                partenza,
                idCorsa: idCorsaMatch[1]
            });
        }
    }
    return risultati;
}

function extractDetailsRows(html) {
    const tableMatch = html.match(/<table\b[^>]*\bid=["']GridView1["'][^>]*>([\s\S]*?)<\/table>/i);
    if (!tableMatch) return null;

    const rows = tableMatch[1].match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    return rows.slice(1).map(row => {
        const cells = [];
        const tdRegex = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
        let m;
        while ((m = tdRegex.exec(row)) !== null) {
            cells.push(stripTags(m[1]));
        }
        return {
            orario: cells[0] || '',
            fermata: cells[1] || '',
            durata: cells[3] !== undefined ? cells[3] : null
        };
    });
}

function mergeCookies(existingCookie, setCookieHeaders) {
    const jar = new Map();
    if (existingCookie) {
        for (const part of existingCookie.split(';')) {
            const [k, ...rest] = part.trim().split('=');
            if (k) jar.set(k, rest.join('='));
        }
    }
    if (Array.isArray(setCookieHeaders)) {
        for (const header of setCookieHeaders) {
            const pair = header.split(';')[0];
            const [k, ...rest] = pair.trim().split('=');
            if (k) jar.set(k, rest.join('='));
        }
    }
    return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

// --- LOGICA ASP.NET VIA HTTP PURO ---
async function initAstSession() {
    const res = await astHttp.get(AST_BASE_URL);
    const cookies = mergeCookies('', res.headers['set-cookie']);
    const hiddens = extractHiddenFields(res.data);
    return { cookies, hiddens, html: res.data };
}

async function selectFromCity(session, partenza) {
    const validFromCities = extractSelectOptions(session.html, 'FromSiteDrop');
    if (validFromCities.length > 0 && !validFromCities.some(opt => opt.id === partenza)) {
        const err = new Error('Stazione di partenza non valida.');
        err.statusCode = 400;
        throw err;
    }

    const params = new URLSearchParams({
        __EVENTTARGET: 'FromSiteDrop',
        __EVENTARGUMENT: '',
        __LASTFOCUS: '',
        ...session.hiddens,
        FromSiteDrop: partenza,
        DataPartenza: '',
        MaskedEditExtender1_ClientState: '',
        Ora: '00',
        Minuti: '00'
    });

    const res = await astHttp.post(AST_BASE_URL, params.toString(), {
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: session.cookies
        }
    });

    session.cookies = mergeCookies(session.cookies, res.headers['set-cookie']);
    session.hiddens = extractHiddenFields(res.data);
    return res.data;
}

async function executeAstSearch(partenza, arrivo, data) {
    const session = await initAstSession();
    const afterFromHtml = await selectFromCity(session, partenza);

    // Verifica immediata se la destinazione è valida per la partenza selezionata
    const validDestinations = extractSelectOptions(afterFromHtml, 'ToSiteDrop');
    if (!validDestinations.some(opt => opt.id === arrivo)) {
        return { notFound: true, results: [], cookies: session.cookies };
    }

    // Postback ToSiteDrop richiesto dal ciclo ASP.NET WebForms
    const toParams = new URLSearchParams({
        __EVENTTARGET: 'ToSiteDrop',
        __EVENTARGUMENT: '',
        __LASTFOCUS: '',
        ...session.hiddens,
        FromSiteDrop: partenza,
        ToSiteDrop: arrivo,
        DataPartenza: '',
        MaskedEditExtender1_ClientState: '',
        Ora: '00',
        Minuti: '00'
    });

    const afterToRes = await astHttp.post(AST_BASE_URL, toParams.toString(), {
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: session.cookies
        }
    });
    session.cookies = mergeCookies(session.cookies, afterToRes.headers['set-cookie']);
    session.hiddens = extractHiddenFields(afterToRes.data);

    // Invio ricerca effettiva
    const searchParams = new URLSearchParams({
        __EVENTTARGET: '',
        __EVENTARGUMENT: '',
        __LASTFOCUS: '',
        ...session.hiddens,
        FromSiteDrop: partenza,
        ToSiteDrop: arrivo,
        DataPartenza: data,
        MaskedEditExtender1_ClientState: data,
        Ora: '00',
        Minuti: '00',
        Cerca: 'Cerca'
    });

    const searchRes = await astHttp.post(AST_BASE_URL, searchParams.toString(), {
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: session.cookies
        }
    });

    session.cookies = mergeCookies(session.cookies, searchRes.headers['set-cookie']);
    const results = extractSearchResults(searchRes.data);
    return { notFound: results.length === 0, results, cookies: session.cookies };
}

// --- ROTTE API ---

app.get('/api/cities', async (req, res) => {
    const cacheKey = 'cities_list';
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    try {
        const cities = await dedupe(cacheKey, async () => {
            const { html } = await initAstSession();
            const list = extractSelectOptions(html, 'FromSiteDrop');
            if (list.length === 0) {
                throw new Error('Lista città vuota da AST');
            }
            cache.set(cacheKey, list, 86400); // Cache 24 ore
            return list;
        });
        res.json(cities);
    } catch (error) {
        console.error('Errore in /api/cities:', error.message);
        res.status(500).json({ error: 'Errore nel recupero città' });
    }
});

app.get('/api/destinations', async (req, res) => {
    const { partenza } = req.query;
    if (!partenza || !/^[a-zA-Z0-9_-]+$/.test(partenza)) {
        return res.status(400).json({ error: 'ID partenza non valido.' });
    }

    const cacheKey = `dest_${partenza}`;
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    try {
        const destinations = await dedupe(cacheKey, async () => {
            const session = await initAstSession();
            const html = await selectFromCity(session, partenza);
            const list = extractSelectOptions(html, 'ToSiteDrop');
            cache.set(cacheKey, list, 86400); // Cache 24 ore
            return list;
        });
        res.json(destinations);
    } catch (error) {
        console.error('Errore in /api/destinations:', error.message);
        res.status(error.statusCode || 500).json({ error: error.statusCode === 400 ? error.message : 'Errore nel recupero destinazioni' });
    }
});

app.get('/api/search', async (req, res) => {
    const { partenza, arrivo, data } = req.query;

    if (!partenza || !arrivo || !/^[a-zA-Z0-9_-]+$/.test(partenza) || !/^[a-zA-Z0-9_-]+$/.test(arrivo)) {
        return res.status(400).json({ error: 'Partenza o arrivo non validi.' });
    }

    if (!data || !/^\d{2}\/\d{2}\/\d{4}$/.test(data)) {
        return res.status(400).json({ error: 'Formato data non valido. Usa DD/MM/YYYY.' });
    }

    const cacheKey = `search_${partenza}_${arrivo}_${data}`;
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    try {
        const datiCompleti = await dedupe(cacheKey, async () => {
            const { notFound, results, cookies } = await executeAstSearch(partenza, arrivo, data);
            if (notFound || results.length === 0) {
                return null;
            }

            results.sort((a, b) => {
                const parseTime = (timeStr) => {
                    if (!timeStr) return 0;
                    const parts = timeStr.split(':');
                    return (parseInt(parts[0], 10) * 60) + parseInt(parts[1], 10);
                };
                return parseTime(a.partenza) - parseTime(b.partenza);
            });

            // Salva risultati e cookie di sessione ASP.NET per rendere istantaneo /api/details
            cache.set(cacheKey, results);
            if (cookies) {
                cache.set(`session_${partenza}_${arrivo}_${data}`, cookies, 600);
            }
            return results;
        });

        if (!datiCompleti) {
            return res.status(404).json({ error: 'Nessun orario trovato per questa data.' });
        }

        res.json(datiCompleti);
    } catch (error) {
        console.error('Errore /api/search:', error.message);
        res.status(error.statusCode || 500).json({ error: error.statusCode === 400 ? error.message : 'Errore durante la comunicazione con AST.' });
    }
});

app.get('/api/details', async (req, res) => {
    let { partenza, arrivo, data, idCorsa } = req.query;

    if (!partenza || !arrivo || !/^[a-zA-Z0-9_-]+$/.test(partenza) || !/^[a-zA-Z0-9_-]+$/.test(arrivo)) {
        return res.status(400).json({ error: 'Partenza o arrivo non validi.' });
    }

    if (!data || !/^\d{2}\/\d{2}\/\d{4}$/.test(data)) {
        return res.status(400).json({ error: 'Formato data non valido. Usa DD/MM/YYYY.' });
    }

    if (!idCorsa || typeof idCorsa !== 'string') {
        return res.status(400).json({ error: 'ID Corsa non valido.' });
    }

    idCorsa = idCorsa.trim();
    if (!/^[a-zA-Z0-9_\-]+$/.test(idCorsa)) {
        return res.status(400).json({ error: 'ID Corsa non valido.' });
    }

    const cacheKey = `details_${partenza}_${arrivo}_${idCorsa}_${data}`;
    if (cache.has(cacheKey)) {
        return res.json(cache.get(cacheKey));
    }

    try {
        const fermate = await dedupe(cacheKey, async () => {
            const sessionKey = `session_${partenza}_${arrivo}_${data}`;
            let cookies = cache.get(sessionKey);

            // Tentativo rapido con il cookie ASP.NET già in cache (~500ms)
            if (cookies) {
                const detailRes = await astHttp.get(`${AST_DETAILS_URL}?id=${encodeURIComponent(idCorsa)}`, {
                    headers: { Cookie: cookies }
                });
                const parsed = extractDetailsRows(detailRes.data);
                if (parsed && parsed.length > 0) {
                    cache.set(cacheKey, parsed);
                    return parsed;
                }
            }

            // Fallback se la sessione è scaduta o non presente in cache
            const searchOutcome = await executeAstSearch(partenza, arrivo, data);
            cookies = searchOutcome.cookies;
            if (cookies) {
                cache.set(sessionKey, cookies, 600);
            }

            const detailRes = await astHttp.get(`${AST_DETAILS_URL}?id=${encodeURIComponent(idCorsa)}`, {
                headers: { Cookie: cookies }
            });
            const parsed = extractDetailsRows(detailRes.data);
            if (!parsed || parsed.length === 0) {
                throw new Error('Tabella fermate non trovata nella risposta AST');
            }

            cache.set(cacheKey, parsed);
            return parsed;
        });

        res.json(fermate);
    } catch (error) {
        console.error('Errore dettagli:', error.message);
        res.status(500).json({ error: 'Impossibile recuperare i dettagli. Riprova.' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Proxy AST in esecuzione sulla porta ${PORT}`);
});