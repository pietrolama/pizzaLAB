// calcolatore-engine.js
// Motore logico del calcolatore impasto di PizzaLab, estratto dal vecchio sito
// e ripulito da ogni dipendenza dal DOM: solo funzioni pure (input -> output),
// pronte per essere collegate a qualunque nuova interfaccia. Nessun
// document.getElementById, nessun localStorage, nessuna manipolazione di UI.

// Metodi di impasto disponibili per ogni tipo di pizza.
export const metodiPerPizza = {
    napoletana: ['diretto'],
    romana: ['diretto'],
    pala: ['diretto', 'biga'],
    contemporanea: ['diretto', 'biga', 'poolish', 'lievito_madre', 'biga_poolish'],
    padellino: ['diretto'],
    teglia: ['diretto', 'biga', 'poolish', 'lievito_madre', 'biga_poolish'],
};

// Composizione della ricetta per tipo di pizza, in percentuale sul peso della
// farina (percentuali panificatorie). La napoletana segue il disciplinare AVPN:
// solo farina, acqua, sale e lievito, senza zucchero né olio.
export const COMPOSIZIONE_PER_PIZZA = {
    napoletana: { sale: 3, zucchero: 0, olio: 0 },
    romana: { sale: 2.5, zucchero: 1.3, olio: 3.2 },
    contemporanea: { sale: 2.5, zucchero: 1.3, olio: 3.2 },
    pala: { sale: 2.8, zucchero: 1.3, olio: 3.2 },
    padellino: { sale: 2.5, zucchero: 1.3, olio: 3.2 },
    teglia: { sale: 2, zucchero: 1.3, olio: 3.2 },
};

const COMPOSIZIONE_DEFAULT = { sale: 2, zucchero: 1.3, olio: 3.2 };

// Idratazione propria dei prefermenti, come frazione del loro peso di farina.
// La biga è un impasto sodo (44%), il poolish è liquido in parti uguali (100%).
// Sono esportate perché la validazione le usa per verificare che l'acqua dei
// prefermenti non superi l'acqua totale della ricetta.
export const IDRATAZIONE_BIGA = 0.44;
export const IDRATAZIONE_POOLISH = 1.0;

export function composizionePizza(tipoPizza) {
    return COMPOSIZIONE_PER_PIZZA[tipoPizza] ?? COMPOSIZIONE_DEFAULT;
}

// Peso impasto (g) per una teglia in base alle dimensioni e allo spessore
// desiderato: superficie (cm²) ÷ 2 dà il peso per uno spessore medio;
// la rettifica di ±100g adegua per una base più sottile o più alta.
// Esempio verificato: teglia 40x60 -> sottile 1100g, media 1200g, alta 1300g.
// La rettifica è additiva, quindi su teglie molto piccole potrebbe portare il
// peso a zero o sotto: il risultato viene limitato a un minimo praticabile.
export function calcolaPesoTeglia(base, altezza, spessore) {
    const b = Number(base);
    const h = Number(altezza);
    if (!Number.isFinite(b) || !Number.isFinite(h) || b <= 0 || h <= 0) return 0;

    const areaSuPer2 = (b * h) / 2;
    const rettificaSpessore = { sottile: -100, media: 0, alta: 100 };
    const peso = areaSuPer2 + (rettificaSpessore[spessore] ?? 0);

    // Sotto i 50 g non si stende una base: si torna al peso senza rettifica.
    return peso < 50 ? Math.max(areaSuPer2, 0) : peso;
}

