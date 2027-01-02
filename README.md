# NAV-IA (prototipo en probas)

Páxina web para o móbil que avisa con sons, vibración e voz do que hai diante de quen camiña. Está pensada para persoas cegas ou con baixa visión.

**Non está lista para usarse na rúa sen axuda.** Non substitúe o bastón nin o can guía. Úsase sempre con alguén ao lado que vexa.

Non detecta escaleiras, portas de cristal nin moitos bordos de beirarrúa. Non sabe se vén tráfico nin se o semáforo está en verde. O silencio non significa que o camiño estea libre.

## Versións

Escóllese ao final da páxina, en «Versión». A páxina lembra a última escollida nese móbil.

- **v0.20:** a estable de probas. Sae por defecto.
- **X.0.10, experimental:** engade avisos de bordos, relevo no chan, escaleiras e semáforos. Falla máis e próbase só con alguén ao lado que vexa. Nunca se cruza polo que diga.

## Estado

O modelo de distancias está en `live/`: `v8-calle-gpu.json` para WebGPU e `v8-calle-cpu-1.json` e `v8-calle-cpu-2.json` para a CPU.

Sen probar aínda nun iPhone real.

## Privacidade

As imaxes procésanse no móbil. «Gravar paseo» garda imaxes e datos só no móbil ata que a persoa os descarga ou os borra. A posición GPS só se garda se se activa nos axustes.

## Documentos

- [Guía para quen a proba e para quen acompaña](GUIA.md)
- [Licenzas de terceiros](LICENZAS.md)
