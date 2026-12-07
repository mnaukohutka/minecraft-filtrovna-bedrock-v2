# Filtrovna

**Inteligentní třídící blok pro Minecraft Bedrock Edition.**

Filtrovna přidává měděný filtrační blok s golemem uvnitř, nové zvuky a Mini Copper Golemy, kteří nosí předměty z truhel do filtru. Blok umí třídit podle vzorů ve filtrační truhle, řetězit se do řady a používat truhly, barely i násypky.

| | |
|---|---|
| **Verze** | 1.7.0 |
| **Minecraft Bedrock** | 1.26.60 |
| **Script API** | `@minecraft/server` 2.11.0 |
| **Autor** | mnaukohutka |
| **Balíček** | `Filtrovna.mcaddon` |

---

## Obsah

1. [Rychlý start](#rychlý-start)
2. [Filtrační blok](#filtrační-blok)
3. [Řada filtrů](#řada-filtrů)
4. [Násypky](#násypky)
5. [Golemové](#golemové)
6. [Zvuky](#zvuky)
7. [Instalace](#instalace)
8. [Použití](#použití)
9. [Příkazy](#příkazy)
10. [Výkon](#výkon)
11. [Technické údaje](#technické-údaje)
12. [Struktura projektu](#struktura-projektu)
13. [Řešení problémů](#řešení-problémů)
14. [Changelog](#changelog)
15. [Licence](#licence)

---

## Rychlý start

1. Vycrafti **Filtrovna** blok.
2. Postav ho tak, aby se sklo dívalo na tebe.
3. Za blok dej **filtrační truhlu** a do ní vzory.
4. Vlevo dej **vstupní truhlu** (nebo použij truhlu/násypku nad blokem).
5. Dolů dej **MATCH truhlu**.
6. Vpravo dej **NE truhlu**, nebo tam postav další filtr.
7. Vlož předměty do vstupu. Golem uvnitř začne třídit.

Bez filtrační truhly blok nefunguje. Vstupní a výstupní truhly jsou volitelné.

---

## Filtrační blok

### Rozložení

Pohled zepředu, hráč čelem ke sklu:

```
                 (za blokem)
               [ FILTR TRUHLA ]
                      |
   [ VSTUP ] --- [ FILTR ] --- [ NE ]
                      |
                  [ MATCH ]
```

| Pozice | Význam | Povinné |
|---|---|---|
| **za blokem** | filtrační truhla se vzory | ano |
| **vlevo** | vstupní truhla/násypka | ne |
| **nad blokem** | alternativní vstup | ne |
| **dole** | MATCH výstup | ne |
| **vpravo** | NE výstup | ne |

„Vlevo“ a „vpravo“ jsou z pohledu hráče, který stojí čelem ke sklu. Blok se otáčí podle hráče při postavení.

### Co blok umí

- **Třídí podle vzorů.** Když je filtrační truhla prázdná, projde všechno do MATCH. Když v ní je předmět, projdou jen stejné typy.
- **Sám si bere vstup.** Z truhly vlevo, z truhly/násypky nad blokem, z vnitřního bufferu nebo ze země vlevo.
- **Vkládá do výstupů.** MATCH dolů, NE vpravo. Může to být truhla, barel nebo násypka.
- **Vyhazuje, když není kam dát.** MATCH dolů pod blok, NE vpravo od bloku.
- **Zasekne se, když je výstup plný nebo blokovaný.** Po uvolnění pokračuje.
- **Předává NE dalšímu filtru** v řadě.
- **Pamatuje si stav** přes dynamické vlastnosti bloku i golema.

### Stavy bloku

| Stav | Význam | LED |
|---|---|---|
| `idle` | čeká na předmět | zelená |
| `processing` | kontroluje předmět | žlutá |
| `match` | ukládá do MATCH | modrá |
| `ne` | ukládá do NE | oranžová |
| `drop` | vyhazuje předmět | bílá |
| `stuck` | výstup je plný nebo blokovaný | červená, bliká |

### Pracovní cyklus

1. Blok zjistí předmět na vstupu.
2. Golem ho vezme do ruky a chvíli ho kontroluje.
3. Podle vzoru ve filtrační truhle rozhodne MATCH/NE.
4. Předmět vloží do výstupu, předá dalšímu filtru nebo vyhodí.
5. Ruku vyprázdní a čeká na další předmět.

Cyklus je záměrně zpomalený, aby byly vidět animace a zvuky.

---

## Řada filtrů

Filtry můžeš postavit vedle sebe do dlouhé řady:

```
[ VSTUP ] [ FILTR A ] [ FILTR B ] [ FILTR C ] [ NE/VÝSTUP ]
```

Podmínky:

- filtry musí být **stejně otočené**,
- musí na sebe **bokem navazovat**,
- pravý bok jednoho filtru je levý bok dalšího,
- vpravo od filtru **nesmí být truhla ani násypka**, jinak NE skončí tam a dál se nepředá.

Co se děje:

- NE z filtru A se předá do vnitřního bufferu filtru B.
- Filtr B ho zpracuje podle své filtrační truhly.
- MATCH každého filtru jde dolů, nikdy se neřetězí.
- Poslední filtr v řadě NE vyhodí nebo vloží do truhly/násypky.

Když je buffer dalšího filtru plný, předchozí filtr se zasekne a zkusí to znovu, až se uvolní.

---

## Násypky

Násypku můžeš použít na kterékoli pozici:

| Pozice | Chování |
|---|---|
| **filtrační truhla za blokem** | filtr z násypky čte vzory |
| **vstup vlevo** | filtr z násypky vytahuje |
| **vstup nad blokem** | filtr z násypky vytahuje |
| **MATCH dole** | filtr do násypky vkládá |
| **NE vpravo** | filtr do násypky vkládá |

Násypka nemusí mířit do bloku. Filtr si předměty bere sám a vkládá je sám. Násypka pod MATCH truhlou nebo nad vstupní truhlou funguje standardně.

---

## Golemové

### Golem uvnitř filtru

- Je vidět přes přední sklo.
- Má svítící oči a vlastní animace.
- **Drží předmět v ruce**, když ho kontroluje nebo přesouvá.
- **Po dokončení práce ruku vyprázdní.**
- V klidu se pohupuje, otáčí se, přešlapuje a hýbe rukama i nohama.
- Při kontrole a třídění se předklání, otáčí a naznačuje práci.
- Při zaseknutí se zatřese.
- Vydává zvuky podle akce.
- Při načtení světa se nezdvojuje. Addon počká, až se načte existující golem, a případné duplicity uklidí.

### Mini Copper Golem

- Zmenšený copper golem na 55 %.
- Nosí maximálně **10 kusů** předmětů.
- **Viditelně nese předmět** v hlavní ruce, dokud ho nevyloží.
- Před odebráním z truhly má **prodlevu 2–5 sekund**.
- Po vyložení má podobnou pauzu.
- Zdroje:
  - předměty volně ležící na zemi,
  - měděné truhly (všechny oxidované i navoskované varianty),
  - ender truhla majitele, pokud je online do 16 bloků.
- Doručuje k nejbližšímu filtru. Když je vlevo vstupní truhla/násypka, vloží do ní; jinak předmět upustí na vstupní místo.
- Ignoruje filtrační, vstupní a výstupní truhly u filtru, aby nenosil předměty z výstupu zpět do vstupu.
- Pravý klik s pláství nastaví majitele a zastaví oxidaci.
- Pravý klik se sekyrou odstraní vosk nebo sníží oxidaci.
- Oxidace: Copper → Exposed → Weathered → Oxidized. Každý stupeň snižuje rychlost o 15 %.

---

## Zvuky

Golem uvnitř filtru má tyto zvuky:

| Akce | Zvuk | Poznámka |
|---|---|---|
| kontrola | `mob.copper_golem.spin` | ztlumené |
| MATCH | `filtrovna.sort_match` | nový vygenerovaný zvuk |
| NE | `filtrovna.sort_ne` | nový vygenerovaný zvuk |
| vyhození | `filtrovna.sort_drop` | nový vygenerovaný zvuk |
| zaseknutí | `mob.copper_golem.hurt` | ztlumené |
| klid | `mob.copper_golem.spin` | občas, tiše |

Nové zvuky jsou v resource packu:

```
RP/sounds/filtrovna/sort_match.ogg
RP/sounds/filtrovna/sort_ne.ogg
RP/sounds/filtrovna/sort_drop.ogg
RP/sounds/sound_definitions.json
```

Zvuky filtr bloků jsou záměrně tišší, aby nerušily. Mini golem má vlastní zvuky pro braní a vkládání.

---

## Instalace

### Doporučená metoda — `.mcaddon`

1. Stáhni `Filtrovna.mcaddon`.
2. Otevři soubor v Minecraftu.
3. Minecraft naimportuje behavior pack i resource pack.
4. V nastavení světa aktivuj **oba** packy.
5. Načti svět.

### Ruční instalace

1. Zkopíruj `BP/` do `development_behavior_packs/FiltrovnaBP/`.
2. Zkopíruj `RP/` do `development_resource_packs/FiltrovnaRP/`.
3. Aktivuj oba packy ve světě.

### Aktualizace

1. Importuj novou verzi `.mcaddon`.
2. Nahraď starou verzi packu.
3. Načti svět.

Addon používá stabilní Script API `@minecraft/server` 2.11.0. Nepotřebuje experimentální custom komponenty bloků. Pokud používáš starší build hry, zapni **Beta APIs**.

---

## Použití

### Crafting

```
MCM
SGS
MBM
```

| Symbol | Předmět |
|---|---|
| **M** | Waxed Copper Block |
| **C** | Waxed Copper Grate |
| **S** | Glass |
| **G** | Copper Ingot |
| **B** | Waxed Copper Bulb |

### První nastavení

1. Postav blok čelem k sobě.
2. Za blok postav filtrační truhlu.
3. Do filtrační truhly dej vzory. Prázdná truhla = všechno do MATCH.
4. Vlevo postav vstupní truhlu nebo násypku. Můžeš použít i vstup nad blokem.
5. Dolů postav MATCH truhlu nebo násypku.
6. Vpravo postav NE truhlu/násypku, nebo tam postav další filtr.
7. Vlož předměty do vstupu.

### Ovládání

- **Pravý klik na blok** vypíše stav: filtrační truhlu, vstupy, výstupy, buffer, další filtr, golema a jeho otočení.
- **Sneak + pravý klik s předmětem** vloží předmět do vstupní truhly vlevo. Když vstupní truhla není, předmět upadne na vstupní místo a blok si ho vezme.
- **Filtrační truhla** musí být přímo za blokem.
- **Vstupní a výstupní truhly** jsou volitelné.
- **Řada filtrů**: filtry postav vedle sebe stejným směrem. Pravá strana jednoho je levá strana dalšího.
- **Násypky** fungují jako běžné kontejnery.

---

## Příkazy

Příkazy používají `/scriptevent` a najdou blok, na který se díváš (do 8 bloků), nebo nejbližší Filtr do 16 bloků.

### Nastavení vzorů

```
/scriptevent filtrovna:set <slot_start> <slot_end> <item_id> [amount]
```

Příklady:

```
/scriptevent filtrovna:set 0 0 minecraft:diamond 1
/scriptevent filtrovna:set 0 26 minecraft:diamond 1
/scriptevent filtrovna:set 0 26 air
```

### Vyčištění vzorů

```
/scriptevent filtrovna:clear <slot_start> <slot_end>
```

Příklad:

```
/scriptevent filtrovna:clear 0 26
```

### Ladění

```
/scriptevent filtrovna:debug
```

Vypíše stav bloku, kontejnery, buffer, další filtr, ID golema a jeho rotaci.

### Volitelné souřadnice

Před argumenty můžeš zadat souřadnice bloku:

```
/scriptevent filtrovna:set 100 64 200 0 0 minecraft:diamond 1
/scriptevent filtrovna:clear 100 64 200 0 26
/scriptevent filtrovna:debug 100 64 200
```

Příkazy `set` a `clear` pracují s filtrační truhlou za blokem.

---

## Výkon

Addon je navržený tak, aby nečinné filtry téměř nezatěžovaly server.

| Co | Jak často |
|---|---|
| Aktivní filtr (pending, cooldown, práce) | každé 2 ticky (10×/s) |
| Nečinný filtr | každých 20 ticků (1×/s) |
| Kontrola polohy a otočení golema | každých 20 ticků |
| Kontrola duplicitních golemů | každých 100 ticků (5 s) |
| Úklid světa a hledání starých filtrů | každých 1200 ticků (60 s) |
| Mini golem | každých 20 ticků (1×/s) |
| Klidový zvuk | jednou za 12–22 s |

Co to znamená:

- Nečinný filtr zkontroluje vstup **jednou za sekundu**. Když do něj hráč vloží předmět, může reagovat až po ~1 s. To je záměr.
- Když předmět dorazí z mini golema nebo z předchozího filtru v řadě, filtr se probudí okamžitě.
- Aktivní filtr pracuje 10× za sekundu, takže animace a přesun jsou plynulé.
- Výsledek hledání golema, stav bloku, naplánovaný tick a držený předmět se cachují. Addon zbytečně nezapisuje do bloku ani do entity každý tick.
- **Klidové animace jsou klientské.** Serverový tick nezatěžují, takže jsem je nemusel vypínat. Pokud chceš maximální klid, můžeš v resource packu upravit `RP/animations/golem_inside.animation.json` a `mini_copper_golem.animation.json`.
- Při načtení světa addon počká až 10 s, než zkusí spawnout golema. Tím se brání duplicitám.

---

## Technické údaje

- **Minecraft Bedrock:** 1.26.60
- **Script API:** `@minecraft/server` 2.11.0
- **Formát bloku:** 1.26.50
- **ID bloku:** `filtrovna:filtr`
- **ID entit:** `filtrovna:golem_inside`, `filtrovna:mini_copper_golem`
- **Stavy bloku:** `filtrovna:status`, `filtrovna:blink`
- **Směr bloku:** `minecraft:cardinal_direction`
- **Dynamické vlastnosti bloku:** `filtrovna:golem_id`, `filtrovna:stuck_ticks`, `filtrovna:drop_until`
- **Dynamické vlastnosti golema:** `filtrovna:status`, `filtrovna:filter_key`, `filtrovna:block`, `filtrovna:carrying`, `filtrovna:next_oxidation`
- **Zvuky:** `filtrovna.sort_match`, `filtrovna.sort_ne`, `filtrovna.sort_drop`

---

## Struktura projektu

```
Filtrovna/
├── BP/
│   ├── manifest.json
│   ├── blocks/filtr.json
│   ├── entities/golem_inside.json
│   ├── entities/mini_copper_golem.json
│   ├── recipes/filtr.json
│   └── scripts/main.js
└── RP/
    ├── manifest.json
    ├── animations/golem_inside.animation.json
    ├── animations/mini_copper_golem.animation.json
    ├── entity/golem_inside.entity.json
    ├── entity/mini_copper_golem.entity.json
    ├── models/blocks/filtr.geo.json
    ├── render_controllers/copper_golem.render.json
    ├── sounds/sound_definitions.json
    ├── sounds/filtrovna/sort_match.ogg
    ├── sounds/filtrovna/sort_ne.ogg
    ├── sounds/filtrovna/sort_drop.ogg
    ├── texts/cs_CZ.lang
    ├── texts/en_US.lang
    └── textures/
        ├── blocks/…
        ├── items/filtr_item.png
        ├── item_texture.json
        └── terrain_texture.json
```

---

## Řešení problémů

### Filtr nic nedělá

- Zkontroluj, že je **filtrační truhla přímo za blokem**.
- Zkontroluj, že máš předmět ve **vstupu vlevo** nebo **nad blokem**.
- Zkontroluj, že výstup není plný. Při plném výstupu je blok `stuck`.
- Po vložení předmětu hráčem může filtr reagovat až za ~1 s.
- Spusť `/scriptevent filtrovna:debug` a zkontroluj, co blok vidí.

### Golem se po načtení neobjeví

- Addon má po načtení světa ochrannou pauzu až **10 sekund**, aby se golem nezdvojil.
- Počkej a zkus to znovu.
- Když se neobjeví, znič blok a postav ho znovu.

### Uvnitř filtru je více golemů

- Nová verze duplicity uklidí. Může to trvat až 5 s.
- Spusť `/scriptevent filtrovna:debug` a pošli mi výstup.
- Pokud duplicity zůstanou, znič blok a postav ho znovu.

### Předmět v ruce nezmizí

- Po dokončení práce se má ruka vyprázdnit.
- Pokud ne, pošli mi **content log**. Zápis do ruky používá `replaceitem` na `slot.weapon.mainhand`.

### Předmět v ruce není vidět

- Ujisti se, že máš aktivní **resource pack**.
- Pošli mi **content log**. Zápis používá `slot.weapon.mainhand` a model má kost `rightItem`.

### Nejsou slyšet nové zvuky

- Ujisti se, že je aktivní **resource pack**.
- Zkontroluj hlasitost ve hře.
- Zkontroluj, že v packu jsou soubory `RP/sounds/filtrovna/*.ogg` a `RP/sounds/sound_definitions.json`.
- Pošli mi **content log**, pokud se zvuky nenačtou.

### Mini golem nebere z truhly

- Mini golem má prodlevu **2–5 sekund**.
- Bere jen z měděných truhel, ze země a z ender truhly majitele.
- Ignoruje truhly, které patří filtru.
- U ender truhly musí být majitel online do 16 bloků.

### Řada filtrů nefunguje

- Filtry musí být **stejně otočené**.
- Musí na sebe **bokem navazovat**.
- Vpravo od filtru nesmí být truhla/násypka, jinak NE skončí tam.
- Pravý bok jednoho filtru musí být levý bok dalšího.

### Násypka nefunguje

- Násypka musí být na správné pozici: vlevo/nad blokem, dole nebo vpravo.
- Násypka nemusí mířit do bloku. Filtr si ji sám obsluhuje.
- Ujisti se, že není plná.

### Lag při mnoha filtrech

- Nečinný filtr kontroluje vstup jen 1×/s.
- Aktivní filtr pracuje 10×/s.
- Úklid světa běží 1×/60 s.
- Klidové animace jsou klientské.
- Pokud máš stovky filtrů, omez počet aktivních řad nebo zvyš interval v `BP/scripts/main.js` (`filterNext` a `20`/`2`).

---

## Changelog

### 1.7.0

- Adaptivní plánování filtrů: aktivní 2 ticky, nečinné 20 ticků.
- Cache pro golema, stav bloku, další tick a držený předmět.
- Kontrola duplicit jen 1×/5 s, úklid světa 1×/60 s.
- Omezené zbytečné zápisy do bloku a entity.
- Klidový zvuk jen 1×/12–22 s.
- README přepsáno a doplněno o výkon, řešení problémů a changelog.

### 1.6.0

- Předmět po dokončení práce zmizí z ruky.
- Mini golem má prodlevu 2–5 s před odebráním a po vyložení.
- Ztlumené zvuky filtr bloků.
- Nové vygenerované zvuky pro MATCH, NE a vyhození.

### 1.5.0

- Předmět se nastavuje do `slot.weapon.mainhand`, takže se vykreslí.
- Zvuky podle akcí.
- Více pohybu při idle, kontrole, třídění a zaseknutí.
- Mini golem se v klidu hýbe.

### 1.4.0

- Držení předmětu v ruce.
- Klidové pohupování.
- Ochrana proti duplicitním golemům při načtení.

### 1.3.0

- Opravené levá/pravá strana.
- Řetězení filtrů v řadě.
- Podpora násypek.
- Vstup nad blokem.

### 1.2.0

- Přepracování filtru na čtyři truhly.
- Opravy golema a mini golema.

### 1.1.1

- Opravy otočení golema a podpora jedné truhly.

---

## Licence

Projekt je volně šiřitelný pro osobní použití. Komerční použití vyžaduje souhlas autora.

---

**Verze:** 1.7.0  
**Autor:** mnaukohutka  
**Datum:** 2026