// Quantità di lievito fresco (g) necessaria, in funzione di massa d'impasto,
// idratazione, sale/grassi (in % sul peso farina), tempi e temperatura.
// usaTeglia (bool) applica la correzione valida per Teglia e Pala: entrambe
// sono un'unica massa d'impasto stesa e sottile, a differenza dei panetti
// tondi, quindi fermentano più lentamente.
//
// ATTENZIONE: questa formula è EMPIRICA. Non deriva da un modello cinetico,
// è stata ricavata sul campo e le sue costanti non hanno un significato
// teorico. Va trattata come una curva interpolata, non come una legge.
//
// Inviluppo entro cui è stata verificata:
//   - temperatura   15-35 °C   (fuori, vedi la nota su fattoreTemperatura)
//   - tempo          8-72 h
//   - idratazione   40-110 %   (limite duro 23-114, vedi sotto)
//
// Riscontri esterni, per chi dovesse rimetterci mano:
//   - le dosi cadono dentro l'inviluppo del disciplinare AVPN (0,06-1,88 g di
//     lievito fresco per kg di farina, lievitazione raccomandata 8-24 h) in
//     tutto l'intervallo 10-24 h fra i 18 e i 25 °C;
//   - la risposta alla temperatura implica un Q10 fra 2 e 3, che è il valore
//     riportato in letteratura per il lievito in impasto fra 18 e 30 °C.
// Entrambi sono congelati in test/lievito.test.mjs.
//
// Limiti noti e non corretti:
//   - il termine del sale, (1 + sale/200), è circa dieci volte più debole di
//     quanto riportato in letteratura. Oggi è innocuo perché il sale è una
//     costante per tipo di pizza e non varia mai; andrà rivisto il giorno che
//     diventasse un valore modificabile dall'utente;
//   - il termine dei grassi non ha riscontri: a queste percentuali l'effetto
//     reale è trascurabile in entrambe le direzioni;
//   - il polinomio dell'idratazione ha un minimo intorno al 69% e risale sopra,
//     cioè sostiene che un impasto molto idratato richieda più lievito. Nessuna
//     fonte lo conferma; è probabilmente un artefatto dell'interpolazione
//     quadratica. L'effetto pratico resta contenuto (+14% all'85%);
//   - sopra i ~35 °C la formula continua ad accelerare, mentre l'attività del
//     lievito in realtà raggiunge un massimo e poi cala.
//
// L'intervallo di idratazione entro cui il polinomio al denominatore
// (4.2·i − 80 − 0.0305·i²) resta positivo: fuori da qui la formula cambia segno
// e non ha più significato fisico. Le radici sono ~22.83% e ~114.87%.
export const IDRATAZIONE_VALIDA_LIEVITO = { min: 23, max: 114 };

// --- Risposta alla temperatura ---
//
// La versione precedente elevava i gradi Celsius alla 2.5. Fra i 20 e i 30 °C
// quella curva è ottima: implica un Q10 fra 2.1 e 2.8 e una variazione di circa
// l'11% per grado, entrambi dentro i valori riportati in letteratura per il
// lievito in impasto. Fuori da lì però degenera, perché una legge di potenza
// sui Celsius deve divergere avvicinandosi allo zero: implicava un Q10 di 4.6
// a 12 °C e di 22.9 a 4 °C, e a 0 °C restituiva infinito. In pratica, per una
// cucina a 10 °C chiedeva 9.5 g di lievito per kg di farina, cinque volte il
// massimo previsto dal disciplinare AVPN.
//
// Qui si usa la forma corretta di un Q10 — esponenziale — resa tangente alla
// curva precedente nel punto di ancoraggio, così dove il modello era già
// validato i risultati coincidono (scarto sotto il 5% fra 18 e 25 °C) mentre al
// freddo la pendenza resta costante all'11.4% per grado invece di impennarsi.
//
// Effetto collaterale utile: il modello smette di contraddirsi sul frigorifero.
// Questa legge dà un rallentamento di 7.7x a 4 °C, vicino al fattore 10 usato
// empiricamente per convertire le ore di frigo, contro i 71x della precedente.
export const TEMPERATURA_RIFERIMENTO = 22;
export const Q10_LIEVITO = Math.exp(10 * 2.5 / TEMPERATURA_RIFERIMENTO);

// Teglia e pala sono un'unica massa stesa e sottile, quindi risentono di più
// dell'ambiente e fermentano più lentamente dei panetti tondi. È lo stesso
// rallentamento implicito nella legge precedente (0.75^2.5), mantenuto come
// fattore costante: con un'esponenziale moltiplicare i gradi non è più una
// trasformazione neutra e renderebbe la correzione dipendente dalla temperatura.
const FATTORE_TEGLIA = Math.pow(0.75, 2.5);

/**
 * Fattore di velocità della fermentazione alla temperatura data.
 * Valore più alto = fermentazione più rapida = meno lievito necessario.
 */
export function fattoreTemperatura(temperatura, usaTeglia = false) {
    const T = Number(temperatura);
    if (!Number.isFinite(T)) return null;

    const base = Math.pow(TEMPERATURA_RIFERIMENTO, 2.5)
        * Math.pow(Q10_LIEVITO, (T - TEMPERATURA_RIFERIMENTO) / 10);
    return usaTeglia ? base * FATTORE_TEGLIA : base;
}

