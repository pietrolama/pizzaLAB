import test from 'node:test';
import assert from 'node:assert/strict';
import {
    calculatePlanDiretto, calculatePlanBiga, calculatePlanPoolish,
    calculatePlanLievitoMadre, calculatePlanBigaPoolish,
    creaCronoprogramma, fasiCronoprogramma, primaInfornataDisponibile,
} from '../js/calcolatore-engine.js';
import { generaProcedura } from '../js/procedura-engine.js';
import { generaTestoICS } from '../js/calendar-export.js';

const cottura = new Date('2026-12-06T20:00:00+01:00');
const ora = 3_600_000;
const t = (piano, id) => piano.find(fase => fase.id === id).time;
const oreTra = (piano, prima, dopo) => (t(piano, dopo) - t(piano, prima)) / ora;

test('diretto: zero ore in frigo rimane zero e 24 h sono 24 h reali', () => {
    const piano = calculatePlanDiretto(cottura, 24, 0);
    assert.ok(!piano.some(fase => fase.id.includes('frigo')));
    assert.equal(oreTra(piano, 'puntata', 'stesura'), 24);
    assert.equal(oreTra(piano, 'impasto', 'puntata'), 0.5);
    assert.equal(Number(t(piano, 'infornata')), Number(cottura));
});

test('diretto: entrata e uscita distano 18 h, ripresa e appretto rientrano nelle 24 h', () => {
    const piano = calculatePlanDiretto(cottura, 24, 18);
    assert.equal(oreTra(piano, 'frigo', 'fuori_frigo'), 18);
    assert.equal(oreTra(piano, 'fuori_frigo', 'appretto'), 0.5);
    assert.equal(oreTra(piano, 'puntata', 'stesura'), 24);
    assert.deepEqual(piano.map(fase => fase.time), piano.map(fase => fase.time).sort((a, b) => a - b));
    assert.deepEqual(calculatePlanDiretto(cottura, 8, 18), []);
    assert.deepEqual(calculatePlanDiretto(new Date('invalid'), 24, 18), []);
});

test('fasi e testo della ricetta concordano, inclusa l’autolisi', () => {
    const tempistica = fasiCronoprogramma('diretto', { oreTotali: 24, oreFrigo: 18, idratazioneTotale: 82 });
    const piano = creaCronoprogramma(cottura, tempistica);
    assert.equal(oreTra(piano, 'autolisi', 'impasto'), 1);
    const { passi } = generaProcedura({ tipoImpasto: 'diretto', tipoPizza: 'contemporanea', idratazioneTotale: 82, tempistica });
    assert.ok(passi.some(p => /autolisi.*1 h/.test(p)));
    assert.ok(passi.some(p => /frigorifero per 18 h/.test(p)));
    assert.ok(passi.some(p => /Appretto:.*4 h 54 min/.test(p)));
});

test('biga e poolish maturano in parallelo e sono pronti insieme', () => {
    const piano = calculatePlanBigaPoolish(cottura, 30, 20);
    assert.equal(oreTra(piano, 'biga', 'impasto'), 16);
    assert.equal(oreTra(piano, 'poolish', 'impasto'), 12);
    assert.equal(oreTra(piano, 'biga', 'poolish'), 4);
    assert.equal(oreTra(piano, 'puntata', 'appretto'), 1);
});

test('tutti gli indiretti hanno puntata, staglio/appretto, stesura e infornata', () => {
    for (const [calcola, prefermento, ore] of [
        [calculatePlanBiga, 'biga', 16],
        [calculatePlanPoolish, 'poolish', 12],
        [calculatePlanLievitoMadre, 'rinfresco', 8],
    ]) {
        const piano = calcola(cottura, 25, 'en');
        assert.equal(oreTra(piano, prefermento, 'impasto'), ore);
        assert.equal(oreTra(piano, 'puntata', 'appretto'), 1);
        assert.ok(t(piano, 'appretto') < t(piano, 'stesura'));
        assert.equal(piano.at(-1).action, 'Bake now.');
    }
});

test('la proposta automatica salta tutti i giorni che non bastano', () => {
    const adesso = new Date(2026, 11, 5, 14);
    const tempistica = fasiCronoprogramma('diretto', { oreTotali: 72, oreFrigo: 0 });
    const infornata = primaInfornataDisponibile(tempistica, adesso);
    assert.equal(infornata.getHours(), 20);
    assert.equal(infornata.getDate(), 8);
    assert.ok(creaCronoprogramma(infornata, tempistica)[0].time >= adesso);
    const giornoPrima = new Date(infornata);
    giornoPrima.setDate(giornoPrima.getDate() - 1);
    assert.ok(creaCronoprogramma(giornoPrima, tempistica)[0].time < adesso);
});

test('il calendario usa durata del frigo reale e non inventa un blocco di cottura di 30 min', () => {
    const piano = calculatePlanDiretto(cottura, 24, 18);
    const eventi = generaTestoICS(piano).split('BEGIN:VEVENT').slice(1);
    const frigo = eventi[piano.findIndex(fase => fase.id === 'frigo')];
    const estrai = (ev, chiave) => ev.match(new RegExp(`^${chiave}:(.+)$`, 'm'))?.[1];
    const dopoFrigo = eventi[piano.findIndex(fase => fase.id === 'fuori_frigo')];
    assert.equal(estrai(frigo, 'DTEND'), estrai(dopoFrigo, 'DTSTART'));
    assert.equal(estrai(eventi.at(-1), 'DTSTART'), '20261206T190000Z');
    assert.equal(estrai(eventi.at(-1), 'DTEND'), undefined);
});