export function calcolaLievito(numPanetti, pesoPanetto, idratazione, sale, grassi, tempoLievitazione, oreFrigo, temperaturaAmbiente, usaTeglia) {
    const fattoreTemp = fattoreTemperatura(temperaturaAmbiente, Boolean(usaTeglia));
    const fattoreCrescitaLievito = 0.005;

    const tempoLievitazioneCorretto = tempoLievitazione - (9 * oreFrigo / 10);

    // Casi degeneri: la formula richiede un tempo utile positivo e un'idratazione
    // entro l'intervallo di validità del polinomio. Restituire null (anziché 0)
    // distingue "non calcolabile" da "zero lievito". La temperatura non ha più
    // bisogno di essere positiva: l'esponenziale resta finita a qualunque valore.
    if (fattoreTemp === null || fattoreTemp <= 0) return null;
    if (!Number.isFinite(tempoLievitazioneCorretto) || tempoLievitazioneCorretto <= 0) return null;
    if (!Number.isFinite(idratazione)
        || idratazione < IDRATAZIONE_VALIDA_LIEVITO.min
        || idratazione > IDRATAZIONE_VALIDA_LIEVITO.max) return null;
    if (!Number.isFinite(numPanetti) || !Number.isFinite(pesoPanetto)) return null;

    const forzaLievitoSpecifica = 2250 * (1 + sale / 200) * (1 + grassi / 300)
        / ((4.2 * idratazione - 80 - 0.0305 * idratazione * idratazione) * fattoreTemp * Math.pow(tempoLievitazioneCorretto, 1.2));
    const pesoImpasto = numPanetti * pesoPanetto;
    const quantitaFarinaImpasto = 100000 * pesoImpasto / (idratazione * (sale + grassi) + 1000 * (idratazione + 100));
    const lievitoNecessarioImpasto = (quantitaFarinaImpasto * forzaLievitoSpecifica - fattoreCrescitaLievito);

    if (!Number.isFinite(lievitoNecessarioImpasto)) return null;
    return Math.max(lievitoNecessarioImpasto, 0);
}

// Metodo Diretto: { pesoPanetto, idratazioneTotale, numPanetti, tempoLievitazioneTotale,
// oreFrigo, temperaturaAmbiente, tipoPizza } -> ricetta completa.
export function calcolaImpastoDiretto({
    pesoPanetto,
    idratazioneTotale,
    numPanetti,
    tempoLievitazioneTotale,
    tempoLievTotale,
    oreFrigo = 0,
    temperaturaAmbiente,
    tipoPizza
}) {
    // La correzione termica si applica a Teglia e Pala.
    const inTeglia = tipoPizza === 'teglia' || tipoPizza === 'pala';
    const tempoTotale = tempoLievitazioneTotale ?? tempoLievTotale ?? 8;

    let tempoLievitazioneEffettivo = tempoTotale;
    if (oreFrigo > 0) {
        tempoLievitazioneEffettivo = tempoTotale - (9 * oreFrigo / 10);
    }
    const massa = tempoLievitazioneEffettivo * 10 / 100;
    const apretto = tempoLievitazioneEffettivo - massa;

    // Percentuali panificatorie (sul peso della farina) per il tipo di pizza
    // scelto: la napoletana non prevede zucchero né olio.
    const { sale: salePercentuale, zucchero: zuccheroPercentuale, olio: olioPercentuale } =
        composizionePizza(tipoPizza);
    const grassiPercentuale = olioPercentuale;

    // Bilancio di massa: il peso richiesto per il panetto è quello dell'impasto
    // finito, quindi la farina va ricavata dividendo per la somma di TUTTE le
    // percentuali (acqua, sale, zucchero, olio), non della sola acqua. Senza
    // questo, sale/zucchero/olio si sommavano al totale e il panetto reale
    // pesava circa il 4% in più di quello richiesto.
    const sommaPercentuali = 100 + idratazioneTotale + salePercentuale
        + zuccheroPercentuale + olioPercentuale;
    const pesoFarina = (100 * pesoPanetto * numPanetti) / sommaPercentuali;
    const pesoAcqua = idratazioneTotale * pesoFarina / 100;
    const pesoSale = salePercentuale * pesoFarina / 100;
    const pesoZucchero = zuccheroPercentuale * pesoFarina / 100;
    const pesoOlio = olioPercentuale * pesoFarina / 100;

    // `null` significa "non calcolabile con questi input" (tempo utile o
    // temperatura non positivi, idratazione fuori scala): va propagato perché
    // l'interfaccia possa avvertire invece di mostrare uno zero ingannevole.
    const lievito = calcolaLievito(
        numPanetti, pesoPanetto, idratazioneTotale,
        salePercentuale, grassiPercentuale,
        tempoTotale, oreFrigo, temperaturaAmbiente, inTeglia
    );

    return {
        numPanetti: numPanetti.toFixed(0),
        pesoPanetto: pesoPanetto.toFixed(0),
        massa: massa.toFixed(0),
        apretto: apretto.toFixed(0),
        tempoLievitazioneEffettivo: tempoLievitazioneEffettivo.toFixed(0),
        pesoFarina: pesoFarina.toFixed(2),
        pesoAcqua: pesoAcqua.toFixed(2),
        pesoSale: pesoSale.toFixed(2),
        pesoLievito: lievito === null ? null : lievito.toFixed(2),
        pesoZucchero: pesoZucchero.toFixed(2),
        pesoOlio: pesoOlio.toFixed(2),
        lievitoCalcolabile: lievito !== null,
    };
}

// Farina totale a partire dal peso dell'impasto finito, tenendo conto di tutte
// le percentuali panificatorie e non della sola acqua (vedi nota in
// calcolaImpastoDiretto sul bilancio di massa).
function farinaTotaleDaImpasto(pesoPanetto, numPanetti, idratazioneTotale, comp) {
    const sommaPercentuali = 100 + idratazioneTotale + comp.sale + comp.zucchero + comp.olio;
    return (100 * pesoPanetto * numPanetti) / sommaPercentuali;
}

// Metodo Biga: { pesoPanetto, idratazioneTotale, percentualeBiga, numPanetti } -> ricetta.
export function calcolaImpastoBiga({ pesoPanetto, idratazioneTotale, percentualeBiga, numPanetti, tipoPizza }) {
    const comp = composizionePizza(tipoPizza);
    const pesoTotaleFarina = farinaTotaleDaImpasto(pesoPanetto, numPanetti, idratazioneTotale, comp);
    const pesoFarinaBiga = pesoTotaleFarina * (percentualeBiga / 100);
    const pesoAcquaBiga = pesoFarinaBiga * IDRATAZIONE_BIGA;
    const pesoLievitoBiga = pesoFarinaBiga * 0.01;
    const pesoFarinaPrincipale = pesoTotaleFarina - pesoFarinaBiga;
    const pesoAcquaPrincipale = (pesoTotaleFarina * (idratazioneTotale / 100)) - pesoAcquaBiga;

    const sale = comp.sale * pesoTotaleFarina / 100;
    const zucchero = comp.zucchero * pesoTotaleFarina / 100;
    const olio = comp.olio * pesoTotaleFarina / 100;

    return {
        numPanetti: numPanetti.toFixed(0),
        pesoPanetto: pesoPanetto.toFixed(0),
        pesoFarina: pesoFarinaPrincipale.toFixed(2),
        pesoFarinaPrincipale: pesoFarinaPrincipale.toFixed(2),
        pesoAcqua: pesoAcquaPrincipale.toFixed(2),
        pesoAcquaPrincipale: pesoAcquaPrincipale.toFixed(2),
        pesoSale: sale.toFixed(2),
        pesoAcquaBiga: pesoAcquaBiga.toFixed(2),
        pesoFarinaBiga: pesoFarinaBiga.toFixed(2),
        pesoLievitoBiga: pesoLievitoBiga.toFixed(2),
        pesoZucchero: zucchero.toFixed(2),
        pesoOlio: olio.toFixed(2),
    };
}

// Metodo Poolish: { pesoPanetto, idratazioneTotale, percentualePoolish, numPanetti } -> ricetta.
export function calcolaImpastoPoolish({ pesoPanetto, idratazioneTotale, percentualePoolish, numPanetti, tipoPizza }) {
    const comp = composizionePizza(tipoPizza);
    const pesoTotaleFarina = farinaTotaleDaImpasto(pesoPanetto, numPanetti, idratazioneTotale, comp);
    const pesoFarinaPoolish = pesoTotaleFarina * (percentualePoolish / 100);
    const pesoAcquaPoolish = pesoFarinaPoolish * IDRATAZIONE_POOLISH;
    const pesoLievitoPoolish = pesoFarinaPoolish * 0.001;
    const pesoFarinaPrincipale = pesoTotaleFarina - pesoFarinaPoolish;
    const pesoAcquaPrincipale = (pesoTotaleFarina * (idratazioneTotale / 100)) - pesoAcquaPoolish;

    const sale = comp.sale * pesoTotaleFarina / 100;
    const zucchero = comp.zucchero * pesoTotaleFarina / 100;
    const olio = comp.olio * pesoTotaleFarina / 100;

    return {
        numPanetti: numPanetti.toFixed(0),
        pesoPanetto: pesoPanetto.toFixed(0),
        pesoFarina: pesoFarinaPrincipale.toFixed(2),
        pesoFarinaPrincipale: pesoFarinaPrincipale.toFixed(2),
        pesoAcqua: pesoAcquaPrincipale.toFixed(2),
        pesoAcquaPrincipale: pesoAcquaPrincipale.toFixed(2),
        pesoSale: sale.toFixed(2),
        pesoAcquaPoolish: pesoAcquaPoolish.toFixed(2),
        pesoFarinaPoolish: pesoFarinaPoolish.toFixed(2),
        pesoLievitoPoolish: pesoLievitoPoolish.toFixed(2),
        pesoZucchero: zucchero.toFixed(2),
        pesoOlio: olio.toFixed(2),
    };
}

// Metodo Lievito Madre: { pesoPanetto, idratazioneTotale, percentualePastaMadre, numPanetti } -> ricetta.
export function calcolaImpastoLievitoMadre({ pesoPanetto, idratazioneTotale, percentualePastaMadre, numPanetti, tipoPizza }) {
    const comp = composizionePizza(tipoPizza);
    const pesoTotaleImpasto = pesoPanetto * numPanetti;
    const pesoPastaMadreFinale = (percentualePastaMadre / 100) * pesoTotaleImpasto;

    const farinaPastaMadre = pesoPastaMadreFinale * (2 / 3);
    const acquaPastaMadre = pesoPastaMadreFinale * (1 / 3);

    // Come per gli altri metodi, la farina si ricava dal peso finito tenendo
    // conto anche di sale, zucchero e olio. Qui però sale/zucchero/olio si
    // calcolano sulla farina COMPLESSIVA (principale + quella già contenuta
    // nella pasta madre), quindi la quota che spetta alla pasta madre va
    // sottratta dalla massa ancora da distribuire.
    const additiviPercentuali = comp.sale + comp.zucchero + comp.olio;
    const sommaPercentuali = 100 + idratazioneTotale + additiviPercentuali;
    const farinaPrincipale =
        (100 * (pesoTotaleImpasto - pesoPastaMadreFinale) - additiviPercentuali * farinaPastaMadre)
        / sommaPercentuali;
    const acquaPrincipale = farinaPrincipale * (idratazioneTotale / 100);

    const farinaComplessiva = farinaPrincipale + farinaPastaMadre;
    const pesoZucchero = comp.zucchero * farinaComplessiva / 100;
    const pesoOlio = comp.olio * farinaComplessiva / 100;
    const pesoSale = comp.sale * farinaComplessiva / 100;

    const pastaMadreIniziale = pesoPastaMadreFinale / 6.25;
    const farinaRinfresco1 = pastaMadreIniziale;
    const acquaRinfresco1 = pastaMadreIniziale * 0.5;
    const farinaRinfresco2 = pastaMadreIniziale * 2.5;
    const acquaRinfresco2 = farinaRinfresco2 * 0.5;

    return {
        numPanetti: numPanetti.toFixed(0),
        pesoPanetto: pesoPanetto.toFixed(0),
        pesoFarinaPrincipale: farinaPrincipale.toFixed(2),
        pesoAcquaPrincipale: acquaPrincipale.toFixed(2),
        pesoSale: pesoSale.toFixed(2),
        pesoZucchero: pesoZucchero.toFixed(2),
        pesoOlio: pesoOlio.toFixed(2),
        pesoLievitoMadre: pesoPastaMadreFinale.toFixed(2),
        pesoPastaMadreFinale: pesoPastaMadreFinale.toFixed(2),
        farinaPastaMadre: farinaPastaMadre.toFixed(2),
        acquaPastaMadre: acquaPastaMadre.toFixed(2),
        farinaRinfresco1: farinaRinfresco1.toFixed(2),
        acquaRinfresco1: acquaRinfresco1.toFixed(2),
        farinaRinfresco2: farinaRinfresco2.toFixed(2),
        acquaRinfresco2: acquaRinfresco2.toFixed(2),
    };
}

// Metodo Biga + Poolish: { pesoPanetto, idratazioneTotale, percentualeBiga, percentualePoolish, numPanetti } -> ricetta.
export function calcolaImpastoBigaPoolish({ pesoPanetto, idratazioneTotale, percentualeBiga, percentualePoolish, numPanetti, tipoPizza }) {
    const comp = composizionePizza(tipoPizza);
    const pesoTotaleFarina = farinaTotaleDaImpasto(pesoPanetto, numPanetti, idratazioneTotale, comp);
    const pesoFarinaBiga = pesoTotaleFarina * (percentualeBiga / 100);
    const pesoAcquaBiga = pesoFarinaBiga * IDRATAZIONE_BIGA;
    const pesoLievitoBiga = pesoFarinaBiga * 0.01;
    const pesoFarinaPoolish = pesoTotaleFarina * (percentualePoolish / 100);
    const pesoAcquaPoolish = pesoFarinaPoolish * IDRATAZIONE_POOLISH;
    const pesoLievitoPoolish = pesoFarinaPoolish * 0.001;
    const pesoFarinaPrincipale = pesoTotaleFarina - (pesoFarinaBiga + pesoFarinaPoolish);
    const pesoAcquaPrincipale = (pesoTotaleFarina * (idratazioneTotale / 100)) - (pesoAcquaBiga + pesoAcquaPoolish);

    const sale = comp.sale * pesoTotaleFarina / 100;
    const zucchero = comp.zucchero * pesoTotaleFarina / 100;
    const olio = comp.olio * pesoTotaleFarina / 100;

    return {
        numPanetti: numPanetti.toFixed(0),
        pesoPanetto: pesoPanetto.toFixed(0),
        pesoFarinaPrincipale: pesoFarinaPrincipale.toFixed(2),
        pesoAcquaPrincipale: pesoAcquaPrincipale.toFixed(2),
        pesoSale: sale.toFixed(2),
        pesoAcquaPoolish: pesoAcquaPoolish.toFixed(2),
        pesoFarinaPoolish: pesoFarinaPoolish.toFixed(2),
        pesoLievitoPoolish: pesoLievitoPoolish.toFixed(2),
        pesoZucchero: zucchero.toFixed(2),
        pesoOlio: olio.toFixed(2),
        pesoAcquaBiga: pesoAcquaBiga.toFixed(2),
        pesoFarinaBiga: pesoFarinaBiga.toFixed(2),
        pesoLievitoBiga: pesoLievitoBiga.toFixed(2),
    };
}

// Converte i dati calcolati (chiavi diverse per ogni metodo) nei totali per
// macro-ingrediente (farina, acqua, sale, zucchero, olio, lievito) riferiti
// all'intero impasto, utile per calcoli nutrizionali a valle.
export function estraiTotaliMacro(tipoImpasto, dati) {
    const n = (v) => parseFloat(v) || 0;
    switch (tipoImpasto) {
        case 'diretto':
            return {
                farina: n(dati.pesoFarina), acqua: n(dati.pesoAcqua), sale: n(dati.pesoSale),
                zucchero: n(dati.pesoZucchero), olio: n(dati.pesoOlio), lievito: n(dati.pesoLievito),
            };
        case 'biga':
            return {
                farina: n(dati.pesoFarinaPrincipale) + n(dati.pesoFarinaBiga),
                acqua: n(dati.pesoAcquaPrincipale) + n(dati.pesoAcquaBiga),
                sale: n(dati.pesoSale), zucchero: n(dati.pesoZucchero), olio: n(dati.pesoOlio),
                lievito: n(dati.pesoLievitoBiga),
            };
        case 'poolish':
            return {
                farina: n(dati.pesoFarinaPrincipale) + n(dati.pesoFarinaPoolish),
                acqua: n(dati.pesoAcquaPrincipale) + n(dati.pesoAcquaPoolish),
                sale: n(dati.pesoSale), zucchero: n(dati.pesoZucchero), olio: n(dati.pesoOlio),
                lievito: n(dati.pesoLievitoPoolish),
            };
        case 'lievito_madre':
            // Il lievito madre è fermentazione selvaggia: la sua massa (farina+acqua)
            // è già conteggiata in farinaPastaMadre/acquaPastaMadre, non c'è un
            // peso di "lievito" aggiuntivo da sommare.
            return {
                farina: n(dati.pesoFarinaPrincipale) + n(dati.farinaPastaMadre),
                acqua: n(dati.pesoAcquaPrincipale) + n(dati.acquaPastaMadre),
                sale: n(dati.pesoSale), zucchero: n(dati.pesoZucchero), olio: n(dati.pesoOlio),
                lievito: 0,
            };
        case 'biga_poolish':
            return {
                farina: n(dati.pesoFarinaPrincipale) + n(dati.pesoFarinaBiga) + n(dati.pesoFarinaPoolish),
                acqua: n(dati.pesoAcquaPrincipale) + n(dati.pesoAcquaBiga) + n(dati.pesoAcquaPoolish),
                sale: n(dati.pesoSale), zucchero: n(dati.pesoZucchero), olio: n(dati.pesoOlio),
                lievito: n(dati.pesoLievitoBiga) + n(dati.pesoLievitoPoolish),
            };
        default:
            return null;
    }
}

// --- Pianificazione oraria ---
const MINUTO_MS = 60_000;
const MINUTI_IMPASTO = 30;
const MINUTI_STESURA = 10;

const AZIONI_PIANO = {
    biga: ['Prepara la biga e lasciala maturare.', 'Prepare the biga and let it ferment.'],
    poolish: ['Prepara il poolish e lascialo maturare.', 'Prepare the poolish and let it ferment.'],
    rinfresco: ['Rinfresca il lievito madre; usalo quando è maturo.', 'Refresh the starter; use it when ripe.'],
    autolisi: ['Fai partire l’autolisi.', 'Start autolyse.'],
    impasto: ["Prepara l’impasto.", 'Mix and knead the dough.'],
    puntata: ['Inizia la lievitazione in massa (puntata).', 'Start bulk fermentation.'],
    frigo: ["Metti l’impasto in frigorifero.", 'Put the dough in the refrigerator.'],
    fuori_frigo: ["Togli l’impasto dal frigorifero e lascialo riposare a temperatura ambiente.", 'Remove the dough from the refrigerator and let it rest at room temperature.'],
    appretto: ['Fai lo staglio e inizia l’appretto.', 'Divide the dough and start final proofing.'],
    stesura: ['Stendi e condisci la pizza.', 'Stretch and top the pizza.'],
    infornata: ['Inforna adesso.', 'Bake now.'],
};

function fase(id, minuti) {
    return { id, minuti };
}

export function minutiAutolisi(idratazione) {
    if (!Number.isFinite(idratazione) || idratazione < 70) return 0;
    if (idratazione < 75) return 30;
    return idratazione < 80 ? 45 : 60;
}

// Le durate del piano sono minuti reali. Il fattore termico del frigo
// appartiene solo alla formula del lievito, non all'orologio.
export function fasiCronoprogramma(metodo, parametri = {}) {
    let fermentazione;
    let prefermenti = [];
    let autolisi = 0;
    if (metodo === 'diretto') {
        const { oreTotali, oreFrigo = 0 } = parametri;
        if (!Number.isFinite(oreTotali) || !Number.isFinite(oreFrigo)
            || oreTotali <= 0 || oreFrigo < 0 || oreFrigo >= oreTotali) return null;
        autolisi = minutiAutolisi(parametri.idratazioneTotale);
        const frigo = Math.round(oreFrigo * 60);
        const ambiente = Math.round(oreTotali * 60) - frigo;
        if (ambiente < 1) return null;
        const puntata = Math.round(ambiente * 0.1);
        // Il breve riposo fuori frigo è parte del tempo a temperatura ambiente.
        const ripresa = frigo > 0 ? Math.min(30, Math.floor((ambiente - puntata) / 2)) : 0;
        fermentazione = [
            fase('puntata', puntata),
            ...(frigo > 0 ? [fase('frigo', frigo), fase('fuori_frigo', ripresa)] : []),
            fase('appretto', ambiente - puntata - ripresa),
        ];
    } else {
        const { percentualeBiga = 30, percentualePoolish = 20, percentualePastaMadre = 20 } = parametri;
        let percentuale;
        let madre = false;
        switch (metodo) {
            case 'biga':
                prefermenti = [fase('biga', 16 * 60)];
                percentuale = percentualeBiga;
                break;
            case 'poolish':
                prefermenti = [fase('poolish', 12 * 60)];
                percentuale = percentualePoolish;
                break;
            case 'lievito_madre':
                prefermenti = [fase('rinfresco', 8 * 60)];
                percentuale = percentualePastaMadre;
                madre = true;
                break;
            case 'biga_poolish':
                // Maturano in parallelo e sono pronti entrambi all'impasto.
                prefermenti = [fase('biga', 16 * 60), fase('poolish', 12 * 60)];
                percentuale = (percentualeBiga + percentualePoolish) / 2;
                break;
            default:
                return null;
        }
        // Mantiene le stime precedenti per la fermentazione dell'impasto
        // finale, esplicitando al loro interno puntata e appretto.
        const ore = percentuale <= 30 ? 6 : percentuale >= 70 ? 3 : 4.5;
        const totale = Math.round((ore + (madre ? 1 : 0)) * 60);
        fermentazione = [fase('puntata', 60), fase('appretto', totale - 60)];
    }
    return {
        prefermenti,
        fasi: [...(autolisi ? [fase('autolisi', autolisi)] : []),
            fase('impasto', MINUTI_IMPASTO), ...fermentazione,
            fase('stesura', MINUTI_STESURA), fase('infornata', 0)],
    };
}

export function creaCronoprogramma(infornata, tempistica, locale = 'it') {
    if (!tempistica?.fasi?.length || !Number.isFinite(infornata?.getTime())) return [];
    let corrente = infornata.getTime();
    const passo = ({ id, minuti }, istante) => ({
        id, time: new Date(istante), durationMinutes: minuti,
        action: AZIONI_PIANO[id][locale === 'en' ? 1 : 0],
    });
    const sequenza = new Array(tempistica.fasi.length);
    for (let i = tempistica.fasi.length - 1; i >= 0; i--) {
        const fase = tempistica.fasi[i];
        corrente -= fase.minuti * MINUTO_MS;
        sequenza[i] = passo(fase, corrente);
    }
    return [
        ...tempistica.prefermenti.map(fase => passo(fase, corrente - fase.minuti * MINUTO_MS)),
        ...sequenza,
    ].sort((a, b) => a.time - b.time);
}

export function primaInfornataDisponibile(tempistica, adesso = new Date()) {
    if (!tempistica?.fasi?.length || !Number.isFinite(adesso?.getTime())) return null;
    const durata = tempistica.fasi.reduce((tot, fase) => tot + fase.minuti, 0)
        + Math.max(0, ...tempistica.prefermenti.map(fase => fase.minuti));
    const primaOraUtile = adesso.getTime() + durata * MINUTO_MS;
    const infornata = new Date(adesso);
    infornata.setHours(20, 0, 0, 0);
    while (infornata.getTime() < primaOraUtile) infornata.setDate(infornata.getDate() + 1);
    return infornata;
}

export function calculatePlanDiretto(infornata, oreTotali, oreFrigo, locale = 'it') {
    return creaCronoprogramma(infornata, fasiCronoprogramma('diretto', { oreTotali, oreFrigo }), locale);
}

export function calculatePlanBiga(infornata, percentualeBiga, locale = 'it') {
    return creaCronoprogramma(infornata, fasiCronoprogramma('biga', { percentualeBiga }), locale);
}

export function calculatePlanPoolish(infornata, percentualePoolish, locale = 'it') {
    return creaCronoprogramma(infornata, fasiCronoprogramma('poolish', { percentualePoolish }), locale);
}

export function calculatePlanLievitoMadre(infornata, percentualePastaMadre, locale = 'it') {
    return creaCronoprogramma(infornata, fasiCronoprogramma('lievito_madre', { percentualePastaMadre }), locale);
}

export function calculatePlanBigaPoolish(infornata, percentualeBiga, percentualePoolish, locale = 'it') {
    return creaCronoprogramma(infornata, fasiCronoprogramma('biga_poolish', { percentualeBiga, percentualePoolish }), locale);
}
